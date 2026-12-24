import { prisma } from "@/lib/prisma";
import { describeImageSpec } from "@/lib/image-spec";
import { getImageCategory } from "@/lib/image-categories";
import { produceVerifiedImage, WEB_IMAGE_BUDGET_MS } from "@/lib/generation/image-pipeline";
import { appendImageHistory, parseImageHistory } from "@/lib/image-history";
import { checkProAccess, proRequiredBody } from "@/lib/subscription-check";
import { checkRateLimit, RATE_LIMITS, refundRateLimit } from "@/lib/rate-limit";
import { checkProfileReady } from "@/lib/profile-guard";
import { isPostUpload, NotOurFileError, readFile, storageKey } from "@/lib/storage";
import { PhotoError, preparePhoto } from "@/lib/render/photo";
import type { SendFn } from "@/lib/ndjson";
import { stopIfCancelled } from "@/lib/ndjson";

/**
 * "Frame this photo": the user's OWN photo on a post, framed by the photo-frame
 * style with a caption written from the post. Website only (the mobile API does
 * not call this).
 *
 * The photo is never taken from the request. It is the newest file the user
 * uploaded to THIS post (uploads/upload-<postId>-..., in our own storage), so a
 * link saved on the post can never make the server fetch anything else. It is
 * the same bytes either way: cleaned (upright, no metadata), cropped per layout,
 * drawn in the browser renderer with a satori backup, verified, then saved as a
 * new image on the post. The uploaded original stays in the post's history.
 *
 * Free like every code-drawn image (one Flash-Lite spec call), so it does not
 * use one of the post's AI image generations; the image rate limit applies.
 * Each run moves to the next layout and palette, like "generate again".
 */

/** The upload route takes 5 MB; anything bigger was not uploaded through it. */
const SOURCE_MAX_BYTES = 6 * 1024 * 1024;

/** The newest photo the user uploaded to this post, or null. */
export function uploadedPhotoOf(post: { id: string; imageUrl: string | null; imageHistory: string | null }): string | null {
  if (isPostUpload(post.imageUrl, post.id)) return post.imageUrl;
  const history = parseImageHistory(post.imageHistory).flat();
  for (let i = history.length - 1; i >= 0; i--) if (isPostUpload(history[i], post.id)) return history[i];
  return null;
}

