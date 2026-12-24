import { prisma } from "@/lib/prisma";
import { describeImageSpec } from "@/lib/image-spec";
import { resolveImageCategory, routeFor } from "@/lib/image-categories";
import {
  produceVerifiedImage,
  WEB_IMAGE_BUDGET_MS,
  IMAGE_PIPELINE_MIN_START_MS,
} from "@/lib/generation/image-pipeline";
import { checkProAccess, proRequiredBody } from "@/lib/subscription-check";
import { checkProfileReady } from "@/lib/profile-guard";
import { checkRateLimit } from "@/lib/rate-limit";
import { MAX_BULK_IMAGE_POSTS } from "@/lib/post-quota";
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
 * Each post's generation is RESERVED just before its pipeline starts, the same
 * way the editor's single image and carousel do it. A post whose cap was used
 * up after the eligibility read below (another tab, the mobile app, or the
 * editor) is reported as skipped (reason "limit") without spending a draw.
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

/**
 * Bulk runs per user: one at a time, and at most BULK_RUNS per window. The
 * single-image, carousel and photo-frame routes were rate-limited, this one
 * was not - with Duplicate minting fresh posts, one account could loop
 * ten-post runs (two tabs at once) and burn the paid image budget unchecked.
 * In-process, like every other limit here (lib/rate-limit.ts): one app
 * container serves production.
 */
const BULK_RUNS = { maxRequests: 3, windowSecs: 600 };
const runningBulk = new Set<string>();

export async function runBulkImageGeneration(
  userId: string,
  postIds: string[] | undefined,
  send: SendFn,
  signal?: AbortSignal,
  deadline?: number,
): Promise<void> {
  if (runningBulk.has(userId)) {
    const message = "An image run is already going for your account. Wait for it to finish, then try again.";
    send({ type: "preflight", key: "ratelimit", status: "error", message });
    send({ type: "error", message, rateLimited: true });
    return;
  }
  // Content Pro feature, asked BEFORE the run count below: a refused Free
  // account must not use up one of its runs (it would then be told "too many
  // image runs" on the day it upgrades). `error` is left out of the event -
  // on the stream the text travels as `message`, and a buffered caller gets it
  // back as `error` from respondByAccept (403).
  const { allowed, reason } = await checkProAccess(userId, "Image generation");
  if (!allowed) {
    const { error: _error, ...proFlags } = proRequiredBody(reason ?? "");
    send({ type: "preflight", key: "subscription", status: "error", message: reason });
    send({ type: "error", message: reason, ...proFlags });
    return;
  }
  // Admins (testing, support) are not held to the run count; one at a time still applies.
  const role = (await prisma.user.findUnique({ where: { id: userId }, select: { role: true } }))?.role;
  const rl = role === "admin" ? { allowed: true, retryAfterSecs: 0 } : checkRateLimit(userId, "image-gen-bulk", BULK_RUNS);
  if (!rl.allowed) {
    const message = `Too many image runs. Try again in ${rl.retryAfterSecs}s.`;
    send({ type: "preflight", key: "ratelimit", status: "error", message });
    send({ type: "error", message, rateLimited: true, retryAfterSecs: rl.retryAfterSecs });
    return;
  }
  runningBulk.add(userId);
  try {
    await runBulkImageGenerationOnce(userId, postIds, send, signal, deadline);
  } finally {
    runningBulk.delete(userId);
  }
}

