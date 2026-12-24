import { prisma } from "@/lib/prisma";
import { storeImageBuffer } from "@/lib/imagen";
import { CAROUSEL_MAX_SLIDES, getCarouselSpecPlan, syncCarouselSlides, type ImageSpec } from "@/lib/image-spec";
import { getImageCategory, resolveImageCategory } from "@/lib/image-categories";
import {
  renderVerifiedSlide,
  WEB_IMAGE_BUDGET_MS,
  CODE_RENDER_EXPECTED_MS,
} from "@/lib/generation/image-pipeline";
import { browserRendererAvailable } from "@/lib/render/browser-client";
import { DECK_VARIANTS } from "@/lib/render/templates/deck";
import { layoutVariantFor } from "@/lib/image-themes";
import { appendImageHistory, parseImageHistory } from "@/lib/image-history";
import { checkProAccess, proRequiredBody } from "@/lib/subscription-check";
import { checkRateLimit, RATE_LIMITS, refundRateLimit } from "@/lib/rate-limit";
import { checkProfileReady } from "@/lib/profile-guard";
import type { SendFn } from "@/lib/ndjson";
import { stopIfCancelled } from "@/lib/ndjson";

/**
 * The carousel pipeline, shared by the website and the mobile API.
 *
 * Extracted from app/api/generate/carousel/route.ts so both callers run the
 * same code rather than two copies that drift.
 *
 * That route built its own ReadableStream with a local finish() to close the
 * controller; ndjsonResponse does that, so the early returns are plain returns
 * now and the trailing catch is the onError argument instead.
 *
 * Authentication happens BEFORE this is called, so an auth failure is an HTTP
 * 401 rather than an event inside a 200 stream - which this route already did
 * correctly, unlike its three siblings.
 */

const IMAGE_GEN_LIMIT_PER_POST = 2;
/** Per slide after the plan: render + verify (+ a tightened re-render) + upload. */
const SLIDE_RESERVE_MS = CODE_RENDER_EXPECTED_MS * 2;