export async function runPhotoFrame(
  userId: string,
  postId: unknown,
  send: SendFn,
  signal?: AbortSignal,
  deadline: number = Date.now() + WEB_IMAGE_BUDGET_MS
): Promise<void> {
  send({ type: "preflight", key: "auth", status: "done" });

  if (!postId || typeof postId !== "string") {
    const message = "Missing or invalid post reference.";
    send({ type: "preflight", key: "input", status: "error", message });
    send({ type: "error", message, status: 400 });
    return;
  }
  send({ type: "preflight", key: "input", status: "done" });

  const { allowed, reason } = await checkProAccess(userId, "Photo framing");
  if (!allowed) {
    // Content Pro feature: the Free plan is refused. `error` is left out of
    // the event - on the stream the text travels as `message`, and a buffered
    // caller gets it back as `error` from respondByAccept (403).
    const { error: _error, ...proFlags } = proRequiredBody(reason ?? "");
    send({ type: "preflight", key: "subscription", status: "error", message: reason });
    send({ type: "error", message: reason, ...proFlags });
    return;
  }
  send({ type: "preflight", key: "subscription", status: "done" });

  // Same gate as every generation: the caption is written from the post, and
  // the post from the profile.
  const profile = await checkProfileReady(userId);
  if (!profile.ready) {
    send({ type: "preflight", key: "profile", status: "error", message: profile.message });
    send({ type: "error", message: profile.message, profileIncomplete: true, gaps: profile.gaps });
    return;
  }
  send({ type: "preflight", key: "profile", status: "done" });

  // Its own count, same size: framing a photo makes no paid image, and used to
  // eat into the limit for generating one.
  const rl = checkRateLimit(userId, "photo-frame", RATE_LIMITS.imageGeneration);
  if (!rl.allowed) {
    const message = `Too many requests. Try again in ${rl.retryAfterSecs}s.`;
    send({ type: "preflight", key: "ratelimit", status: "error", message });
    send({ type: "error", message, rateLimited: true, retryAfterSecs: rl.retryAfterSecs });
    return;
  }
  send({ type: "preflight", key: "ratelimit", status: "done" });

  const post = await prisma.post.findFirst({
    where: { id: postId, plan: { userId } },
    include: { plan: { include: { user: true } } },
  });
  if (!post) {
    const message = "Post not found";
    send({ type: "preflight", key: "post", status: "error", message });
    send({ type: "error", message, status: 404 });
    return;
  }

  const sourceUrl = uploadedPhotoOf(post);
  if (!sourceUrl) {
    const message = "Upload a photo to this post first, then frame it.";
    send({ type: "preflight", key: "post", status: "error", message });
    send({ type: "error", message, status: 400 });
    return;
  }

  let photo: Buffer;
  try {
    photo = await preparePhoto(await readFile(sourceUrl, SOURCE_MAX_BYTES));
  } catch (err) {
    // A bad photo or a file that is gone is the user's to fix (400); storage
    // that is slow or down is ours, and a retry will do (503).
    const theirs = err instanceof PhotoError || err instanceof NotOurFileError || /\((404|403|410)\)/.test((err as Error).message);
    const message =
      err instanceof PhotoError
        ? err.message
        : theirs
          ? "The photo could not be loaded. Please upload it again."
          : "The photo could not be loaded right now. Please try again shortly.";
    if (!(err instanceof PhotoError)) console.error(`[photo-frame] ${post.id} could not read ${storageKey(sourceUrl)}:`, (err as Error).message);
    send({ type: "preflight", key: "post", status: "error", message });
    send({ type: "error", message, status: theirs ? 400 : 503 });
    return;
  }
  send({ type: "preflight", key: "post", status: "done" });

  send({ type: "queue", total: 1, posts: [{ index: 0, id: post.id, title: post.title }] });
  const base = { type: "post", index: 0, id: post.id, title: post.title };
  const user = post.plan.user;

  const result = await produceVerifiedImage({
    post: { id: post.id, title: post.title, body: post.body, postType: post.postType },
    category: getImageCategory("photo-frame"),
    userProfile: {
      positioning: user.positioning,
      contentStyles: user.contentStyles,
      industry: user.industry || "business",
      name: user.name,
      headline: user.headline,
      summary: user.summary,
      targetAudience: user.targetAudience,
    },
    seed: post.id,
    // Next layout and palette on every run, like "generate again".
    themeOffset: 1 + parseImageHistory(post.imageHistory).length,
    author: { name: user.name, headline: user.headline },
    photo,
    deadline,
    signal,
    onStage: (e) => send({ ...base, ...e }),
  });

  if (stopIfCancelled(signal, send)) return;

  if (!result.ok) {
    refundRateLimit(userId, "photo-frame");
    const message =
      result.reason === "degraded"
        ? "AI is temporarily unavailable, so the caption could not be written. Please try again shortly."
        : result.message;
    send({ ...base, status: "error", message });
    send({ type: "error", message, status: result.reason === "degraded" ? 503 : 500 });
    return;
  }

  await prisma.$transaction(async (tx) => {
    // Row-locked and re-read, like every other image save: a generation that
    // finished meanwhile must stay in the history.
    await tx.$queryRaw`SELECT "id" FROM "Post" WHERE "id" = ${post.id} FOR UPDATE`;
    const fresh = await tx.post.findUnique({ where: { id: post.id }, select: { imageHistory: true } });
    await tx.post.update({
      where: { id: post.id },
      data: {
        imageUrl: result.url,
        imagePrompt: describeImageSpec(result.spec),
        imageHistory: appendImageHistory(fresh?.imageHistory ?? post.imageHistory, [result.url]),
        // A carousel would be published instead of this image, and an image and
        // a PDF document are mutually exclusive on LinkedIn.
        carouselImages: null,
        documentUrl: null,
        documentName: null,
      },
    });
  });
  send({ ...base, status: "done", url: result.url, renderer: result.kind, verify: result.verify });
  send({ type: "done", imageUrl: result.url });
}
