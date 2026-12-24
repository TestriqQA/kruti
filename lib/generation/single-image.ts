import { prisma } from "@/lib/prisma";
import { describeImageSpec } from "@/lib/image-spec";
import { resolveImageCategory } from "@/lib/image-categories";
import { produceVerifiedImage, WEB_IMAGE_BUDGET_MS } from "@/lib/generation/image-pipeline";
import { appendImageHistory, parseImageHistory } from "@/lib/image-history";
import { checkProAccess, proRequiredBody } from "@/lib/subscription-check";
import { checkRateLimit, RATE_LIMITS, refundRateLimit } from "@/lib/rate-limit";
import { checkProfileReady } from "@/lib/profile-guard";
import type { SendFn } from "@/lib/ndjson";
import { stopIfCancelled } from "@/lib/ndjson";

/**
 * Single-post image generation, shared by the website and the mobile API.
 *
 * Extracted from app/api/generate/image/route.ts. The bulk pipeline only
 * accepts posts with no image yet (it filters imageUrl: null), so this is the
 * only way to REGENERATE the image on a post that already has one - which is
 * what the app editor needs.
 *
 * Emits events rather than returning a Response, so both callers can wrap it in
 * respondByAccept(): the website asks for NDJSON and draws the live pipeline,
 * the mobile app asks for JSON and gets exactly the body it got before. The
 * event vocabulary is deliberately the bulk pipeline's - preflight / queue /
 * post - so the client reducer that already renders bulk runs renders this one
 * with no new code.
 *
 * Authentication happens before this is called; a 401 never originates here.
 *
 * Every terminal event's HTTP status is preserved from the Response-returning
 * version this replaces, via respondByAccept's statusForError(). A run that
 * finishes WITHOUT an image is still a `done` carrying error text, because that
 * case answered 200 before and the app branches on `imageUrl` being null.
 */

const IMAGE_GEN_LIMIT_PER_POST = 2;

