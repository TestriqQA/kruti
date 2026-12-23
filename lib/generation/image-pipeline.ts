import {
  generateModelImageBuffer,
  renderCodeImageBuffer,
  storeImageBuffer,
  type ImageBufferResult,
} from "@/lib/imagen";
import { resolveImageSize, type ImageSize } from "@/lib/pricing";
import { getImageCategory, routeFor, type ImageCategory } from "@/lib/image-categories";
import {
  getImageSpec,
  normalizeSpecForLayout,
  toCodeFallbackSpec,
  hasBrowserContent,
  toSatoriSpec,
  toSatoriSlide,
  type ImageSpec,
} from "@/lib/image-spec";
import { LABEL_CHECK_MS, verifyBrowserRender, verifyCodeRender, verifyModelImage } from "@/lib/image-verify";
import { browserRendererAvailable, renderHtmlInBrowser } from "@/lib/render/browser-client";
import { buildBrowserHtml, buildSlideHtml, hasBrowserTemplate } from "@/lib/render/templates";
import type { DeckSlide } from "@/lib/render/templates/deck";
import { warmUpOcr } from "@/lib/ocr";
import { photoDataUri } from "@/lib/render/photo";
import { photoBoxFor } from "@/lib/render/templates/photo-frame";
import { SATORI_PHOTO_BOX } from "@/lib/render-card";
import { clampHeadline } from "@/lib/image-brief";
import { promptField } from "@/lib/preview-tools";
import type { ImageTheme } from "@/lib/image-themes";
import type { UserVisualProfile } from "@/lib/prompts";
import type { StreamEvent } from "@/lib/ndjson";

/**
 * One verified image, start to finish (server-only).
 *
 *   route (routeFor, via getImageSpec) -> ImageSpec (Flash-Lite, JSON schema)
 *   -> render (model: Gemini image / code: headless browser for "browser"
 *      styles, satori for the rest and as the browser's stand-in)
 *   -> verify against the SAME spec (model: sharp + OCR / code: laid-out text
 *      boxes from satori or the browser)
 *   -> retry (model: redraw with fix notes / code: tighten the spec)
 *   -> AI final fallback: the mapped code style, verified the same way
 *   -> upload ONLY the buffer that passed.
 *
 * Shared by the editor's single image and the bulk run; the carousel uses
 * renderVerifiedSlide() per slide. Nothing here writes to the database or
 * decides policy (refuse vs skip a degraded spec, cancel vs charge) - those
 * stay with the callers, which already own the post row and the events.
 *
 * Failed attempts are never uploaded: lib/usage-analytics.ts counts paid
 * images from `post-` blobs, so a rejected draft must not look like a
 * delivered one - and the orphan cleanup would only find it a day later.
 * What they cost is not lost: the delivered image's name carries -m<N>, the
 * number of Gemini draws made for it (storeImageBuffer).
 */

// ─── Time budget ─────────────────────────────────────────────────────────────
// Every step below starts only when the time left covers its EXPECTED duration,
// so a retry can never push a route past its maxDuration.

/**
 * Web image routes run with maxDuration 300, like mobile. Measured live: the
 * spec call takes 7-21s and a 4K Gemini image ~38s, so 60s could not fit even
 * one AI draw plus its verify - every AI image fell back to code. 15s of
 * headroom for the stream to close.
 */
export const WEB_IMAGE_BUDGET_MS = 285_000;
/** The three mobile image routes run with maxDuration 300. */
export const MOBILE_IMAGE_BUDGET_MS = 285_000;

/**
 * Typical Gemini image draw by size (measured: 4K ~38s, 2K ~19s). A draw only
 * starts when the time left covers this, so a retry never overruns the route.
 */
const AI_IMAGE_EXPECTED_BY_SIZE: Record<ImageSize, number> = { "1K": 15_000, "2K": 25_000, "4K": 45_000 };
export function aiImageExpectedMs(): number {
  return AI_IMAGE_EXPECTED_BY_SIZE[resolveImageSize()];
}
/** Satori + sharp measured ~260ms a render; 1.5s covers a cold font load and a busy box. */
export const CODE_RENDER_EXPECTED_MS = 1_500;
/**
 * One image-renderer round trip: ~0.1s warm and ~0.6s with a browser launch on
 * a laptop. 3s covers a cold start on the box and one render queued ahead.
 * A browser attempt starts only when this AND the satori stand-in still fit.
 */
const BROWSER_RENDER_EXPECTED_MS = 3_000;
/** The most one browser attempt may take before the stand-in takes over. */
const BROWSER_RENDER_TIMEOUT_MS = 12_000;
/**
 * sharp checks + OCR (8s budget, up to three passes, inside verifyModelImage) on a warm worker.
 * The scene-label read (1.7-3.3s measured, LABEL_CHECK_MS at most) is not reserved here: it runs
 * only in the time OCR leaves, and is skipped when that is too little.
 */
