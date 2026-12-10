// ─── lib/pricing.ts ───────────────────────────────────────────────────────────
// Single source of truth for Gemini API cost ESTIMATION, in USD, converted to INR.
//
// The app does not store token usage or billed amounts anywhere, so every figure
// here is an ESTIMATE: (activity counts) x (published Gemini unit pricing). Real
// billing lives in the Google Cloud / Gemini billing console. Pricing verified
// against https://ai.google.dev/gemini-api/docs/pricing (June 2026). Token rule of
// thumb: ~4 characters per token.
//
// Models in use:
//   - Images: Nano Banana 2 = gemini-3.1-flash-image (see lib/imagen.ts).
//   - Text:   gemini-2.5-flash (posts, strategy) + Google Search grounding.
//   - Image specs: gemini-2.5-flash-lite in JSON-schema mode with a thinking
//     budget (lib/image-spec.ts) - the brief behind every image and carousel.

/** USD -> INR. Override via env (e.g. for live FX) without code changes. */
export const USD_TO_INR = Number(process.env.USD_TO_INR ?? 85);

// ── Gemini 2.5 Flash (all text) — USD per 1M tokens ──
export const FLASH_INPUT_USD_PER_M = 0.3;
export const FLASH_OUTPUT_USD_PER_M = 2.5;

// ── Gemini 2.5 Flash-Lite (image specs) — USD per 1M tokens ──
// Thinking tokens are billed as OUTPUT, and with a large thinking budget they are
// most of the bill - see EST.imageSpec below.
export const FLASH_LITE_INPUT_USD_PER_M = 0.1;
export const FLASH_LITE_OUTPUT_USD_PER_M = 0.4;

// ── Google Search grounding tool (gemini-2.5-flash tier) — USD per grounded prompt ──
export const GROUNDING_USD_PER_CALL = 35 / 1000; // $35 / 1,000 prompts = 0.035

// ── Images: Nano Banana 2 = gemini-3.1-flash-image — USD per generated image ──
//
// This block used to price Nano Banana PRO (gemini-3-pro-image) at $120 per 1M
// image-output tokens x 1120 tokens = $0.134 an image, while lib/imagen.ts has
// only ever called gemini-3.1-flash-image. Admin analytics therefore overstated
// every image by roughly a third, and understated nothing - so the dashboard was
// reporting a spend the account was never charged.
//
// Priced per image rather than per output token because the Flash tier's rate
// genuinely differs by resolution: unlike Pro, 1K, 2K and 4K are three
// different prices, and IMAGE_SIZE picks one for every image this app draws.
export const IMAGE_USD_1K = 0.067;
export const IMAGE_USD_2K = 0.101;
export const IMAGE_USD_4K = 0.15;

/**
 * The resolutions the Gemini image tier accepts, and the one this deployment is
 * set to. IMAGE_SIZE picks it; anything unrecognised means 2K, so an empty
 * environment behaves exactly as it always has.
 *
 * This lives here rather than beside resolveImageProvider() in lib/imagen.ts
 * because the analytics path needs it too, and this module is a leaf - pulling
 * imagen.ts in would drag @google/genai, @vercel/blob and sharp behind a cost
 * calculation. lib/imagen.ts imports it from here, so the parse exists once:
 * it used to be written out twice, and the carousel and single-image paths
 * could have drifted apart without anything failing.
 *
 * 4K is not a drop-in for 2K. It costs IMAGE_USD_4K against 2K's
 * IMAGE_USD_2K, and it is slower - which matters most on the carousel path,
 * where slides generate in parallel under a 60s maxDuration.
 */
export type ImageSize = "1K" | "2K" | "4K";

export function resolveImageSize(): ImageSize {
  // Upper-cased so IMAGE_SIZE=4k works too; the old inline parse compared
  // against "1K" exactly and silently fell through to 2K on any other casing.
  const raw = (process.env.IMAGE_SIZE ?? "").trim().toUpperCase();
  if (raw === "1K" || raw === "4K") return raw;
  return "2K";
}

