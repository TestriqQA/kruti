import { prisma } from "@/lib/prisma";
import { renderAndStoreDesignedImage } from "@/lib/imagen";
import { assignThemeFrom } from "@/lib/image-themes";
import { getImageBrief, describeDesignBrief } from "@/lib/image-brief";
import { resolveImageCategory } from "@/lib/image-categories";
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
 * of 10 posts per call plus sequential rendering is what bounds it, so a caller
 * never sees a 429 from this one.
 *
 * Authentication happens BEFORE this is called, so an auth failure is an HTTP
 * 401 rather than an event inside a 200 stream.
 */

const IMAGE_GEN_LIMIT_PER_POST = 2;

export async function runBulkImageGeneration(
  userId: string,
  postIds: string[] | undefined,
  send: SendFn,
  /** The route's request.signal, so a user who cancels is not charged. */
  signal?: AbortSignal,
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
  const errors: string[] = [];
  const images: { id: string; imageUrl: string }[] = [];

  // Sequential: each post makes one text-model call for its brief, and a burst
  // of ten in parallel would trip that API's rate limit.
  for (let i = 0; i < posts.length; i++) {
    const post = posts[i];
    const base = { type: "post", index: i, id: post.id, title: post.title };

    // Checked per post rather than once up front: a batch of ten runs for
    // minutes, so this is what stops the rest of it. Images already saved
    // above stay saved - they were delivered, and the user keeps them.
    if (stopIfCancelled(signal, send)) return;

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
      send({ ...base, status: "brief", category: category.label });

      const brief = await getImageBrief(
        { title: post.title, body: post.body, postType: post.postType },
        category,
        userVisualProfile
      );

      // The text model was unavailable, so this brief knows only the title.
      // Skip the post rather than spend its generation on an empty card.
      if (brief.degraded) {
        errors.push(post.id);
        send({
          ...base,
          status: "error",
          message: "AI is temporarily unavailable, so this post was skipped - please try again shortly.",
        });
        continue;
      }

      send({
        ...base,
        status: "rendering",
        category: category.label,
        headline: brief.headline || brief.bodyText || "",
        renderer: "code-renderer",
      });

      // Laid out in code on the server - no image model, $0 - the same way the
      // editor and the carousel do it now.
      const imageUrl = await renderAndStoreDesignedImage(category, brief, post.id, {
        author: { name: post.plan.user.name, headline: post.plan.user.headline },
        // One seed for the whole run, plus this image's place in it: a batch
        // comes out in consecutive palettes instead of wherever each id hashes.
        // A style's pool is 8 palettes and a run can be 10, so two images in a
        // long run may share a palette.
        theme: assignThemeFrom(category.paletteFamilies, posts[0].id, i),
      });

      // This post's image exists but has not been charged for yet, so a
      // cancel landing here discards it rather than billing for it.
      if (stopIfCancelled(signal, send)) return;

      if (imageUrl) {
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
            imagePrompt: describeDesignBrief(category, brief),
            imageGenCount: { increment: 1 },
            // Same as the editor path: every generation stays restorable
            imageHistory: appendImageHistory(fresh?.imageHistory ?? post.imageHistory, [imageUrl]),
          },
        });
        if (saved.count === 0) {
          send({ ...base, status: "skipped", message: "This post got an image while the batch was running" });
          continue;
        }
        images.push({ id: post.id, imageUrl });
        generated++;
        send({ ...base, status: "done", url: imageUrl });
      } else {
        errors.push(post.id);
        send({ ...base, status: "error", message: "No image was produced" });
      }
    } catch (err) {
      errors.push(post.id);
      send({
        ...base,
        status: "error",
        message: (err as Error)?.message || "Image generation failed",
      });
    }
  }

  send({
    type: "done",
    generated,
    total: posts.length,
    images,
    errors: errors.length > 0 ? `Failed for ${errors.length} post(s)` : undefined,
  });
}