const MODEL_VERIFY_EXPECTED_MS = 8_500;
/** OCR budget passed to verifyModelImage - same as its own default. Most images use one ~0.7s pass. */
const OCR_BUDGET_MS = 8_000;
/** Blob upload plus the caller's one DB write. */
const SAVE_RESERVE_MS = 2_000;
/**
 * An ImageSpec call at its measured worst (7-21s, so 22s). Used only to decide
 * whether a bulk post can still START: below this the spec call would most
 * likely be cut off by the deadline. Sized to the worst case, not the median -
 * a post started at the median is cut off about half the time.
 */
const SPEC_TYPICAL_MS = 22_000;

/** The least time a whole image (spec + code render + save) needs to be worth starting. */
export const IMAGE_PIPELINE_MIN_START_MS = SPEC_TYPICAL_MS + CODE_RENDER_EXPECTED_MS + SAVE_RESERVE_MS;

/** The tail a model-route attempt must leave free: its verify, the code fallback, the save. */
const MODEL_TAIL_RESERVE_MS = MODEL_VERIFY_EXPECTED_MS + CODE_RENDER_EXPECTED_MS + SAVE_RESERVE_MS;

/** A draw plus one redraw with fix notes. A third rarely fixes what two did not, and costs a paid image. */
const MODEL_MAX_ATTEMPTS = 2;
/**
 * The first render plus two tightened ones. Each tightening shortens or drops
 * what failed, so by the third there is little left that can still fail.
 */
const CODE_MAX_ATTEMPTS = 3;

const FAILED_CHECKS_MESSAGE =
  "We couldn't build an image for this post that passed our quality checks. Please try again.";
const OUT_OF_TIME_MESSAGE = "Image generation ran out of time. Please try again in a moment.";

// ─── Types ───────────────────────────────────────────────────────────────────

export type ImageRendererKind = "model" | "code";

/**
 * Additive event fields the pipeline reports. The caller adds its own frame
 * (type "post", index, id, title) - so the website reducer and the mobile app
 * keep the event shape they already read, with new statuses only.
 */
export type StageEmitter = (event: StreamEvent) => void;

export interface ProduceImageInput {
  post: { id: string; title: string; body: string; postType: string };
  /** Already resolved (resolveImageCategory). */
  category: ImageCategory;
  userProfile?: UserVisualProfile;
  /** Palette seed: the post id, or a shared seed for a bulk run. */
  seed: string;
  /** Palette step: regenerate = 1 + imageHistory.length, bulk = index. */
  themeOffset: number;
  author?: { name?: string | null; headline?: string | null };
  /**
   * A photo style's picture: the user's own photo, cleaned by preparePhoto().
   * Required for a userPhoto category; ignored by every other.
   */
  photo?: Buffer;
  /** Epoch ms by which the image must be stored. */
  deadline: number;
  signal?: AbortSignal;
  onStage?: StageEmitter;
}

export type ProducedImage =
  | {
      ok: true;
      url: string;
      kind: ImageRendererKind;
      /** The spec actually drawn (tightened or code-fallback version included). */
      spec: ImageSpec;
      /** The category actually drawn - the code fallback's when the AI image lost. */
      category: ImageCategory;
      theme: ImageTheme;
      verify: "pass" | "skipped";
      /** Renders tried, across both renderers. */
      attempts: number;
    }
  | {
      ok: false;
      /**
       * degraded  - the spec model was unavailable; callers refuse (editor) or skip (bulk)
       * cancelled - the signal fired; callers report it with stopIfCancelled
       * time      - the deadline left no room for a render, or cut the spec call short
       * failed    - every render failed verification, or the renderer threw
       */
      reason: "degraded" | "cancelled" | "time" | "failed";
      message: string;
      attempts: number;
      spec?: ImageSpec;
    };

type CodeRenderResult =
  | {
      ok: true;
      buffer: Buffer;
      spec: ImageSpec;
      /** The style actually drawn: a browser style's satori stand-in when the browser lost. */
      category: ImageCategory;
      engine: "browser" | "satori";
      attempts: number;
      verify: "pass" | "skipped";
    }
  | { ok: false; reason: "failed" | "time"; attempts: number; issues: string[] };

// ─── Entry point ─────────────────────────────────────────────────────────────

