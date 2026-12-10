import { prisma } from "@/lib/prisma";
import { describeImageSpec } from "@/lib/image-spec";
import { resolveImageCategory, routeFor } from "@/lib/image-categories";
import {
  produceVerifiedImage,
  WEB_IMAGE_BUDGET_MS,
  IMAGE_PIPELINE_MIN_START_MS,
} from "@/lib/generation/image-pipeline";
import { checkActiveSubscription } from "@/lib/subscription-check";
import { checkProfileReady } from "@/lib/profile-guard";
import type { SendFn } from "@/lib/ndjson";
import { stopIfCancelled } from "@/lib/ndjson";
import { appendImageHistory } from "@/lib/image-history";

/**
 * The bulk image pipeline, shared by the website and the mobile API.
 *
 * Extracted from app/api/generate/image/bulk/route.ts so both callers run the
 * same code rather than two copies that drift.
 *
 * Note there is no rate limit here, unlike the other AI pipelines. The hard cap
 * of 10 posts per call plus bounded concurrency (code posts one at a time, AI
 * posts at most MODEL_CONCURRENCY at a time) is what bounds it, so a caller
 * never sees a 429 from this one.
 *
 * Every run has a deadline. A post that cannot START in the time left is
 * reported as skipped (reason "time") rather than begun and killed by the
 * platform mid-upload - the user can simply run it again.
 *
 * Authentication happens BEFORE this is called, so an auth failure is an HTTP
 * 401 rather than an event inside a 200 stream.
 */

const IMAGE_GEN_LIMIT_PER_POST = 2;
/**
 * AI-routed posts draw at most two images at once. Each is a ~30s paid model
 * call plus an OCR pass, and the OCR worker is a single process-wide slot -
 * more in parallel would only queue there and spend the deadline waiting.
 */
const MODEL_CONCURRENCY = 2;