/**
 * Nano Banana Pro, for reference only - nothing calls it today. If lib/imagen.ts
 * is ever pointed back at gemini-3-pro-image, swap these into imageCostUsd().
 */
export const PRO_IMAGE_USD_1K_2K = 0.134;
export const PRO_IMAGE_USD_4K = 0.24;

export const toInr = (usd: number): number => usd * USD_TO_INR;

export function flashTextCostUsd(inputTokens: number, outputTokens: number): number {
  return (inputTokens / 1e6) * FLASH_INPUT_USD_PER_M + (outputTokens / 1e6) * FLASH_OUTPUT_USD_PER_M;
}

/** Flash-Lite call cost; `thinkingTokens` are charged at the output rate. */
export function flashLiteTextCostUsd(inputTokens: number, outputTokens: number, thinkingTokens = 0): number {
  return (
    (inputTokens / 1e6) * FLASH_LITE_INPUT_USD_PER_M +
    ((outputTokens + thinkingTokens) / 1e6) * FLASH_LITE_OUTPUT_USD_PER_M
  );
}

// ── Images: Recraft, when IMAGE_PROVIDER points at it ──
//
// Flat per image - Recraft bills per generation, not per resolution, so unlike
// the Gemini tier there is nothing to vary by size. Figures are Recraft's
// published API pricing and are duplicated in lib/recraft.ts next to the model
// ids they belong to; change both together.
// ── Images: the other two Gemini image models ──
//
// Nano Banana 2.1 (gemini-nano-banana-2.1) and Nano Banana 2 Lite
// (gemini-3.1-flash-lite-image), both reachable on the same API key as the
// current model. 2.1 is the NEWER of the two 2.x names despite the number -
// gemini-3.1-flash-image is "Nano Banana 2". Lite is documented at 1K only.
//
// Taken from Google's published per-image equivalents. Not yet confirmed
// against a real invoice, unlike the figures above.
export const NB21_USD_1K = 0.0336;
export const NB21_USD_2K = 0.0504;
export const NB21_USD_4K = 0.113;
export const NB21_LITE_USD_1K = 0.0336;

export const RECRAFT_V3_USD = 0.04;
export const RECRAFT_V41_FLASH_USD = 0.007;

// Z-Image Turbo on fal.ai: $0.005 per megapixel, drawn at 1024x1024 (1.05 MP).
// Duplicated in lib/fal.ts next to the request that sets the size; change both.
export const Z_IMAGE_TURBO_USD = 0.0052;

/**
 * Cost (USD) of generating one image at the given resolution.
 *
 * Resolution only moves the price on the Gemini tier. Pass the provider when
 * the caller knows it - otherwise this reports the Gemini rate, which is what
 * every image generated before the provider switch existed actually cost.
 */
export function imageCostUsd(
  resolution: "1K" | "2K" | "4K" = "2K",
  provider:
    | "gemini"
    | "gemini-2.1"
    | "gemini-lite"
    | "recraft-v3"
    | "recraft-v4.1-flash"
    | "z-image-turbo" = "gemini"
): number {
  if (provider === "z-image-turbo") return Z_IMAGE_TURBO_USD;
  if (provider === "recraft-v3") return RECRAFT_V3_USD;
  if (provider === "recraft-v4.1-flash") return RECRAFT_V41_FLASH_USD;
  if (provider === "gemini-lite") return NB21_LITE_USD_1K; // 1K only
  if (provider === "gemini-2.1") {
    if (resolution === "1K") return NB21_USD_1K;
    if (resolution === "4K") return NB21_USD_4K;
    return NB21_USD_2K;
  }
  if (resolution === "1K") return IMAGE_USD_1K;
  if (resolution === "4K") return IMAGE_USD_4K;
  return IMAGE_USD_2K;
}

/** One grounded research call: flash text + N grounding queries. */
export function groundedCallCostUsd(inputTokens: number, outputTokens: number, groundingQueries = 1): number {
  return flashTextCostUsd(inputTokens, outputTokens) + groundingQueries * GROUNDING_USD_PER_CALL;
}