export async function produceVerifiedImage(input: ProduceImageInput): Promise<ProducedImage> {
  const { post, category, deadline, signal } = input;
  const emit = input.onStage ?? (() => {});
  const route = routeFor(category);
  // A photo style without its photo would frame an empty box.
  if (category.userPhoto && !input.photo) {
    return { ok: false, reason: "failed", message: "There is no photo to frame.", attempts: 0, spec: undefined };
  }

  // Start the OCR worker now so its ~1s cold start overlaps the spec call
  // instead of eating the verify budget. Only for the model route: the code
  // verifier never reads pixels.
  if (route === "model") warmUpOcr();

  emit({ status: "brief", category: category.label, renderer: route });

  // The spec may use everything except the time a code render + save needs:
  // a model route whose spec ran long still ends in a (code) image.
  const { spec, theme, degraded, degradedReason } = await getImageSpec(
    { title: post.title, body: post.body, postType: post.postType },
    category,
    input.userProfile,
    {
      seed: input.seed,
      themeOffset: input.themeOffset,
      deadline: deadline - CODE_RENDER_EXPECTED_MS - SAVE_RESERVE_MS,
      signal,
    }
  );
  if (signal?.aborted) return cancelledResult(0, spec);
  // The deadline cut the spec call short (or it never started): the run was
  // late, the model may be fine. Reported as "time" so callers say "try again"
  // instead of "AI is unavailable".
  if (degraded && degradedReason === "time") {
    return { ok: false, reason: "time", message: OUT_OF_TIME_MESSAGE, attempts: 0, spec };
  }
  if (degraded) {
    return {
      ok: false,
      reason: "degraded",
      message: "AI is temporarily unavailable, so this post could not be read properly.",
      attempts: 0,
      spec,
    };
  }

  // getImageSpec moved a model style onto its code style when the AI route is
  // off; spec.categoryId names what it was actually written for.
  const specCategory = getImageCategory(spec.categoryId);

  if (spec.renderer === "code") {
    const res = await renderVerifiedCode(specCategory, spec, theme, post.id, {
      author: input.author,
      photo: input.photo,
      deadline,
      signal,
      onStage: emit,
    });
    if (signal?.aborted) return cancelledResult(res.attempts, spec);
    if (!res.ok) return codeFailure(res);
    return storeResult("code", post.id, pngOf(res.buffer), res.spec, res.category, theme, res.verify, res.attempts);
  }

  return runModelRoute(input, spec, specCategory, theme, emit);
}

// ─── Model route ─────────────────────────────────────────────────────────────

async function runModelRoute(
  input: ProduceImageInput,
  spec: ImageSpec,
  category: ImageCategory,
  theme: ImageTheme,
  emit: StageEmitter
): Promise<ProducedImage> {
  const { post, deadline, signal } = input;
  let attempts = 0;
  let fixNotes: string[] = [];
  let lastProblem = "";

  for (let attempt = 1; attempt <= MODEL_MAX_ATTEMPTS; attempt++) {
    if (signal?.aborted) return cancelledResult(attempts, spec);
    // Everything left after the tail reserve may go to the draw itself; it
    // only STARTS when that covers a typical draw.
    const drawBudget = deadline - Date.now() - MODEL_TAIL_RESERVE_MS;
    if (drawBudget < aiImageExpectedMs()) {
      lastProblem = lastProblem || "not enough time left for an AI image";
      break;
    }

    if (attempt === 1) {
      emit({ status: "rendering", category: category.label, headline: spec.headline, renderer: "model", attempt });
    } else {
      emit({ status: "retry", renderer: "model", reason: lastProblem, attempt });
    }

    attempts++;
    let drawError = "";
    const drawn = await generateModelImageBuffer(spec, category, theme, {
      fixNotes,
      signal,
      timeoutMs: drawBudget,
      onError: (m) => {
        drawError = m;
      },
    });
    if (signal?.aborted) return cancelledResult(attempts, spec);
    if (!drawn) {
      // No new fix notes: the draw failed, not the checks, so the same prompt
      // is the right one to try again.
      lastProblem = drawError || "the image model returned no image";
      console.warn(`[ImagePipeline] ${post.id} model attempt ${attempt}: ${lastProblem}`);
      continue;
    }

    emit({ status: "verifying", renderer: "model", attempt, ...promptField(drawn.prompt) });
    const remainingForOcr = deadline - Date.now() - CODE_RENDER_EXPECTED_MS - SAVE_RESERVE_MS;
    const verdict = await verifyModelImage(drawn.buffer, spec, {
      // A short budget makes OCR return null -> "skipped" -> delivered. That is
      // the documented trade: never fail an image because our checker was slow.
      timeoutMs: Math.max(250, Math.min(OCR_BUDGET_MS, remainingForOcr)),
      // Whatever the OCR budget leaves; too little and the label read is skipped.
      labelCheckMs: Math.min(LABEL_CHECK_MS, remainingForOcr - OCR_BUDGET_MS),
    });
    if (signal?.aborted) return cancelledResult(attempts, spec);

    if (verdict.status !== "fail") {
      if (verdict.status === "skipped") {
        console.warn(`[ImagePipeline] ${post.id} model image delivered unverified: ${verdict.issues.join("; ")}`);
      }
      return storeResult("model", post.id, drawn, spec, category, theme, verdict.status, attempts, attempts);
    }

    console.warn(`[ImagePipeline] ${post.id} model attempt ${attempt} failed checks: ${verdict.issues.join("; ")}`);
    fixNotes = verdict.issues;
    lastProblem = verdict.issues[0] ?? "the image failed its checks";
  }

  // The AI image lost (failed checks, no image, or no time): draw the same
  // words in the category's mapped code style, same palette, no model call.
  const fallback = toCodeFallbackSpec(spec, category);
  emit({
    status: "retry",
    renderer: "code",
    reason: lastProblem ? `${lastProblem} - drawing it in code instead` : "drawing it in code instead",
    category: fallback.category.label,
  });
  const res = await renderVerifiedCode(fallback.category, fallback.spec, theme, post.id, {
    author: input.author,
    deadline,
    signal,
    onStage: emit,
    attemptOffset: attempts,
    announced: true,
  });
  if (signal?.aborted) return cancelledResult(attempts + res.attempts, fallback.spec);
  if (!res.ok) return codeFailure({ ...res, attempts: attempts + res.attempts });
  return storeResult(
    "code",
    post.id,
    pngOf(res.buffer),
    res.spec,
    res.category,
    theme,
    res.verify,
    attempts + res.attempts,
    // Every paid draw the AI route made before falling back - failed and
    // aborted ones included - so analytics can bill this "free" card for them.
    attempts
  );
}