export async function runSingleImageGeneration(
  userId: string,
  postId: unknown,
  customPrompt: unknown,
  send: SendFn,
  /** The route's request.signal, so a user who cancels is not charged. */
  signal?: AbortSignal,
  /**
   * Epoch ms the image must be stored by. The website route (maxDuration 300)
   * takes the default; the mobile route (maxDuration 300) passes its own.
   */
  deadline: number = Date.now() + WEB_IMAGE_BUDGET_MS,
): Promise<void> {
  // The caller has already authenticated. Emitted so the website's pipeline
  // shows its first check complete rather than stuck pending.
  send({ type: "preflight", key: "auth", status: "done" });

  // Prisma DROPS an `undefined` id filter, so without this the lookup below
  // collapses to { plan: { userId } } and regenerates an arbitrary post of the
  // caller's. Same hazard the carousel pipeline guards against.
  if (!postId || typeof postId !== "string") {
    const message = "Missing or invalid post reference.";
    send({ type: "preflight", key: "input", status: "error", message });
    send({ type: "error", message, status: 400 });
    return;
  }
  send({ type: "preflight", key: "input", status: "done" });

  const { allowed, reason } = await checkProAccess(userId, "Image generation");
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

  // Content-quality gate, same contract as the text routes. The image is
  // briefed from the post and the post is written from the profile, so artwork
  // for a generic post is a model call the user throws away the moment their
  // profile is filled in. Blocked with the gaps so the client can link straight
  // to the fix.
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

  const rl = checkRateLimit(userId, "image-gen", RATE_LIMITS.imageGeneration);
  if (!rl.allowed) {
    const message = `Too many requests. Try again in ${rl.retryAfterSecs}s.`;
    send({ type: "preflight", key: "ratelimit", status: "error", message });
    send({ type: "error", message, rateLimited: true, retryAfterSecs: rl.retryAfterSecs });
    return;
  }
  send({ type: "preflight", key: "ratelimit", status: "done" });

  // Validate customPrompt to prevent prompt injection / resource exhaustion
  if (customPrompt && (typeof customPrompt !== "string" || customPrompt.length > 2000)) {
    refundRateLimit(userId, "image-gen");
    const message = "Image prompt must be under 2000 characters";
    send({ type: "preflight", key: "input", status: "error", message });
    send({ type: "error", message, status: 400 });
    return;
  }

  // Narrowed for the rest of the function. The check above already rejected
  // a non-string or over-long value, so a truthy customPrompt is a usable
  // string - but TypeScript cannot carry that through from a compound test.
  const prompt: string | null =
    typeof customPrompt === "string" && customPrompt.length > 0 ? customPrompt : null;

  const post = await prisma.post.findFirst({
    where: { id: postId, plan: { userId: userId } },
    include: { plan: { include: { user: true } } },
  });
  if (!post) {
    refundRateLimit(userId, "image-gen");
    const message = "Post not found";
    send({ type: "preflight", key: "post", status: "error", message });
    send({ type: "error", message, status: 404 });
    return;
  }
  send({ type: "preflight", key: "post", status: "done" });

  // Enforce per-post image generation limit (Admins have no limits)
  const isAdmin = post.plan.user.role === "admin";
  const sendLimitReached = () => {
    refundRateLimit(userId, "image-gen");
    const message = `Image generation limit reached (${IMAGE_GEN_LIMIT_PER_POST} per post). You can still upload a custom image.`;
    send({ type: "preflight", key: "quota", status: "error", message });
    send({
      type: "error",
      message,
      remaining: 0,
      limit: IMAGE_GEN_LIMIT_PER_POST,
      status: 429,
    });
  };
  if (!isAdmin && post.imageGenCount >= IMAGE_GEN_LIMIT_PER_POST) {
    sendLimitReached();
    return;
  }

  // RESERVE the generation before any model call. Checking the count read
  // above and incrementing at save left a window of most of a minute: two
  // tabs (or a double tap) both passed the check and both spent paid draws,
  // and the post ended up over its cap. The conditional increment is atomic in
  // the database, so only as many runs as there are slots get through. Every
  // path that ends without an image hands the slot back (refundReservation).
  // Admins are uncapped, so they are counted at save as before.
  let reserved = false;
  if (!isAdmin) {
    const claim = await prisma.post.updateMany({
      where: { id: post.id, imageGenCount: { lt: IMAGE_GEN_LIMIT_PER_POST } },
      data: { imageGenCount: { increment: 1 } },
    });
    if (claim.count === 0) {
      sendLimitReached();
      return;
    }
    reserved = true;
  }
  send({ type: "preflight", key: "quota", status: "done" });

  // One row, so the pipeline's item list has something to fill in. The bulk
  // run sends this same shape for each of its posts.
  send({
    type: "queue",
    total: 1,
    posts: [{ index: 0, id: post.id, title: post.title }],
  });
  const base = { type: "post", index: 0, id: post.id, title: post.title };

  const industry = post.plan.user.industry || "business";
  const userVisualProfile = {
    positioning: post.plan.user.positioning,
    contentStyles: post.plan.user.contentStyles,
    industry,
    name: post.plan.user.name,
    headline: post.plan.user.headline, // the actual ROLE that drives the imagery
    summary: post.plan.user.summary,
    targetAudience: post.plan.user.targetAudience,
  };

  // Every image is drawn from its ImageSpec, which is written from the post
  // itself - a free-text prompt has nothing to steer. An API caller (the
  // mobile app) may still send one; it is logged and otherwise ignored.
  if (prompt) {
    console.warn(`[image] customPrompt ignored for ${post.id}: images are drawn from the post's spec`);
  }

  // Set once the image is on the post; until then the reservation is refunded.
  let saved = false;
  let refunded = false;
  let paidDraw = false;
  /**
   * Give the reserved slot back - a run that saved nothing must not cost the
   * user one of the post's generations (degraded, failed, out of time,
   * cancelled, or thrown). Idempotent: called before a terminal event so its
   * `remaining` is right, and again by the finally as the catch-all.
   * Guarded at >= 1 so a count reset meanwhile can never go negative.
   */
  const refundReservation = async (): Promise<void> => {
    if (!reserved || saved || refunded) return;
    refunded = true;
    try {
      await prisma.post.updateMany({
        where: { id: post.id, imageGenCount: { gte: 1 } },
        data: { imageGenCount: { decrement: 1 } },
      });
    } catch (err) {
      console.error(`[image] ${post.id} could not refund the reserved generation:`, (err as Error).message);
    }
  };
  /** The count as stored now, after any reservation / refund - for `remaining`. */
  const currentGenCount = async (): Promise<number> => {
    const row = await prisma.post.findUnique({ where: { id: post.id }, select: { imageGenCount: true } });
    return row?.imageGenCount ?? post.imageGenCount;
  };

  try {
    // Spec -> render (model or code, by style) -> verify -> retry/fallback ->
    // upload. Stage events go out under this post's row.
    const category = resolveImageCategory(post.imageStyle);
    const result = await produceVerifiedImage({
      post: { id: post.id, title: post.title, body: post.body, postType: post.postType },
      category,
      userProfile: userVisualProfile,
      // Regenerating steps onto the NEXT palette rather than redrawing the same
      // one - pressing "generate again" means the last result was not wanted.
      // Starts at 1: offset 0 belongs to this post's carousel.
      seed: post.id,
      themeOffset: 1 + parseImageHistory(post.imageHistory).length,
      author: { name: post.plan.user.name, headline: post.plan.user.headline },
      deadline,
      signal,
      onStage: (e) => {
        // The model only reaches its check with a picture that was paid for.
        if (e.status === "verifying" && e.renderer === "model") paidDraw = true;
        send({ ...base, ...e });
      },
    });

    // A degraded spec means the text model was unavailable, so it knows nothing
    // about the post beyond its title. Refuse rather than spend one of the
    // post's generations on a card that says nothing. (A spec cut short by the
    // deadline is reason "time", not "degraded", and is handled below.)
    if (!result.ok && result.reason === "degraded") {
      await refundReservation();
      const message =
        "AI is temporarily unavailable, so we couldn't read this post properly. Rather than generate a generic image, we've stopped here - please try again shortly.";
      send({ ...base, status: "error", message });
      send({
        type: "error",
        message,
        remaining: IMAGE_GEN_LIMIT_PER_POST - (await currentGenCount()),
        limit: IMAGE_GEN_LIMIT_PER_POST,
        status: 503,
      });
      return;
    }

    // The point that actually charges someone. Everything above has already
    // been paid for in model calls, but the user asked to stop, so the image
    // is not saved to the post and the reserved generation is refunded (by the
    // finally) - they keep the generation they cancelled. (A run cancelled
    // mid-pipeline returns "cancelled" without uploading anything; this
    // catches both.)
    if (stopIfCancelled(signal, send)) return;

    const imageUrl = result.ok ? result.url : null;

    if (result.ok) {
      const row = await prisma.$transaction(async (tx) => {
        // Re-read the history inside the write: the row was loaded before a
        // pipeline that can run for minutes, and a carousel or another tab's
        // generation saved meanwhile would otherwise be dropped from it.
        // Row-locked first: under Postgres READ COMMITTED a plain read in a
        // transaction takes no lock, so two saves landing together could
        // still both read the same history and one append would be lost.
        // The carousel save takes the same lock, so they queue behind each other.
        await tx.$queryRaw`SELECT "id" FROM "Post" WHERE "id" = ${post.id} FOR UPDATE`;
        const fresh = await tx.post.findUnique({ where: { id: post.id }, select: { imageHistory: true } });
        return tx.post.update({
          where: { id: post.id },
          data: {
            imageUrl: result.url,
            imagePrompt: describeImageSpec(result.spec),
            // A reserved run was counted up front; only an admin's run is
            // counted here. Atomic either way: a stale count + 1 could undo a
            // concurrent generation.
            ...(reserved ? {} : { imageGenCount: { increment: 1 } }),
            // Keep every generated image in the per-post history so it stays reusable
            imageHistory: appendImageHistory(fresh?.imageHistory ?? post.imageHistory, [result.url]),
            // An image and a PDF document are mutually exclusive on LinkedIn,
            // and a carousel is published ahead of a single image: the new
            // image replaces both, or the user would still post the old deck.
            carouselImages: null,
            documentUrl: null,
            documentName: null,
          },
          select: { imageGenCount: true },
        });
      });
      saved = true;
      send({ ...base, status: "done", url: result.url, renderer: result.kind, verify: result.verify });

      send({
        type: "done",
        imageUrl,
        remaining: IMAGE_GEN_LIMIT_PER_POST - row.imageGenCount,
        limit: IMAGE_GEN_LIMIT_PER_POST,
        ...(isAdmin && { unlimited: true }),
      });
      return;
    }

    // No image: failed checks, an upload error, or out of time. The out-of-time
    // message (OUT_OF_TIME_MESSAGE in the pipeline) asks for a retry - the post
    // and the AI are fine, the run was just too late - and the slot is handed
    // back so that retry is not charged.
    await refundReservation();
    send({ ...base, status: "error", message: result.message });

    // Deliberately a `done` even when no image was produced: that case answered
    // HTTP 200 with { imageUrl: null, error } before this was a stream, and the
    // app branches on imageUrl rather than on the status code.
    send({
      type: "done",
      imageUrl,
      remaining: IMAGE_GEN_LIMIT_PER_POST - (await currentGenCount()),
      limit: IMAGE_GEN_LIMIT_PER_POST,
      error: result.message,
    });
  } finally {
    // A run that failed does not use up the five-minute limit either, unless it
    // was cancelled or had already paid for a picture: both get their generation
    // back, so this limit is the only thing that stops paid draws in a loop.
    if (!saved && !signal?.aborted && !paidDraw) refundRateLimit(userId, "image-gen");
    await refundReservation();
  }
}