// ── Workload token estimates (tuned to lib/prompts.ts) ──
const EST = {
  research: { input: 3000, output: 500 }, // buildResearchPrompt (grounded)
  postsWrite: { input: 3500, perPostOutput: 460 }, // buildPostsPrompt
  strategy: { input: 3000, output: 1200 }, // buildStrategyPrompt
  // buildImageSpecPrompt on Flash-Lite (lib/image-spec.ts) - the ONE brief behind
  // every image, model- or code-rendered. Thinking dominates: measured ~3.7k
  // thinking tokens a call against a 24,576 budget, billed as output.
  imageSpec: { input: 1300, thinking: 3700, output: 200 },
} as const;

/** One image spec (brief) call on Flash-Lite, USD. ~$0.0017. */
export function imageSpecCostUsd(): number {
  return flashLiteTextCostUsd(EST.imageSpec.input, EST.imageSpec.output, EST.imageSpec.thinking);
}

/** Full /api/generate/posts batch: grounded research + writing N posts (USD). */
export function postsBatchCostUsd(postCount = 5): number {
  const research = groundedCallCostUsd(EST.research.input, EST.research.output, 1);
  const write = flashTextCostUsd(EST.postsWrite.input, EST.postsWrite.perPostOutput * postCount);
  return research + write;
}

export function strategyCostUsd(): number {
  return flashTextCostUsd(EST.strategy.input, EST.strategy.output);
}

// ── Per-unit INR rates the analytics dashboard multiplies by activity counts ──

/**
 * Per model-drawn image at the configured IMAGE_SIZE, incl. its Flash-Lite spec.
 *
 * A single blended rate on purpose: analytics recovers images from Blob
 * filenames and cannot tell a single image from a carousel slide. That used to
 * cost carousels slightly HIGH, because slides rendered at 1K while this line
 * was pinned to 2K. Both paths now take the same resolveImageSize(), so the
 * blend is exact again - and 4K is priced as 4K instead of silently as 2K,
 * which would have understated every image by toInr(0.15 - 0.101).
 *
 * Frozen at module load, unlike resolveImageProvider()'s deliberate per-call
 * read. That is fine here: Vercel injects env at deploy, so IMAGE_SIZE cannot
 * change inside a running process, and this figure only feeds the dashboard.
 */
export const IMAGE_COST_INR = toInr(imageCostUsd(resolveImageSize()) + imageSpecCostUsd());
// 1K ~INR 5.84 · 2K ~INR 8.73 · 4K ~INR 12.89

/**
 * Per post created. A posts batch (~5 posts) costs one grounded research call plus
 * one writing call; the grounding fee dominates and is fixed per batch, so we
 * amortise the typical 5-post batch across its posts.
 */
export const CONTENT_COST_PER_POST_INR = toInr(postsBatchCostUsd(5) / 5); // ~INR 0.75

/**
 * Per CODE-RENDERED image (lib/render-card.tsx) - no image-model call at all,
 * so the only cost is the Flash-Lite spec that writes the on-image text.
 *
 * This is what the nine code styles, the AI-route fallback, and every carousel
 * slide cost - roughly 1/60th of IMAGE_COST_INR at 2K. A carousel shares ONE
 * plan call across its slides, so per slide this slightly overstates; analytics
 * cannot tell a slide from a single image, so the blend stays. Analytics tells
 * paid from free by the "card-" blob prefix; see classifyImageUrl in
 * lib/usage-analytics.ts.
 */
export const RENDERED_IMAGE_COST_INR = toInr(imageSpecCostUsd()); // ~INR 0.14

/** Per strategy (ContentPlan) generation. */
export const STRATEGY_COST_INR = toInr(strategyCostUsd()); // ~INR 0.33

/** Assumed batch size used when amortising per-post content cost (for transparency). */
export const ASSUMED_POSTS_PER_BATCH = 5;

/** Format a number as Indian Rupees, e.g. 11.39 -> "₹11.39". */
export function formatInr(amount: number, maximumFractionDigits = 2): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits,
  }).format(Number.isFinite(amount) ? amount : 0);
}