// ─── Code route (single images and carousel slides) ─────────────────────────

interface CodeRenderOpts {
  author?: { name?: string | null; headline?: string | null };
  /** A photo style's picture (ProduceImageInput.photo), cropped per engine and layout. */
  photo?: Buffer;
  deadline: number;
  signal?: AbortSignal;
  onStage?: StageEmitter;
  /** Attempts already spent by the caller (the model route), for event numbering. */
  attemptOffset?: number;
  /** The caller already announced this render (the model fallback's "retry"). */
  announced?: boolean;
}

/** A carousel slide's options: its place in the deck and the deck's design. */
type SlideRenderOpts = CodeRenderOpts & { slide: DeckSlide };

/**
 * Render a code spec, verify the laid-out text, and on failure TIGHTEN the
 * spec and render again. A plain re-render would fail identically - both
 * renderers are deterministic - so each retry shortens or drops exactly the
 * strings the verifier named. Returns the passing buffer, never uploads.
 *
 * A "browser" style goes to the image-renderer service first. When the service
 * is off, down, out of time or cannot pass verification, the style's satori
 * stand-in draws the ORIGINAL spec (its own layout, or toSatoriSpec's
 * conversion), with the same tightening. Events say renderer "code" either way;
 * only the logs name the engine.
 */
export async function renderVerifiedCode(
  category: ImageCategory,
  spec: ImageSpec,
  theme: ImageTheme,
  postId: string,
  opts: CodeRenderOpts
): Promise<CodeRenderResult> {
  const emit = opts.onStage ?? (() => {});
  let offset = opts.attemptOffset ?? 0;
  let announced = !!opts.announced;
  let drawn = category;
  let current = spec;

  if (category.strategy === "browser") {
    if (hasBrowserTemplate(category) && hasBrowserContent(spec, category) && browserRendererAvailable()) {
      const res = await renderVerifiedBrowser(category, spec, theme, postId, { ...opts, attemptOffset: offset, announced });
      if (res.ok) return res;
      if (res.cancelled) return { ok: false, reason: "failed", attempts: res.attempts, issues: ["Cancelled"] };
      console.warn(`[ImagePipeline] ${postId} browser render (${category.id}) gave up - satori stand-in: ${res.issues.join("; ")}`);
      if (res.attempts > 0) {
        // The browser already announced a render, so the stand-in's is a retry.
        const why = res.verifyFailed ? res.issues[0] ?? "layout check failed" : "the browser renderer was unavailable";
        emit({ status: "retry", renderer: "code", reason: `${why} - using the backup layout`, attempt: offset + res.attempts + 1 });
        offset += res.attempts;
        announced = true;
      }
    }
    ({ spec: current, category: drawn } = toSatoriSpec(spec, category));
  }

  const res = await renderVerifiedSatori(drawn, current, theme, postId, { ...opts, attemptOffset: offset, announced });
  // Attempts count both engines, so the events and the caller's total agree.
  const browserAttempts = offset - (opts.attemptOffset ?? 0);
  return { ...res, attempts: res.attempts + browserAttempts };
}

/**
 * What a browser style looks like when the browser cannot draw it: its satori
 * stand-in, verified the same way. Production reaches this through
 * renderVerifiedCode; /render-preview calls it to show both side by side.
 */
export async function renderVerifiedStandIn(
  category: ImageCategory,
  spec: ImageSpec,
  theme: ImageTheme,
  postId: string,
  opts: CodeRenderOpts
): Promise<CodeRenderResult> {
  const target = category.strategy === "browser" ? toSatoriSpec(spec, category) : { spec, category };
  return renderVerifiedSatori(target.category, target.spec, theme, postId, opts);
}