async function runBulkImageGenerationOnce(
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


  if (!Array.isArray(postIds) || postIds.length === 0 || postIds.length > MAX_BULK_IMAGE_POSTS) {
    const message = `Provide 1-${MAX_BULK_IMAGE_POSTS} post IDs`;
    send({ type: "preflight", key: "input", status: "error", message });
    send({ type: "error", message });
    return;
  }
  send({ type: "preflight", key: "input", status: "done", requested: postIds.length });

  // The plan was checked in runBulkImageGeneration, before the run count.
  // Reported here so the pipeline steps complete in the order they always did.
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
  let skippedForLimit = 0;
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

    // RESERVE this post's generation before any model call. The eligibility
    // query above is only a snapshot: a second bulk run (another tab, or the
    // mobile app) or an editor generation on the same post could pass the
    // same check while this batch was rendering, and incrementing only at save
    // let both spend paid draws and push the post past its cap. The conditional
    // increment is atomic in the database, so only as many runs as there are
    // slots get through. Reserved here, per post and right before its own
    // pipeline, rather than for the whole batch up front: a ten-post run takes
    // minutes, and a post it never reaches must not hold a slot meanwhile.
    // Admins are uncapped, so they are counted at save as before.
    // The claim also requires the post to still have no image or PDF: if the
    // editor gave it one while earlier posts were rendering, the save below
    // would drop this image anyway, so no paid draw is spent on it.
    let reserved = false;
    if (!isAdmin) {
      let claimed: boolean;
      try {
        const claim = await prisma.post.updateMany({
          where: {
            id: post.id,
            imageUrl: null,
            documentUrl: null,
            imageGenCount: { lt: IMAGE_GEN_LIMIT_PER_POST },
          },
          data: { imageGenCount: { increment: 1 } },
        });
        claimed = claim.count > 0;
      } catch (err) {
        // Outside the post's try below, so caught here: a throw would reject
        // the lane's Promise.all and abandon the rest of the batch.
        errors.push(post.id);
        send({ ...base, status: "error", message: (err as Error)?.message || "Image generation failed" });
        return;
      }
      if (!claimed) {
        // Tell the two refusals apart, so "limit" is only said when it is true.
        const row = await prisma.post
          .findUnique({ where: { id: post.id }, select: { imageUrl: true, documentUrl: true } })
          .catch(() => null);
        if (row && (row.imageUrl || row.documentUrl)) {
          send({ ...base, status: "skipped", message: "This post got an image while the batch was running" });
          return;
        }
        skippedForLimit++;
        send({
          ...base,
          status: "skipped",
          reason: "limit",
          message: `Image generation limit reached for this post (${IMAGE_GEN_LIMIT_PER_POST} per post)`,
        });
        return;
      }
      reserved = true;
    }
    // Set once the image is on the post; until then the finally refunds the
    // reservation - a post that ends without an image (cancelled, out of
    // time, degraded, failed, thrown, or beaten to it by the editor) must not
    // cost the user one of its generations.
    let saved = false;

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
      const write = await prisma.post.updateMany({
        where: { id: post.id, imageUrl: null, documentUrl: null },
        data: {
          imageUrl,
          imagePrompt: describeImageSpec(result.spec),
          // A reserved run was counted up front; only an admin's run is
          // counted here, so a saved image is never counted twice.
          ...(reserved ? {} : { imageGenCount: { increment: 1 } }),
          // Same as the editor path: every generation stays restorable
          imageHistory: appendImageHistory(fresh?.imageHistory ?? post.imageHistory, [imageUrl]),
        },
      });
      if (write.count === 0) {
        send({ ...base, status: "skipped", message: "This post got an image while the batch was running" });
        return;
      }
      saved = true;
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
    } finally {
      if (reserved && !saved) {
        // Guarded at >= 1 so a count reset meanwhile can never go negative.
        // A failed refund is logged, not thrown: the post's own outcome has
        // already been reported and must not turn into a second event.
        try {
          await prisma.post.updateMany({
            where: { id: post.id, imageGenCount: { gte: 1 } },
            data: { imageGenCount: { decrement: 1 } },
          });
        } catch (err) {
          console.error(`[bulk-image] ${post.id} could not refund the reserved generation:`, (err as Error).message);
        }
      }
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
    // Additive, and kept apart from `skipped` (which clients read as "run
    // them again"): posts whose cap was used up by another run meanwhile.
    ...(skippedForLimit > 0 ? { skippedLimit: skippedForLimit } : {}),
  });
}