export async function runCarouselGeneration(
  userId: string,
  postId: string | undefined,
  send: SendFn,
  /** The route's request.signal, so a user who cancels is not charged. */
  signal?: AbortSignal,
  /**
   * Epoch ms the run must finish by. The website route (maxDuration 300) takes
   * the default; the mobile route (maxDuration 300) passes its own.
   */
  deadline: number = Date.now() + WEB_IMAGE_BUDGET_MS,
): Promise<void> {
  send({ type: "preflight", key: "auth", status: "done" });

  // Validate postId explicitly - Prisma would silently DROP an `undefined` id
  // filter and load an arbitrary post owned by the user, so never trust it.
  if (!postId || typeof postId !== "string") {
    send({ type: "error", message: "Missing or invalid post reference." });
    return;
  }

  // Content Pro plan
  const { allowed, reason } = await checkProAccess(userId, "Carousel generation");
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

  // Content-quality gate, same contract as the text routes. Four slides
  // is four model calls, so this is the most expensive thing an
  // incomplete profile can spend.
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

  // Rate limit
  const rl = checkRateLimit(userId, "image-gen", RATE_LIMITS.imageGeneration);
  if (!rl.allowed) {
    const message = `Too many requests. Try again in ${rl.retryAfterSecs}s.`;
    send({ type: "preflight", key: "ratelimit", status: "error", message });
    send({ type: "error", message, rateLimited: true, retryAfterSecs: rl.retryAfterSecs });
    return;
  }
  send({ type: "preflight", key: "ratelimit", status: "done" });

  // Load + own the post
  const post = await prisma.post.findFirst({
    where: { id: postId, plan: { userId } },
    include: { plan: { include: { user: true } } },
  });
  if (!post) {
    refundRateLimit(userId, "image-gen");
    send({ type: "preflight", key: "post", status: "error", message: "Post not found" });
    send({ type: "error", message: "Post not found" });
    return;
  }
  send({ type: "preflight", key: "post", status: "done", title: post.title });

  // Per-post generation cap (a whole carousel consumes one; admins are exempt)
  const isAdmin = post.plan.user.role === "admin";
  const sendLimitReached = () => {
    refundRateLimit(userId, "image-gen");
    const message = `Image generation limit reached (${IMAGE_GEN_LIMIT_PER_POST} per post). You can still upload custom images.`;
    send({ type: "preflight", key: "quota", status: "error", message, remaining: 0, limit: IMAGE_GEN_LIMIT_PER_POST });
    send({ type: "error", message, remaining: 0, limit: IMAGE_GEN_LIMIT_PER_POST });
  };
  if (!isAdmin && post.imageGenCount >= IMAGE_GEN_LIMIT_PER_POST) {
    sendLimitReached();
    return;
  }

  // RESERVE the generation before the planner runs - see the single-image
  // pipeline. Checked-then-incremented-at-save let two tabs both pass the cap
  // check; the conditional increment cannot. Refunded on every path that does
  // not save a deck. Admins are uncapped and counted at save as before.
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
  send({
    type: "preflight",
    key: "quota",
    status: "done",
    // What was left when this run started, as before the reservation existed.
    remaining: isAdmin ? null : IMAGE_GEN_LIMIT_PER_POST - post.imageGenCount,
    limit: IMAGE_GEN_LIMIT_PER_POST,
  });

  let saved = false;
  let refunded = false;
  /** Hand the reserved slot back (idempotent; never below 0). */
  const refundReservation = async (): Promise<void> => {
    if (!reserved || saved || refunded) return;
    refunded = true;
    try {
      await prisma.post.updateMany({
        where: { id: post.id, imageGenCount: { gte: 1 } },
        data: { imageGenCount: { decrement: 1 } },
      });
    } catch (err) {
      console.error(`[Carousel] ${post.id} could not refund the reserved generation:`, (err as Error).message);
    }
  };
  /** The count as stored now, after any refund - for an error's `remaining`. */
  const currentGenCount = async (): Promise<number> => {
    const r = await prisma.post.findUnique({ where: { id: post.id }, select: { imageGenCount: true } });
    return r?.imageGenCount ?? post.imageGenCount;
  };

  /** The rest of the run, with the slot held. Wrapped so the finally below refunds it. */
  const runReservedCarousel = async (): Promise<void> => {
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

    // Stage 1 - Planner: one Flash-Lite JSON spec for the whole deck - per-slide
    // headline, supporting line and labels, plus the ONE palette (from a menu of
    // three) the whole set shares.
    send({ type: "plan", status: "start", message: "Sending the full post to the planner" });
    // The style the posts model chose for this post. Slides are always laid out
    // in code (infographic slide layout), but the palette menu follows the style.
    const category = resolveImageCategory(post.imageStyle);
    const plan = await getCarouselSpecPlan(
      { title: post.title, body: post.body, postType: post.postType },
      category,
      userVisualProfile,
      // The planner leaves time for every slide's render, verify and upload.
      { seed: post.id, deadline: deadline - CAROUSEL_MAX_SLIDES * SLIDE_RESERVE_MS, signal }
    );

    // No real plan (planner unavailable or out of time): stop here, as the
    // single image does. The stand-in deck reads "<title> / Point 1 / Point 2 /
    // The Takeaway"; it used to be rendered, saved over the post's image, charged
    // one of its generations and reported as "Carousel created" - and a Ready
    // post then published it to LinkedIn.
    if (plan.degraded) {
      await refundReservation();
      const message =
        plan.degradedReason === "time"
          ? "Carousel generation ran out of time. Please try again in a moment."
          : "AI is temporarily unavailable, so we couldn't plan this carousel. Nothing was changed - please try again shortly.";
      send({ type: "plan", status: "error", message });
      send({
        type: "error",
        message,
        ...(reserved ? { remaining: IMAGE_GEN_LIMIT_PER_POST - (await currentGenCount()), limit: IMAGE_GEN_LIMIT_PER_POST } : {}),
        status: 503,
      });
      return;
    }

    const total = plan.slides.length;
    send({
      type: "plan",
      status: "done",
      themeId: plan.theme.id,
      // The web progress modal (GenerationProvider -> CarouselProgressModal)
      // reads `palette` and `style` as display strings; since the spec-plan
      // rewrite only `themeId` went out, so its Style/Palette chips stayed
      // empty. Added beside themeId, not instead of it: an app build may
      // already read the id. `style` is the layout the slides are actually
      // drawn in, not the post's own style: a photo or comic post still gets
      // an infographic deck, and naming its style here would misdescribe it.
      palette: plan.theme.name,
      style: getImageCategory("infographic").label,
      slides: plan.slides.map((s, i) => ({
        index: i,
        role: s.slideRole === "cover" || (!s.slideRole && i === 0) ? "hook" : s.slideRole === "close" || (!s.slideRole && i === total - 1) ? "takeaway" : s.slideRole === "recap" ? "recap" : "point",
        headline: s.headline,
        subheadline: s.subheadline ?? "",
        // Additive: the point's explanation, or the close's question.
        body: s.bodyText ?? "",
        nodes: s.nodes ?? [],
      })),
    });

    // Stage 2 - Renderer. Laid out in code, so the slide text is exact and the
    // set costs nothing; each slide is verified against its own spec and
    // tightened if it fails. Last moment a cancel costs nothing.
    if (stopIfCancelled(signal, send)) return;

    send({ type: "render", status: "start", total });
    plan.slides.forEach((_, i) => send({ type: "slide", index: i, status: "start" }));

    // Resolved once, never per slide: a per-slide palette breaks the set.
    const slideCategory = getImageCategory("infographic");

    // Two passes, so the saved deck never has a gap in its numbering. Each
    // slide draws its position ("dot 2 of 4"), and rendering + uploading in
    // one pass baked the PLANNED position into every slide - a slide that
    // failed in the middle left the deck reading 1, 2, 4 of 4.
    //
    // Pass 1 renders and verifies every planned slide, uploading nothing.
    // Pass 2 numbers the survivors 0..n-1 of n and uploads them; a slide whose
    // number did not change reuses its pass-1 buffer, so a clean deck costs no
    // extra render.
    //
    // Events stay keyed by the PLANNED index (the client listed the slides
    // from the plan event), so a dropped slide shows as an error on its own
    // row and a survivor's "done" lands on the row the user saw it start on.
    type Passing = {
      planned: number;
      spec: ImageSpec;
      buffer: Buffer;
      verify: "pass" | "skipped";
      /** The position this buffer was rendered with. */
      numbered: { index: number; total: number };
    };
    const slideStage = (planned: number) => (e: Record<string, unknown>) => {
      // Only retries are worth a slide event: rendering and verifying a
      // slide take milliseconds. The website reducer shows a retry as still
      // rendering; other clients read only start / done / error.
      if (e.status === "retry") send({ type: "slide", index: planned, status: "retry", reason: e.reason });
    };

    // One design for the whole deck, stepped by the decks this post already has
    // (single images do not count), so making it again moves to the next design.
    const decksBefore = parseImageHistory(post.imageHistory).filter((g) => g.length > 1).length;
    const variant = layoutVariantFor(post.id, decksBefore, DECK_VARIANTS);
    // And ONE engine: the browser when it can. If any slide fails there, every
    // slide is drawn again in satori, so a saved deck never mixes the two.
    let engine: "browser" | "satori" = browserRendererAvailable() ? "browser" : "satori";
    // The browser stops early enough to leave satori time for the whole deck.
    const engineDeadline = () => (engine === "browser" ? deadline - total * SLIDE_RESERVE_MS : deadline);

    let passing: Passing[] = [];
    for (let i = 0; i < total; i++) {
      if (signal?.aborted) break;
      const res = await renderVerifiedSlide(engine, slideCategory, plan.slides[i], plan.theme, post.id, {
        slide: { index: i, total, variant },
        deadline: engineDeadline(),
        signal,
        announced: true,
        onStage: slideStage(i),
      });
      // A cancel mid-render comes back as a failure; it is reported once, as a
      // cancel, below - not as this slide being unbuildable.
      if (signal?.aborted) break;
      if (!res.ok && engine === "browser") {
        console.warn(`[Carousel] ${post.id} slide ${i} failed in the browser - drawing the whole deck in satori: ${res.issues.join("; ")}`);
        engine = "satori";
        passing = [];
        i = -1;
        continue;
      }
      if (!res.ok) {
        send({
          type: "slide",
          index: i,
          status: "error",
          message: res.reason === "time" ? "Ran out of time for this slide" : "Slide could not be built",
        });
        continue;
      }
      passing.push({ planned: i, spec: res.spec, buffer: res.buffer, verify: res.verify, numbered: { index: i, total } });
    }

    // A point that dropped out must leave the cover's count and the recap's list
    // too, or the saved deck promises a point it does not have. A slide whose
    // words change is drawn again in pass 2 (its numbering no longer matches).
    const syncDeck = () => {
      const next = syncCarouselSlides(passing.map((p) => p.spec));
      passing = passing.flatMap((p, k) => {
        const spec = next[k];
        if (spec === p.spec) return [p];
        if (!spec) {
          send({ type: "slide", index: p.planned, status: "error", message: "Recap left out: too few points" });
          return [];
        }
        return [{ ...p, spec, numbered: { index: -1, total: 0 } }];
      });
    };
    if (passing.length < total) syncDeck();

    // Pass 2. Restarts whenever a slide drops out (a re-render that no longer
    // passes, or an upload that fails), because every survivor's dots then
    // change. Each restart removes one slide, so this runs at most `total`
    // times; the earlier uploads of an abandoned attempt are orphans for the
    // cleanup cron, never on the post.
    let images: string[] = [];
    let headlines: string[] = [];
    let outOfTime = false;
    while (passing.length > 0 && !signal?.aborted) {
      const n = passing.length;
      images = [];
      headlines = [];
      const uploaded: { planned: number; url: string; verify: "pass" | "skipped" }[] = [];
      let dropped = -1;
      let switched = false;

      for (let j = 0; j < n; j++) {
        if (signal?.aborted) break;
        const slide = passing[j];
        if (slide.numbered.index !== j || slide.numbered.total !== n) {
          // A renumber is a re-render, which needs time like any other.
          if (deadline - Date.now() < CODE_RENDER_EXPECTED_MS) {
            outOfTime = true;
            break;
          }
          const res = await renderVerifiedSlide(engine, slideCategory, slide.spec, plan.theme, post.id, {
            slide: { index: j, total: n, variant },
            deadline: engineDeadline(),
            signal,
            announced: true,
            onStage: slideStage(slide.planned),
          });
          if (signal?.aborted) break; // reported as a cancel below, not a broken slide
          if (!res.ok && engine === "browser") {
            console.warn(`[Carousel] ${post.id} renumbering failed in the browser - drawing the whole deck in satori: ${res.issues.join("; ")}`);
            engine = "satori";
            // No place matches this one, so every slide is drawn again.
            passing = passing.map((p) => ({ ...p, numbered: { index: -1, total: 0 } }));
            switched = true;
            break;
          }
          if (!res.ok) {
            send({ type: "slide", index: slide.planned, status: "error", message: "Slide could not be built" });
            dropped = j;
            break;
          }
          passing[j] = { ...slide, spec: res.spec, buffer: res.buffer, verify: res.verify, numbered: { index: j, total: n } };
        }
        const ready = passing[j];
        try {
          // Uploaded only after it passed - card-<postId>-c<j>-<epoch>.png,
          // numbered by its place in the SAVED deck.
          const url = await storeImageBuffer(
            "code",
            post.id,
            { buffer: ready.buffer, ext: "png", contentType: "image/png" },
            { index: j }
          );
          uploaded.push({ planned: ready.planned, url, verify: ready.verify });
          images.push(url);
          headlines.push(ready.spec.headline);
        } catch (err) {
          console.error(`[Carousel] ${post.id} slide ${ready.planned} upload failed:`, (err as Error).message);
          send({ type: "slide", index: ready.planned, status: "error", message: "Slide could not be saved" });
          dropped = j;
          break;
        }
      }

      if (outOfTime || signal?.aborted) break;
      if (switched) continue;
      if (dropped >= 0) {
        passing = passing.filter((_, k) => k !== dropped);
        syncDeck();
        continue;
      }
      // The whole deck is uploaded with gap-free numbering: only now does each
      // slide report done, so a client never shows a URL that is not saved.
      for (const u of uploaded) send({ type: "slide", index: u.planned, status: "done", url: u.url, verify: u.verify });
      break;
    }

    // The point that actually charges someone - see the single-image pipeline
    // for the reasoning. Slides already uploaded stay orphaned for the cleanup
    // cron; nothing is attached to the post and the reserved generation is
    // refunded. Checked before the empty-deck error, so a cancel is reported
    // as a cancel.
    if (stopIfCancelled(signal, send)) return;

    if (outOfTime) {
      // Never save a deck half-renumbered: refund and ask for a retry.
      await refundReservation();
      send({
        type: "error",
        message: "Carousel generation ran out of time. Please try again in a moment.",
        ...(reserved ? { remaining: IMAGE_GEN_LIMIT_PER_POST - (await currentGenCount()), limit: IMAGE_GEN_LIMIT_PER_POST } : {}),
      });
      return;
    }

    if (passing.length === 0 || images.length === 0) {
      await refundReservation();
      send({
        type: "error",
        message: "Carousel generation failed - no slides passed our quality checks. Please try again.",
        ...(reserved ? { remaining: IMAGE_GEN_LIMIT_PER_POST - (await currentGenCount()), limit: IMAGE_GEN_LIMIT_PER_POST } : {}),
      });
      return;
    }
    const savedPrompt = headlines.join(" / ");

    // Stage 3 - Persist to the post.
    send({ type: "save", status: "start" });
    const row = await prisma.$transaction(async (tx) => {
      // Re-read the history inside the write: the row was loaded before the
      // plan and render, and an image generated meanwhile in another tab
      // would otherwise be dropped from it. Row-locked first (same lock as
      // the single-image save): a plain read under READ COMMITTED takes none,
      // so two saves landing together could still drop one append.
      await tx.$queryRaw`SELECT "id" FROM "Post" WHERE "id" = ${post.id} FOR UPDATE`;
      const fresh = await tx.post.findUnique({ where: { id: post.id }, select: { imageHistory: true } });
      return tx.post.update({
        where: { id: post.id },
        data: {
          carouselImages: JSON.stringify(images),
          imageUrl: images[0], // first slide doubles as the single-image fallback
          imagePrompt: savedPrompt,
          // A reserved run was counted up front; only an admin's is counted
          // here, atomically (a stale count + 1 could undo a concurrent one).
          ...(reserved ? {} : { imageGenCount: { increment: 1 } }),
          imageHistory: appendImageHistory(fresh?.imageHistory ?? post.imageHistory, images),
          documentUrl: null,
          documentName: null,
        },
        select: { imageGenCount: true },
      });
    });
    saved = true;
    send({ type: "save", status: "done" });

    const remaining = IMAGE_GEN_LIMIT_PER_POST - row.imageGenCount;
    send({
      type: "done",
      carouselImages: images,
      imageUrl: images[0],
      count: images.length,
      remaining,
      limit: IMAGE_GEN_LIMIT_PER_POST,
    });
  };

  try {
    await runReservedCarousel();
  } finally {
    // Cancelled, empty deck, out of time or thrown: nothing was saved, so the
    // user keeps the generation.
    // A failed run gives back its place in the five-minute limit too; a
    // cancelled one does not (see the single-image run).
    if (!saved && !signal?.aborted) refundRateLimit(userId, "image-gen");
    await refundReservation();
  }
}