/**
 * One carousel slide in ONE engine, verified and tightened, with no hand-over
 * to the other: a deck drawn half in each would not look like a set. The
 * caller draws the whole deck in the browser and, if any slide fails there,
 * the whole deck again in satori (lib/generation/carousel.ts).
 */
export async function renderVerifiedSlide(
  engine: "browser" | "satori",
  category: ImageCategory,
  spec: ImageSpec,
  theme: ImageTheme,
  postId: string,
  opts: SlideRenderOpts
): Promise<CodeRenderResult> {
  if (engine === "satori") return renderVerifiedSatori(category, toSatoriSlide(spec), theme, postId, opts);
  const res = await renderVerifiedBrowser(category, spec, theme, postId, opts);
  if (res.ok) return res;
  return { ok: false, reason: "failed", attempts: res.attempts, issues: res.cancelled ? ["Cancelled"] : res.issues };
}

/**
 * The browser half of the two above: render in the image-renderer
 * service, verify its text boxes, tighten and retry. Never throws; reports
 * whether it gave up because verification kept failing (worth telling the
 * user) or because the service could not render (silent hand-over).
 */
async function renderVerifiedBrowser(
  category: ImageCategory,
  spec: ImageSpec,
  theme: ImageTheme,
  postId: string,
  opts: CodeRenderOpts & { slide?: DeckSlide }
): Promise<
  | Extract<CodeRenderResult, { ok: true }>
  | { ok: false; cancelled: boolean; verifyFailed: boolean; attempts: number; issues: string[] }
> {
  const emit = opts.onStage ?? (() => {});
  const offset = opts.attemptOffset ?? 0;
  let current = spec;
  let attempts = 0;
  let issues: string[] = [];
  let verifyFailed = false;
  /** Announced at the start of the next round, once it is sure to run. */
  let retryReason = "";
  const giveUp = (why: string) => ({ ok: false as const, cancelled: false, verifyFailed, attempts, issues: issues.length > 0 ? issues : [why] });
  // Cropped once: tightening changes words, never the layout.
  let photo: string | undefined;
  if (category.userPhoto && opts.photo) {
    try {
      photo = await photoDataUri(opts.photo, photoBoxFor(spec.variant));
    } catch (err) {
      return giveUp(`the photo could not be prepared: ${(err as Error).message}`);
    }
  }

  for (let round = 1; round <= CODE_MAX_ATTEMPTS; round++) {
    if (opts.signal?.aborted) return { ok: false, cancelled: true, verifyFailed, attempts, issues: ["Cancelled"] };
    // What the browser may use: everything but the satori stand-in and the save.
    const left = opts.deadline - Date.now() - CODE_RENDER_EXPECTED_MS - SAVE_RESERVE_MS;
    if (left < BROWSER_RENDER_EXPECTED_MS) return giveUp("not enough time left for the browser");

    if (round === 1 && !opts.announced) {
      emit({ status: "rendering", category: category.label, headline: current.headline || current.bodyText || "", renderer: "code", attempt: offset + 1 });
    } else if (retryReason) {
      emit({ status: "retry", renderer: "code", reason: retryReason, attempt: offset + attempts + 1 });
    }

    attempts++;
    let rendered: Awaited<ReturnType<typeof renderHtmlInBrowser>>;
    try {
      const page = opts.slide
        ? buildSlideHtml(category, current, theme, opts.slide)
        : buildBrowserHtml(category, { spec: current, theme, author: opts.author, photo });
      rendered = await renderHtmlInBrowser(page, category.canvas, {
        timeoutMs: Math.min(BROWSER_RENDER_TIMEOUT_MS, left),
        signal: opts.signal,
      });
    } catch (err) {
      if (opts.signal?.aborted) return { ok: false, cancelled: true, verifyFailed, attempts, issues: ["Cancelled"] };
      return giveUp(`the browser renderer failed: ${(err as Error).message}`);
    }

    emit({ status: "verifying", renderer: "code", attempt: offset + attempts });
    let verdict: ReturnType<typeof verifyBrowserRender>;
    try {
      verdict = verifyBrowserRender(rendered.texts, current, category.canvas);
    } catch (err) {
      // Same rule as satori: a checker bug is not the image's fault.
      console.error(`[ImagePipeline] ${postId} browser verify threw - delivering unverified:`, (err as Error).message);
      return { ok: true, buffer: rendered.buffer, spec: current, category, engine: "browser", attempts, verify: "skipped" };
    }
    if (verdict.status === "pass") {
      console.log(`[ImagePipeline] ${postId} browser render (${category.id}) passed in ${rendered.ms}ms, round ${round}`);
      return { ok: true, buffer: rendered.buffer, spec: current, category, engine: "browser", attempts, verify: "pass" };
    }

    issues = verdict.issues;
    verifyFailed = true;
    console.warn(`[ImagePipeline] ${postId} browser render (${category.id}) round ${round} failed: ${issues.join("; ")}`);
    const tighter = tightenSpec(current, category, verdict.failing, round);
    // A slide needs no labels: without them it is a statement.
    if (!tighter || (!opts.slide && !hasBrowserContent(tighter, category))) break;
    current = tighter;
    retryReason = issues[0] ?? "layout check failed";
  }
  return giveUp("layout check failed");
}