/** Run `fn` over `items` with at most `limit` in flight, in order of the list. */
async function runPool<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const lane = async () => {
    while (next < items.length) await fn(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
}

export async function runBulkImageGeneration(
  userId: string,
  postIds: string[] | undefined,
  send: SendFn,
  /** The route's request.signal, so a user who cancels is not charged. */
  signal?: AbortSignal,
  /**
   * Epoch ms the run must finish by. The website route (maxDuration 300) takes
   * the default; the mobile route (maxDuration 300) passes its own.
   */
  deadline: number = Date.now() + WEB_IMAGE_BUDGET_MS,
): Promise<void> {
  // The caller has already authenticated. Emitted so the website client still
  // sees its "auth" pipeline step complete.
  send({ type: "preflight", key: "auth", status: "done" });


  if (!Array.isArray(postIds) || postIds.length === 0 || postIds.length > 10) {
    const message = "Provide 1-10 post IDs";
    send({ type: "preflight", key: "input", status: "error", message });
    send({ type: "error", message });
    return;
  }
  send({ type: "preflight", key: "input", status: "done", requested: postIds.length });

  const { allowed, reason } = await checkActiveSubscription(userId);
  if (!allowed) {
    send({ type: "preflight", key: "subscription", status: "error", message: reason });
    send({ type: "error", message: reason, subscriptionRequired: true });
    return;
  }
  send({ type: "preflight", key: "subscription", status: "done" });

  // Content-quality gate, same contract as the single-image route. This one
  // can spend up to ten model calls in a run, so it is the most expensive
  // thing an incomplete profile could otherwise reach.
  const profile = await checkProfileReady(userId);
  if (!profile.ready) {
    send({ type: "preflight", key: "profile", status: "error", message: profile.message });
    send({
      type: "error",
      message: profile.message,
      profileIncomplete: true,
      gaps: profile.gaps,
    });
    return;
  }
  send({ type: "preflight", key: "profile", status: "done" });

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true },
  });
  const isAdmin = user?.role === "admin";

  // Only posts the user owns, without an image or an uploaded PDF (an image
  // would silently replace the PDF on publish), still inside the per-post cap.
  const posts = await prisma.post.findMany({
    where: {
      id: { in: postIds },
      plan: { userId },
      imageUrl: null,
      documentUrl: null,
      ...(isAdmin ? {} : { imageGenCount: { lt: IMAGE_GEN_LIMIT_PER_POST } }),
    },
    include: {
      plan: {
        include: {
          user: {
            select: {
              industry: true,
              positioning: true,
              contentStyles: true, summary: true, targetAudience: true,
              name: true,
              headline: true,
            },
          },
        },
      },
    },
  });

  if (posts.length === 0) {
    const message = "No eligible posts found (already have images or limit reached)";
    send({ type: "preflight", key: "eligible", status: "error", message });
    send({ type: "error", message, generated: 0 });
    return;
  }
  send({
    type: "preflight",
    key: "eligible",
    status: "done",
    eligible: posts.length,
    skipped: postIds.length - posts.length,
  });

  // One row per post so the client can list them before any work starts.
  send({
    type: "queue",
    total: posts.length,
    posts: posts.map((p, i) => ({ index: i, id: p.id, title: p.title })),
  });

  let generated = 0;
  let skippedForTime = 0;
  const errors: string[] = [];
  const images: { id: string; imageUrl: string }[] = [];

  // Once any lane sees the cancel, the whole run stops and reports it once.
  // Images already saved stay saved - they were delivered, and the user
  // keeps them.
  let cancelled = false;
  const checkCancelled = (): boolean => {
    if (cancelled) return true;
    if (stopIfCancelled(signal, send)) cancelled = true;
    return cancelled;
  };

  const runPost = async (i: number): Promise<void> => {
    const post = posts[i];
    const base = { type: "post", index: i, id: post.id, title: post.title };

    // Checked per post rather than once up front: a batch of ten runs for
    // minutes, so this is what stops the rest of it.
    if (checkCancelled()) return;

    // A post that cannot finish before the deadline is not started: the
    // platform would kill it mid-render and the user would see nothing at all.
    if (deadline - Date.now() < IMAGE_PIPELINE_MIN_START_MS) {
      skippedForTime++;
      send({
        ...base,
        status: "skipped",
        reason: "time",
        message: "Not enough time left in this run - generate this one again",
      });
      return;
    }

    try {
      const industry = post.plan.user.industry || "business";
      const userVisualProfile = {
        positioning: post.plan.user.positioning,
        contentStyles: post.plan.user.contentStyles,
        industry,
        name: post.plan.user.name,
        headline: post.plan.user.headline,
        summary: post.plan.user.summary,
        targetAudience: post.plan.user.targetAudience,
      };
      const category = resolveImageCategory(post.imageStyle);

      const result = await produceVerifiedImage({
        post: { id: post.id, title: post.title, body: post.body, postType: post.postType },
        category,
        userProfile: userVisualProfile,
        // One seed for the whole run, plus this image's place in it: a batch
        // comes out in consecutive palettes instead of wherever each id hashes.
        // A style's pool is 8 palettes and a run can be 10, so two images in a
        // long run may share a palette.
        seed: posts[0].id,
        themeOffset: i,
        author: { name: post.plan.user.name, headline: post.plan.user.headline },
        deadline,
        signal,
        onStage: (e) => send({ ...base, ...e }),
      });

      // This post's image (if any) has not been charged for yet, so a cancel
      // landing here discards it rather than billing for it.
      if (checkCancelled()) return;

      // Out of time - before the spec was in, or before any render could
      // pass - is the same outcome as a post that could not start: nothing
      // is wrong with the post, the run was just too late for it. Counted and
      // reported as skipped, not as a failure.
      if (!result.ok && result.reason === "time") {
        skippedForTime++;
        send({
          ...base,
          status: "skipped",
          reason: "time",
          message: "Not enough time left in this run - generate this one again",
        });
        return;
      }

      if (!result.ok) {
        errors.push(post.id);
        send({
          ...base,
          status: "error",
          message:
            result.reason === "degraded"
              ? // The text model was unavailable, so the spec knows only the
                // title. Skipped rather than spend its generation on an empty card.
                "AI is temporarily unavailable, so this post was skipped - please try again shortly."
              : result.message,
        });
        return;
      }

      const imageUrl = result.url;
      // Re-read the history now: the post row was loaded before a render
      // loop that can run for a minute, and an editor generation in that
      // time would otherwise be dropped from the history by this write.
      const fresh = await prisma.post.findUnique({
        where: { id: post.id },
        select: { imageHistory: true },
      });
      // Conditional write: if the editor gave this post an image or a PDF
      // while the batch was rendering, the user's choice wins and this
      // image is dropped (the orphan cleanup removes the blob).
      const saved = await prisma.post.updateMany({
        where: { id: post.id, imageUrl: null, documentUrl: null },
        data: {
          imageUrl,
          imagePrompt: describeImageSpec(result.spec),
          imageGenCount: { increment: 1 },
          // Same as the editor path: every generation stays restorable
          imageHistory: appendImageHistory(fresh?.imageHistory ?? post.imageHistory, [imageUrl]),
        },
      });
      if (saved.count === 0) {
        send({ ...base, status: "skipped", message: "This post got an image while the batch was running" });
        return;
      }
      images.push({ id: post.id, imageUrl });
      generated++;
      send({ ...base, status: "done", url: imageUrl, renderer: result.kind, verify: result.verify });
    } catch (err) {
      errors.push(post.id);
      send({
        ...base,
        status: "error",
        message: (err as Error)?.message || "Image generation failed",
      });
    }
  };

  // Two lanes side by side. Code posts stay sequential as before - each is
  // one Flash-Lite call, and a burst of ten would trip that API's rate limit.
  // AI posts run up to MODEL_CONCURRENCY at once, so one slow 4K draw does not
  // hold every other post past the deadline. At most three spec calls are
  // ever in flight.
  const indices = posts.map((_, i) => i);
  const isModel = (i: number) => routeFor(resolveImageCategory(posts[i].imageStyle)) === "model";
  await Promise.all([
    runPool(indices.filter((i) => !isModel(i)), 1, runPost),
    runPool(indices.filter(isModel), MODEL_CONCURRENCY, runPost),
  ]);
  if (cancelled) return;

  send({
    type: "done",
    generated,
    total: posts.length,
    images,
    errors: errors.length > 0 ? `Failed for ${errors.length} post(s)` : undefined,
    // Additive: posts not started because the run's time was up.
    ...(skippedForTime > 0 ? { skipped: skippedForTime } : {}),
  });
}