/** The satori half of renderVerifiedCode (the whole of it before the browser renderer). */
async function renderVerifiedSatori(
  category: ImageCategory,
  spec: ImageSpec,
  theme: ImageTheme,
  postId: string,
  opts: CodeRenderOpts & { slide?: DeckSlide }
): Promise<CodeRenderResult> {
  const emit = opts.onStage ?? (() => {});
  const offset = opts.attemptOffset ?? 0;
  let current = spec;
  let attempts = 0;
  let issues: string[] = [];
  let photo: string | undefined;
  if (category.userPhoto && opts.photo) {
    try {
      photo = await photoDataUri(opts.photo, SATORI_PHOTO_BOX);
    } catch (err) {
      console.error(`[ImagePipeline] ${postId} photo could not be prepared:`, (err as Error).message);
      return { ok: false, reason: "failed", attempts, issues: ["the photo could not be prepared"] };
    }
  }

  for (let round = 1; round <= CODE_MAX_ATTEMPTS; round++) {
    if (opts.signal?.aborted) return { ok: false, reason: "failed", attempts, issues: ["Cancelled"] };
    // The first render always runs: it takes well under a second and the web
    // budget keeps 5s of headroom under maxDuration. Retries need room for a
    // render AND the save that follows it.
    if (round > 1 && opts.deadline - Date.now() < CODE_RENDER_EXPECTED_MS + SAVE_RESERVE_MS) {
      return { ok: false, reason: "time", attempts, issues };
    }

    if (round === 1 && !opts.announced) {
      emit({ status: "rendering", category: category.label, headline: current.headline || current.bodyText || "", renderer: "code", attempt: offset + 1 });
    }

    attempts++;
    let rendered: Awaited<ReturnType<typeof renderCodeImageBuffer>>;
    try {
      rendered = await renderCodeImageBuffer(category, current, postId, {
        theme,
        author: opts.author,
        slide: opts.slide,
        collect: true,
        photo,
      });
    } catch (err) {
      // Deterministic: the same spec would throw again, so no retry.
      console.error(`[ImagePipeline] ${postId} code render (${category.id}) threw:`, (err as Error).message);
      return { ok: false, reason: "failed", attempts, issues: ["the renderer failed"] };
    }

    emit({ status: "verifying", renderer: "code", attempt: offset + attempts });
    let verdict: ReturnType<typeof verifyCodeRender>;
    try {
      verdict = verifyCodeRender(rendered.nodes ?? [], current, theme);
    } catch (err) {
      // A checker bug is not the image's fault: deliver and log, the same
      // rule as an OCR that could not run.
      console.error(`[ImagePipeline] ${postId} code verify threw - delivering unverified:`, (err as Error).message);
      return { ok: true, buffer: rendered.buffer, spec: current, category, engine: "satori", attempts, verify: "skipped" };
    }
    if (verdict.status === "pass") {
      return { ok: true, buffer: rendered.buffer, spec: current, category, engine: "satori", attempts, verify: "pass" };
    }

    issues = verdict.issues;
    console.warn(`[ImagePipeline] ${postId} code render (${category.id}) round ${round} failed: ${issues.join("; ")}`);
    const tighter = tightenSpec(current, category, verdict.failing, round);
    if (!tighter) break; // nothing left to shorten or drop
    current = tighter;
    if (round < CODE_MAX_ATTEMPTS) {
      emit({ status: "retry", renderer: "code", reason: issues[0] ?? "layout check failed", attempt: offset + attempts + 1 });
    }
  }

  return { ok: false, reason: "failed", attempts, issues };
}

// ─── Tightening ──────────────────────────────────────────────────────────────

/** ~70% of the string, cut back to a whole word; null if that changes nothing. */
function shorten(s: string): string | null {
  const next = clampHeadline(s, Math.max(6, Math.floor(s.length * 0.7)));
  return next && next.length < s.length ? next : null;
}

const INDEXED = /^(\w+)\[(\d+)\](?:\.(\w+))?$/;

/**
 * Deterministically shrink a code spec where the verifier said it failed.
 *
 * Round 1 shortens a failing list item; round 2+ drops it (a shortened label
 * that still does not fit will not fit shorter by luck). Optional single lines
 * (subheadline, a note, the chart's note) are dropped at once - the layout
 * reads fine without them. The headline is only ever shortened: every layout
 * needs one. When the verifier failed the frame as a whole (no field named),
 * the least important content goes first: subheadline, then the last node,
 * then the last card.
 *
 * Returns null when nothing changed, so the caller stops instead of rendering
 * the same spec again. Always re-normalised, so requiredText matches the
 * tightened spec.
 */
export function tightenSpec(
  spec: ImageSpec,
  category: ImageCategory,
  failing: { field: string; text: string }[],
  round: number
): ImageSpec | null {
  const s: ImageSpec = {
    ...spec,
    nodes: [...spec.nodes],
    icons: [...spec.icons],
    notes: [...spec.notes],
    cards: [...spec.cards],
    chart: spec.chart ? { ...spec.chart, points: spec.chart.points.map((p) => ({ ...p })) } : undefined,
    messages: spec.messages ? spec.messages.map((m) => ({ ...m })) : undefined,
    markers: spec.markers ? [...spec.markers] : undefined,
    tip: spec.tip ? [...spec.tip] : undefined,
    passage: spec.passage ? spec.passage.map((p) => ({ ...p })) : undefined,
  };
  const dropTips = new Set<number>();
  const dropMessages = new Set<number>();
  const dropPassage = new Set<number>();
  const dropNodes = new Set<number>();
  const dropCards = new Set<number>();
  const dropPoints = new Set<number>();

  for (const { field } of failing) {
    if (field === "headline") {
      s.headline = shorten(s.headline) ?? s.headline;
      continue;
    }
    if (field === "subheadline") {
      s.subheadline = "";
      continue;
    }
    if (field === "bodyText") {
      // A spoken line cut short is a misquote: the stand-in shows it whole.
      s.bodyText = (round === 1 && category.id !== "audiogram" && !s.verbatim && shorten(s.bodyText)) || "";
      continue;
    }
    if (field === "chart.note") {
      if (s.chart) s.chart = { ...s.chart, note: undefined };
      continue;
    }
    if (field === "chatWith") {
      // The window then reads "Chat": a role is a nicety, the messages are the content.
      s.chatWith = "";
      continue;
    }
    if (field === "core") {
      // One long word has no shorter form: cut, it would be printed mid-word.
      // Nor has a total or a masthead: "₹13 lakh" cut is another amount.
      const whole = category.id === "receipt-mockup" || category.id === "editorial-cover";
      s.core = (round === 1 && !whole && s.core?.includes(" ") && shorten(s.core)) || "";
      continue;
    }
    // "chart.points[i].label" -> "points[i].label", the same shape as the lists.
    const m = INDEXED.exec(field.startsWith("chart.") ? field.slice("chart.".length) : field);
    if (!m) continue; // requiredText[i]: unmapped, handled by the frame-level fallback below
    const [, list, idxRaw, sub] = m;
    const i = Number(idxRaw);
    if (list === "nodes") {
      const shorter = round === 1 ? shorten(s.nodes[i] ?? "") : null;
      if (shorter) s.nodes[i] = shorter;
      else dropNodes.add(i);
    } else if (list === "notes") {
      // Blank in place: notes run parallel to nodes, index for index.
      if (i < s.notes.length) s.notes[i] = "";
    } else if (list === "cards") {
      const shorter = round === 1 ? shorten(s.cards[i] ?? "") : null;
      if (shorter) s.cards[i] = shorter;
      else dropCards.add(i);
    } else if (list === "messages" && s.messages) {
      const m = s.messages[i];
      const shorter = m && round === 1 ? shorten(m.text) : null;
      if (m && shorter) s.messages[i] = { ...m, text: shorter };
      else dropMessages.add(i);
    } else if (list === "tip" && s.tip) {
      const shorter = round === 1 ? shorten(s.tip[i] ?? "") : null;
      if (shorter) s.tip[i] = shorter;
      else dropTips.add(i);
    } else if (list === "markers") {
      // All or none (normalizeSpecForLayout): the layout numbers the steps
      // instead. But when an explanation failed too, the milestone was too tall
      // and that one is going: the dates get another round.
      if (!failing.some((x) => x.field.startsWith("notes["))) s.markers = [];
    } else if (list === "passage" && s.passage) {
      // A note goes on its own; a sentence goes whole, never cut.
      if (sub === "note") s.passage[i] = { ...s.passage[i], note: "" };
      else dropPassage.add(i);
    } else if (list === "axes") {
      s.axes = undefined;
    } else if (list === "sideLabels") {
      // Both or neither (clampSideLabels): the layout falls back to BEFORE / AFTER.
      s.sideLabels = undefined;
    } else if (list === "points" && s.chart) {
      const p = s.chart.points[i];
      const shorter = p && sub === "label" && round === 1 ? shorten(p.label) : null;
      if (p && shorter) p.label = shorter;
      else dropPoints.add(i);
    }
  }

  // Remove from the end so earlier indices stay valid, keeping icons and
  // notes aligned with their node.
  if (s.passage) s.passage = s.passage.filter((_, i) => !dropPassage.has(i));
  for (const i of Array.from(dropNodes).sort((a, b) => b - a)) {
    if (i >= s.nodes.length) continue;
    s.nodes.splice(i, 1);
    if (i < s.icons.length) s.icons.splice(i, 1);
    if (i < s.notes.length) s.notes.splice(i, 1);
    if (s.markers && i < s.markers.length) s.markers.splice(i, 1);
  }
  // An iceberg needs a tip: the last visible label stays, however it fits.
  if (s.tip && dropTips.size < s.tip.length) s.tip = s.tip.filter((_, i) => !dropTips.has(i));
  for (const i of Array.from(dropCards).sort((a, b) => b - a)) {
    if (i < s.cards.length) s.cards.splice(i, 1);
  }
  if (s.messages && dropMessages.size > 0) {
    const kept = s.messages.filter((_, i) => !dropMessages.has(i));
    // Fewer than two lines is not a conversation: an empty window under the headline.
    s.messages = kept.length >= 2 ? kept : [];
  }
  if (s.chart && dropPoints.size > 0) {
    const points = s.chart.points.filter((_, i) => !dropPoints.has(i));
    // A chart needs two points to compare; with fewer the layout shows the headline alone.
    s.chart = points.length >= 2 ? { ...s.chart, points } : undefined;
  }

  let next = normalizeSpecForLayout(s, category);
  if (sameContent(next, spec)) {
    // Nothing named, or nothing nameable could change: shed the least
    // important content instead.
    const t: ImageSpec = { ...next, nodes: [...next.nodes], icons: [...next.icons], notes: [...next.notes], cards: [...next.cards], markers: next.markers ? [...next.markers] : undefined };
    if (t.subheadline) t.subheadline = "";
    else if ((t.messages?.length ?? 0) > 2) t.messages = t.messages!.slice(0, -1);
    else if ((t.passage?.length ?? 0) > 2) t.passage = t.passage!.slice(0, -1);
    else if (t.nodes.length > 2) {
      t.nodes.pop();
      if (t.icons.length > t.nodes.length) t.icons.length = t.nodes.length;
      if (t.notes.length > t.nodes.length) t.notes.length = t.nodes.length;
      if (t.markers && t.markers.length > t.nodes.length) t.markers.length = t.nodes.length;
    } else if (t.cards.length > 0) t.cards.pop();
    else if (t.notes.some(Boolean)) t.notes = [];
    else return null;
    next = normalizeSpecForLayout(t, category);
    if (sameContent(next, spec)) return null;
  }
  return next;
}

function sameContent(a: ImageSpec, b: ImageSpec): boolean {
  return (
    a.headline === b.headline &&
    a.subheadline === b.subheadline &&
    a.bodyText === b.bodyText &&
    (a.chatWith ?? "") === (b.chatWith ?? "") &&
    (a.core ?? "") === (b.core ?? "") &&
    JSON.stringify([a.nodes, a.notes, a.cards, a.sideLabels ?? null, a.chart ?? null, a.messages ?? [], a.markers ?? [], a.tip ?? [], a.axes ?? [], a.passage ?? []]) ===
      JSON.stringify([b.nodes, b.notes, b.cards, b.sideLabels ?? null, b.chart ?? null, b.messages ?? [], b.markers ?? [], b.tip ?? [], b.axes ?? [], b.passage ?? []])
  );
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function cancelledResult(attempts: number, spec?: ImageSpec): ProducedImage {
  return { ok: false, reason: "cancelled", message: "Cancelled", attempts, spec };
}

function codeFailure(res: { reason: "failed" | "time"; attempts: number; issues: string[] }): ProducedImage {
  if (res.issues[0] === "Cancelled") return cancelledResult(res.attempts);
  return {
    ok: false,
    reason: res.reason,
    message: res.reason === "time" ? OUT_OF_TIME_MESSAGE : FAILED_CHECKS_MESSAGE,
    attempts: res.attempts,
  };
}

async function storeResult(
  kind: ImageRendererKind,
  postId: string,
  buf: ImageBufferResult,
  spec: ImageSpec,
  category: ImageCategory,
  theme: ImageTheme,
  verify: "pass" | "skipped",
  attempts: number,
  /** Gemini image draws behind this image (0 on the code route); see storeImageBuffer. */
  modelDraws = 0
): Promise<ProducedImage> {
  try {
    const url = await storeImageBuffer(kind, postId, buf, undefined, modelDraws);
    console.log(`[ImagePipeline] ${postId} ${kind} image stored (${category.id}, ${verify}, ${attempts} attempt(s)): ${url}`);
    return { ok: true, url, kind, spec, category, theme, verify, attempts };
  } catch (err) {
    console.error(`[ImagePipeline] ${postId} upload failed:`, (err as Error).message);
    return { ok: false, reason: "failed", message: "Couldn't save the image. Please try again in a moment.", attempts, spec };
  }
}

function pngOf(buffer: Buffer): ImageBufferResult {
  return { buffer, ext: "png", contentType: "image/png" };
}
