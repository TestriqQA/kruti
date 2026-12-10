import { GoogleGenAI } from "@google/genai";
import { put } from "@vercel/blob";
import { getImageCategory, type ImageCategory } from "@/lib/image-categories";
import { renderDesignedImage, type DesignBrief, type RenderOptions } from "@/lib/render-card";
import type { ImageSpec, ColorUsage } from "@/lib/image-spec";
import { resolveVisualStyle, resolvePageLayout } from "@/lib/image-styles";
import { assignTheme, assignThemeFrom, type ImageTheme } from "@/lib/image-themes";
import {
  generateRecraftImageBuffer,
  getLastRecraftError,
  RECRAFT_MODELS,
  type RecraftModelKey,
  type RecraftStyle,
} from "@/lib/recraft";
import { generateZImageBuffer, getLastFalError } from "@/lib/fal";
import { resolveImageSize, type ImageSize } from "@/lib/pricing";

let _ai: GoogleGenAI | null = null;
function getAI(): GoogleGenAI {
  if (!_ai) {
    _ai = new GoogleGenAI({ apiKey: process.env.GOOGLE_AI_API_KEY! });
  }
  return _ai;
}

/**
 * Nano Banana 2 (Gemini 3.1 Flash Image) - Google's high-efficiency image model,
 * a fraction of Nano Banana Pro's per-image cost. Single stable model id (no
 * preview/GA split); if it is unavailable, generation returns no image rather
 * than silently degrading to a different model.
 */
/**
 * The Gemini image models this app can call, by the short name IMAGE_PROVIDER
 * uses. All three are on the same API key and the same generateContent method.
 *
 * Read the display names before judging the version numbers: the models API
 * reports gemini-3.1-flash-image as "Nano Banana 2" and gemini-nano-banana-2.1
 * as "Nano Banana 2.1", and both carry version 3.0. So 2.1 is the NEWER of the
 * two - the 2.x is the Nano Banana line, not the Gemini line. Google's docs
 * call 3.1-flash-image "the previous-generation high-efficiency workhorse
 * model" and recommend 2.1 for new projects.
 */
const GEMINI_IMAGE_MODELS = {
  // Nano Banana 2 - what this app has always used. Still the default.
  gemini: "gemini-3.1-flash-image",
  // Nano Banana 2.1 - newer, and documented at roughly half the price.
  "gemini-2.1": "gemini-nano-banana-2.1",
  // Nano Banana 2 Lite - documented as the fastest and cheapest, 1K only.
  "gemini-lite": "gemini-3.1-flash-lite-image",
} as const;

export type GeminiImageKey = keyof typeof GEMINI_IMAGE_MODELS;

const DEFAULT_GEMINI_IMAGE_MODEL = GEMINI_IMAGE_MODELS.gemini;

// Track last generation error (user-facing message). The raw technical error is
// always logged separately via console.error for debugging.
export let lastImageGenError: string | null = null;

/** What a deadline- or user-cancelled image call reports. */
const IMAGE_TIMEOUT_ERROR = "Image generation ran out of time. Please try again in a moment.";

/** Map a raw image-model error into a short, clear, user-facing message. */
function friendlyImageError(rawMessage: string): string {
  const m = (rawMessage || "").toLowerCase();
  if (
    m.includes("spending cap") ||
    m.includes("resource_exhausted") ||
    m.includes("quota") ||
    m.includes("exceeded") ||
    m.includes("429")
  ) {
    return "AI image generation is temporarily unavailable - the monthly image quota has been reached. Please try again later.";
  }
  if (m.includes("safety") || m.includes("blocked") || m.includes("prohibited")) {
    return "The image couldn't be generated for this content. Try editing the post text and generating again.";
  }
  if (
    m.includes("api key") ||
    m.includes("api_key") ||
    m.includes("permission") ||
    m.includes("unauthenticated") ||
    m.includes("401") ||
    m.includes("403")
  ) {
    return "The AI image service is temporarily unavailable. Please try again later or contact support.";
  }
  return "Image generation failed. Please try again in a moment.";
}

/**
 * Build a photoreal / editorial SCENE prompt for the realistic-scene and meme
 * categories (a believable real photograph, not a designed infographic). Personal
 * categories render a tasteful REPRESENTATIVE person, never a fabricated portrait.
 */
export function buildRealisticImagePrompt(
  brief: { style?: string; visual: string; headline?: string; caption?: string; palette: string; theme?: string },
  category: ImageCategory
): string {
  const clean = (s?: string) => (s || "").replace(/\s+/g, " ").trim();
  const caption = clean(brief.caption);
  const headline = clean(brief.headline);
  const theme = clean(brief.theme);
  const captionLine =
    category.genApproach === "meme" && caption
      ? `Add ONE short meme caption in clean, bold, perfectly-spelled type, large enough to read on a phone: "${caption}".\n`
      : headline
      ? `If a short label genuinely helps, set it small, clean, and perfectly spelled: "${headline}".\n`
      : "";
  const personalLine = category.personal
    ? `Show a tasteful REPRESENTATIVE person (over-the-shoulder, hands-only, a side or back angle, or no face) or just the real objects and workspace - NEVER a fabricated portrait of a specific real individual.\n`
    : "";
  const themeLine = theme ? `ART DIRECTION: ${theme}.\n` : "";

  return `Create ONE premium, believable, photoREAL square (1:1) image for a LinkedIn feed in this format: ${category.label} - ${category.briefGuidance}. It should look like a real, professionally shot photograph or editorial scene - NOT a designed infographic and NOT an obvious AI render.

${themeLine}WHAT TO SHOW: ${brief.visual}
${personalLine}${captionLine}REALISM: correct proportions, genuine materials and surface texture, natural believable light and real depth, true-to-life colour, so every object looks authentically real. NO neon glow, NO plastic AI sheen, NO garbled text, NO warped hands or extra limbs.
REAL BRANDS: only ever show a brand, product, or logo the post actually names, in its genuine form and true official colours; never invent or recolour one.
COLOUR AND LIGHT: ${brief.palette}

Keep any on-image words minimal, real, and correctly spelled, and add no text beyond the caption or label named above. Square 1:1, FULL-BLEED: the photo fills the whole frame to every edge with NO drawn border, frame, or panel; keep the key subject and any text a comfortable margin in from the edges so nothing important is clipped. Crisp, high-resolution, genuinely premium, and unique to THIS post.`;
}

/**
 * Build the image-model prompt for a post's chosen image category.
 *
 * Photographic categories only (meme and the realistic scenes). The designed
 * formats used to dispatch to a branded-infographic builder from here; they are
 * laid out in code now, so that builder and this branch are both gone.
 */
export function buildCategoryImagePrompt(
  category: ImageCategory,
  // Every field is optional because they are optional on ImageBrief - only the
  // photographic path populates them, and the fallback brief can leave gaps. The
  // defaults below keep the prompt coherent either way.
  brief: {
    headline: string;
    style?: string;
    visual?: string;
    palette?: string;
    theme?: string;
    caption?: string;
  }
): string {
  const visual = brief.visual || "A clean, believable editorial scene representing the post's core idea.";
  const palette = brief.palette || "natural daylight, real materials, soft true-to-life colour.";
  const style = brief.style || "editorial photoreal, natural light";

  // Only the photographic categories reach this now. The designed formats are
  // laid out in code by lib/render-card.tsx, so there is no second branch left
  // to pick - see usesCodeRender() in lib/image-categories.ts.
  return buildRealisticImagePrompt(
    {
      style,
      visual,
      headline: brief.headline,
      caption: brief.caption,
      palette,
      theme: brief.theme,
    },
    category
  );
}

// ─── Code-rendered images (the designed formats) ─────────────────────────────

/**
 * Lay a designed format out in code and store it, returning the Blob URL.
 *
 * Replaces a 10-20s diffusion call that cost $0.101 and could not be trusted to
 * spell a label, with a ~200ms deterministic render that costs nothing. See the
 * header of lib/render-card.tsx for why, and usesCodeRender() in
 * lib/image-categories.ts for which formats come here.
 *
 * Returns null on failure and sets `lastImageGenError`, matching
 * generatePostImage() so callers need no new error path.
 */
/**
 * The prompt for the TEXT-FREE picture that sits behind a designed graphic.
 *
 * Every instruction here exists because the text layer is composited on top in
 * code: any word the model draws would collide with real type, and a busy frame
 * makes that type unreadable. This is the one job diffusion is genuinely good
 * at - atmosphere - so it is asked for atmosphere and nothing else.
 */
export function buildBackgroundPrompt(scene: string): string {
  return `Create ONE premium, believable, photoREAL square (1:1) editorial photograph for a LinkedIn graphic.

WHAT TO SHOW: ${scene}

This picture is a BACKGROUND. Headlines and labels will be laid over it afterwards, so:
- It must contain ZERO text of any kind - no words, letters, numbers, captions, labels, watermarks, signage, logos, charts, graphs, diagrams, or screens showing readable interface. Not one character.
- Keep the composition calm and uncluttered, with generous areas of even tone, soft focus or open space where type can sit. One clear subject, not a busy collage.
- No heavy vignettes, no borders, no frames, no text placeholders or lorem-ipsum shapes.

QUALITY: a real photograph taken by a professional - correct proportions, genuine materials and surface texture, natural directional light, true-to-life colour, real depth of field. NO neon glow, NO plastic AI sheen, NO circuit-board or digital-grid cliche, NO warped hands or extra limbs, NO fabricated portrait of a specific real person (a representative person shot over-the-shoulder, hands-only or from behind is fine).

Square 1:1, full-bleed edge to edge, high resolution.`;
}

export async function renderAndStoreDesignedImage(
  category: ImageCategory,
  brief: DesignBrief,
  postId: string,
  opts?: {
    author?: { name?: string | null; headline?: string | null };
    slide?: { index: number; total: number };
    /**
     * The palette. Callers pass one so a regenerate steps to the next colour
     * and a carousel shares one; without it the post id alone decides, and
     * every regeneration of a post would come back in the same colours.
     */
    theme?: ImageTheme;
  }
): Promise<string | null> {
  lastImageGenError = null;
  try {
    const { buffer } = await renderCodeImageBuffer(category, brief, postId, {
      theme: opts?.theme,
      author: opts?.author,
      slide: opts?.slide,
    });
    const url = await storeImageBuffer("code", postId, { buffer, ext: "png", contentType: "image/png" }, opts?.slide);
    console.log(`[RenderCard] ${category.id} rendered:`, url);
    return url;
  } catch (err) {
    const raw = (err as Error).message;
    console.error(`[RenderCard] ${category.id} failed:`, raw);
    lastImageGenError =
      "Couldn't build the image for this post. Please try again in a moment.";
    return null;
  }
}

export type CarouselRenderEvent = {
  index: number;
  status: "start" | "done" | "error";
  url?: string;
  message?: string;
  /** Kept for the event shape; code-rendered slides have no model prompt. */
  prompt?: string;
};

/**
 * Render a cohesive carousel from a plan: one code-rendered slide per entry,
 * every one on a single shared palette, each carrying a position indicator so
 * the set visibly belongs together. $0 and ~200ms a slide - no image model.
 *
 * Slides use the infographic layout whatever the post's style: a deck is a
 * sequence of points (hook, points with labels, takeaway), and the layouts
 * built around one piece of text - quote, stat, screenshot - have nothing to
 * show on a slide made of a headline and labels. The palette still follows the
 * post's style, so the deck and the post's single image belong together.
 *
 * Sequential: each render is fast, and it keeps slide uploads in order.
 */
export async function renderCarouselFromPlan(
  plan: { themeId?: string; slides: DesignBrief[] },
  postId: string,
  category: ImageCategory,
  onSlideEvent?: (e: CarouselRenderEvent) => void
): Promise<string[]> {
  const total = plan.slides.length;

  // Resolved once, never per slide: a per-slide palette breaks the set.
  // Offset 0 here, and the single-image path starts at 1, so a post's deck
  // and its standalone image never open on the same palette.
  const theme = assignThemeFrom(category.paletteFamilies, postId, 0);
  const slideCategory = getImageCategory("infographic");

  plan.slides.forEach((_, i) => onSlideEvent?.({ index: i, status: "start" }));

  const urls: string[] = [];
  for (let i = 0; i < total; i++) {
    const url = await renderAndStoreDesignedImage(slideCategory, plan.slides[i], postId, {
      slide: { index: i, total },
      theme,
    });
    if (url) {
      urls.push(url);
      onSlideEvent?.({ index: i, status: "done", url });
    } else {
      onSlideEvent?.({
        index: i,
        status: "error",
        message: lastImageGenError || "Slide could not be built",
      });
    }
  }

  return urls;
}

// ─── Image Generation ────────────────────────────────────────────────────────

export async function generatePostImage(
  imagePrompt: string,
  postId: string,
  industry?: string,
  allowText = false,
  imageSize: ImageSize = "2K"
): Promise<string | null> {
  lastImageGenError = null;

  let prompt: string;
  if (allowText) {
    // The caller passed a complete, built prompt (from buildRealisticImagePrompt)
    // that intentionally renders a short headline. Send it as-is - do NOT append the
    // no-text wrapper or it would forbid the headline we want.
    prompt = imagePrompt || "Professional abstract business concept";
  } else {
    // Legacy path: ONLY use the imagePrompt (scene/metaphor description) - never pass
    // post title or body text, as image models will attempt to render any text they see.
    const sceneDescription = imagePrompt || "Professional abstract business concept";
    prompt = `${sceneDescription}

Style: Professional, polished, visually compelling. Cinematic composition, natural lighting, professional color grading.
Industry context: ${industry || "business"}.
The image must contain ZERO text - no words, letters, numbers, labels, captions, watermarks, or typography of any kind.
Square format (1:1), filling the entire frame edge to edge with no blank border, frame, or margin on any side. High quality, suitable for LinkedIn.`;
  }

  console.log(`[Imagen] Prompt: ${prompt.slice(0, 80)}...`);


  const result = await generateImageBuffer(prompt, imageSize);
  if (!result) return null;

  const filename = `post-${postId}-${Date.now()}.${result.ext}`;
  const blob = await put(`generated/${filename}`, result.buffer, {
    access: "public",
    contentType: result.contentType,
  });
  console.log(`[Imagen] Generated:`, blob.url);
  return blob.url;
}

/**
 * Call the image model and return the raw bytes, without storing anything.
 *
 * Split out from generatePostImage so the hybrid renderer can take the picture
 * as a buffer, composite the text layer onto it, and upload once - rather than
 * uploading a background nobody will ever see and then fetching it back.
 */
/**
 * Which provider draws the pictures.
 *
 * Set IMAGE_PROVIDER to "recraft-v3", "recraft-v4.1-flash" or "z-image-turbo"
 * (or one of the Gemini keys) to switch; absent or anything unrecognised means
 * Gemini, so an empty environment behaves exactly as it did before this existed.
 *
 * Read per call rather than cached at module load, so flipping the variable
 * takes effect on the next request instead of the next deploy.
 */
export type ImageProvider = GeminiImageKey | RecraftModelKey | "z-image-turbo";

export function resolveImageProvider(): ImageProvider {
  const raw = (process.env.IMAGE_PROVIDER ?? "").trim();
  if (raw === "z-image-turbo") return raw;
  if (raw in RECRAFT_MODELS) return raw as RecraftModelKey;
  if (raw in GEMINI_IMAGE_MODELS) return raw as GeminiImageKey;
  return "gemini";
}

function isRecraft(p: ImageProvider): p is RecraftModelKey {
  return p in RECRAFT_MODELS;
}

/**
 * Call the image model and return the raw bytes, without storing anything.
 *
 * The single seam every image in this app passes through - single images,
 * carousel slide backgrounds and art-directed graphics alike - which is why
 * the provider is chosen here and nowhere else.
 *
 * A Recraft or Z-Image failure falls back to Gemini rather than returning
 * nothing: a picture from the wrong provider beats no picture.
 *
 * `provider` overrides IMAGE_PROVIDER for one call, and `fallback: false`
 * turns the Gemini fallback off. Both exist for the bake-off, where a
 * challenger's failure must be recorded as ITS failure - a silent Gemini image
 * in the challenger's column would be scored as the challenger's work.
 */
export async function generateImageBuffer(
  prompt: string,
  imageSize: ImageSize = "2K",
  opts?: {
    style?: RecraftStyle;
    provider?: ImageProvider;
    fallback?: boolean;
    /**
     * This call's own failure reason. lastImageGenError is one module-level
     * variable, so when calls run in parallel it holds whichever failed last -
     * the bake-off showed Recraft's column carrying Z-Image's error that way.
     */
    onError?: (message: string) => void;
    /**
     * Cancels the Gemini call (pipeline deadline or user cancel). Recraft and
     * Z-Image ignore it; only the Gemini path is used by the spec pipeline.
     */
    signal?: AbortSignal;
  }
): Promise<{ buffer: Buffer; ext: string; contentType: string } | null> {
  const provider = opts?.provider ?? resolveImageProvider();
  const fallback = opts?.fallback ?? true;

  if (provider === "z-image-turbo" || isRecraft(provider)) {
    lastImageGenError = null;
    const out =
      provider === "z-image-turbo"
        ? await generateZImageBuffer(prompt, { onError: fallback ? undefined : opts?.onError })
        : await generateRecraftImageBuffer(prompt, provider, {
            style: opts?.style,
            onError: fallback ? undefined : opts?.onError,
          });
    if (out) return out;
    lastImageGenError = provider === "z-image-turbo" ? getLastFalError() : getLastRecraftError();
    if (!fallback) return null;
    console.warn(`[Imagen] ${provider} failed, falling back to Gemini`);
    return generateGeminiImageBuffer(prompt, imageSize, DEFAULT_GEMINI_IMAGE_MODEL, opts?.onError, opts?.signal);
  }

  return generateGeminiImageBuffer(
    prompt,
    imageSize,
    GEMINI_IMAGE_MODELS[provider],
    opts?.onError,
    opts?.signal
  );
}

/** The Gemini path, unchanged - still the default, and the fallback. */
async function generateGeminiImageBuffer(
  prompt: string,
  imageSize: ImageSize = "2K",
  preferred: string = DEFAULT_GEMINI_IMAGE_MODEL,
  onError?: (message: string) => void,
  signal?: AbortSignal
): Promise<{ buffer: Buffer; ext: string; contentType: string } | null> {
  // This call's own reason, kept locally: lastImageGenError is shared.
  let ownError: string | null = null;
  // The chosen model first, then the long-standing default behind it. A model
  // that is new to this app should not be able to take image generation down.
  const chain =
    preferred === DEFAULT_GEMINI_IMAGE_MODEL
      ? [DEFAULT_GEMINI_IMAGE_MODEL]
      : [preferred, DEFAULT_GEMINI_IMAGE_MODEL];

  for (const model of chain) {
    // A cancelled pipeline must not start the next model in the chain: the
    // deadline that fired is the route's, and a second 30s call would blow it.
    if (signal?.aborted) {
      ownError = IMAGE_TIMEOUT_ERROR;
      break;
    }
    try {
      console.log(`[Imagen] Trying ${model}...`);
      const response = await getAI().models.generateContent({
        model,
        contents: prompt,
        config: {
          responseModalities: ["IMAGE", "TEXT"],
          imageConfig: { aspectRatio: "1:1", imageSize },
          // Aborting drops the HTTP request; Google may still bill a render
          // that had already started, but the route is freed on time.
          ...(signal ? { abortSignal: signal } : {}),
        },
      });

      const parts = response.candidates?.[0]?.content?.parts ?? [];
      for (const part of parts) {
        if (part.inlineData?.mimeType?.startsWith("image/") && part.inlineData.data) {
          const jpeg = part.inlineData.mimeType === "image/jpeg";
          return {
            buffer: Buffer.from(part.inlineData.data, "base64"),
            ext: jpeg ? "jpg" : "png",
            contentType: jpeg ? "image/jpeg" : "image/png",
          };
        }
      }
      console.warn(`[Imagen] ${model} returned no image data, trying next model`);
    } catch (err) {
      const raw = (err as Error).message;
      // An abort is not a provider fault - say so plainly rather than letting
      // friendlyImageError call it a generic failure.
      lastImageGenError = ownError = signal?.aborted ? IMAGE_TIMEOUT_ERROR : friendlyImageError(raw);
      // Keep the full technical reason in the server logs for debugging.
      console.error(`[Imagen] ${model} failed:`, raw);
      if (signal?.aborted) break;
    }
  }

  if (!ownError) {
    ownError = "Image generation didn't return an image. Please try again in a moment.";
  }
  if (!lastImageGenError) lastImageGenError = ownError;
  onError?.(ownError);
  return null;
}

// ─── Art-directed generation (the whole image, from the model) ───────────────

/**
 * Assemble the final image prompt for a fully art-directed graphic.
 *
 * The structure matters as much as the words. Current image models letter short
 * strings reliably when they are quoted verbatim and the total is kept small,
 * and they drift when a prompt describes text in the abstract ("a prominent
 * headline stating the core point"). So the exact strings go in, with an
 * explicit instruction that nothing else may appear - which is also what keeps
 * stray lorem-ipsum and invented sub-captions out of the frame.
 */
/**
 * How many labels the frame can actually hold.
 *
 * Every extra string is one more thing competing for room, and the edges are
 * where they lose: a crowded frame is what pushes a label half outside it.
 * Capping the count is the fix that costs nothing visually - fewer strings
 * means each one can sit well inside the composition. Shrinking the artwork
 * to make room would just trade one problem for a smaller picture.
 */
function labelsFor(textLoad: "low" | "medium" | "high", nodes: string[] | undefined): string[] {
  const all = (nodes ?? []).filter(Boolean);
  if (textLoad === "low") return [];
  return all.slice(0, textLoad === "medium" ? 3 : 5);
}

/**
 * The rules about writing on surfaces in the scene, shared by the art-directed
 * prompt and the spec-driven one so a fix to either lands in both. Each line is
 * a scar from a real shipped image - read the comments before trimming one.
 */
const SURFACE_TEXT_RULES: string[] = [
  // Invented text is where this falls down. Asked for a monitor, a
  // whiteboard or a code editor, the model fills it with words of its
  // own - and those come out as nonsense: real images shipped with
  // "FID Coractionts" on a dashboard and a whiteboard reading "Lrade to
  // use architecturity".
  //
  // Forbidding all surface text was the first attempt and it costs too
  // much: an office scene with a blank whiteboard looks staged, and
  // office scenes are exactly what many of these posts need. The model
  // garbles words it INVENTS, not words it is given - short labels it
  // has been handed come out clean. So surfaces may carry text, drawn
  // only from the list above.
  `Screens, whiteboards, monitors, documents and code editors may appear, but any writing on them must come ONLY from the list above, set large - never a sentence, heading, metric name, axis value, percentage, line of code or paragraph of your own invention, at any size. Where you would otherwise write something, draw bold blocks, bars, boxes, arrows and shapes instead. Fine print is the giveaway: if a viewer has to zoom to tell whether it is real writing, it should not be there at all.`,
  // The last fix let surfaces carry the listed labels, which worked for
  // the labels - and the model then filled the REST of a whiteboard with
  // pseudo-handwriting that garbles on inspection. Office scenes have to
  // stay, so the surfaces stay too; they are just composed so their
  // content reads as texture rather than as words.
  `Compose any large writing surface - a whiteboard, a wall of notes, a full monitor - so its content reads as texture, not as words: turn it to a steep angle, crop it at the frame edge, push it behind the focal subject, or throw it softly out of focus. Never fill one edge to edge with handwriting or body copy. Small real things in sharp focus are fine; large legible blocks of invented writing are what ruin these images.`,
  // Code editors are the worst offender for this audience, and they
  // need their own rule: told only "no invented text", the model still
  // writes code, and it comes out as "import React from 'nextt'" and
  // "<mekease>". Giving it the idiom designers actually use - coloured
  // bars - replaces the behaviour instead of just forbidding it.
  `A code editor, terminal or IDE in the scene is drawn as syntax-coloured BARS, never as characters: short rounded rectangles in editor colours - purple, blue, green, amber - laid out in indented lines of varying length, with a gutter of plain dots or dashes where line numbers would be, and a sidebar of small blank icons. No letterforms anywhere in it - no keywords, no tags, no brackets, no quotes, no file names beyond the ones listed above. This is how a designer depicts code in a graphic: it reads as code instantly without a single readable character, and it cannot misspell anything.`,
  `If a word is hard to letter cleanly, set it larger rather than adding more words.`,
];

export function buildArtImagePrompt(opts: {
  scene: string;
  /** The one big figure, when the post turns on a number. */
  statLine?: string;
  headline: string;
  subhead?: string;
  /** Short benefit pills. */
  chips?: string[];
  /** How the page is built - see PAGE_LAYOUTS. */
  layoutDirection: string;
  labels: string[];
  subject?: string;
  /** Real products, tools or platforms the post itself names. */
  brands?: string[];
  styleDirection: string;
  styleName: string;
  textLoad: "low" | "medium" | "high";
  palette: { phrase: string; mode: "light" | "dark" };
  formatLabel: string;
  /**
   * What the picture must BE, from the chosen style. Until this existed
   * formatLabel was passed by both call sites and never interpolated, so the
   * image model was never told the post's format at all - the only style
   * instruction reaching it was the visual register.
   */
  formatDirection: string;
  /** Set when this image is one slide of a carousel, so the deck coheres. */
  slide?: { index: number; total: number };
}): string {
  const { palette: p } = opts;
  const labels = opts.labels.filter(Boolean);
  const brands = (opts.brands ?? []).filter(Boolean);
  const chips = (opts.chips ?? []).filter(Boolean);
  const stat = (opts.statLine ?? "").trim();
  const sub = (opts.subhead ?? "").trim();
  const pieces =
    (stat ? 1 : 0) + (opts.headline ? 1 : 0) + (sub ? 1 : 0) + chips.length + labels.length;

  const textBlock =
    opts.textLoad === "low" && labels.length === 0 && !opts.headline
      ? `TEXT: this image carries NO text at all. Not one letter, number, caption, watermark or sign.`
      : [
          // Guillemets, and no shouty instruction words anywhere near the
          // strings. An earlier version opened with "letter EXACTLY these
          // words" and the model dutifully lettered "EXACTLY:" onto the
          // artwork - instruction vocabulary set in caps reads as design copy.
          // Plain quotes, no shouty instruction words, and nothing in this block
          // that would look like design copy. Two earlier versions leaked
          // straight onto the artwork: one opened with "letter EXACTLY these
          // words" and the model lettered "EXACTLY:" into the headline, and a
          // guillemet-delimited version lettered the guillemets themselves.
          // Any literal string in a prompt can end up as rendered type.
          `Words to letter onto the image, and no others anywhere in the frame:`,
          stat ? `  the single largest thing on the page reads "${stat}"` : null,
          opts.headline ? `  the headline reads "${opts.headline}"` : null,
          sub ? `  the supporting line beneath it reads "${sub}"` : null,
          ...chips.map((c) => `  one small pill reads "${c}"`),
          ...labels.map((l) => `  one element in the artwork is labelled "${l}"`),
          `That is ${pieces} piece${pieces === 1 ? "" : "s"} of text in the entire image, and there must be no others. Count them as you compose. No string may appear twice - if the figure above already says it, the headline must not say it again.`,
          `Letter the words inside the quote marks and not the quote marks themselves, and do not letter any wording from these instructions. Each string appears once and only once - never repeat a label, never echo the headline a second time, and never invent an extra caption to fill a gap.`,
          ...SURFACE_TEXT_RULES,
        ]
          .filter(Boolean)
          .join("\n");

  return `Create ONE premium, square (1:1) ${opts.formatLabel} for a LinkedIn feed. A person scrolling past should understand the idea from the picture alone, before reading anything.

FORMAT - this image is a ${opts.formatLabel}, and that is what it must read as before anything else: ${opts.formatDirection}

FRAMING - the square IS the whole picture, not a window onto a larger one. Compose the entire scene to fit inside it: every object, figure, panel, device and label is whole and completely visible, and the composition is pulled in from the edges so the frame slices nothing. Only the background field itself runs to the edges. If something will not fit whole, draw it smaller or leave it out - never let the edge cut it.

LAYOUT - this is a designed page, not a picture with words dropped onto it. Build it on this structure: ${opts.layoutDirection} Hold a generous, even margin on all four sides, align everything to that structure, and leave one clear area to breathe rather than filling every corner.

VISUAL STYLE - ${opts.styleName}: ${opts.styleDirection}

THE SCENE: ${opts.scene}
FOCAL SUBJECT: ${opts.subject || "the single most important object in the scene"}

${textBlock}

OBJECTS: build the scene from real, tangible, dimensional things - actual devices, actual tools, actual surfaces, with weight, material and contact shadows - not a sprinkle of flat generic symbols. Where an idea needs an emblem, prefer a believable physical object over a pictogram: a real stopwatch rather than a clock glyph, a real stack of servers rather than a database icon. Objects should look like they could be photographed or held.
${
    brands.length > 0
      ? `REAL PRODUCTS: this post names ${brands.join(
          ", "
        )}. Show them as their genuine, instantly recognisable real-world marks and products, in their true official colours and correct proportions - not invented substitutes, not recoloured to match the palette, not distorted. If a mark cannot be drawn cleanly and accurately, show the product itself or leave it out entirely rather than shipping a mangled logo. Add no brand beyond these.`
      : `REAL PRODUCTS: this post names none, so show no brand marks, logos or wordmarks of any company at all.`
  }

TYPOGRAPHY: set the headline large, bold and perfectly legible on a phone screen - it should occupy a confident share of the frame and sit INSIDE the composition as a designed element, never as a plain bar pasted over the artwork. Set it as flat graphic type laid over the artwork - never written onto an object inside the scene, never on a phone screen, a monitor, a page or a sign, where it ends up tilted and unreadable. Clean modern sans-serif. Correct spacing, correct kerning, no broken or duplicated letterforms.

COLOUR: ${p.phrase}. ${
    p.mode === "dark" ? "Dark, rich and high contrast." : "Light, clean and airy."
  } Keep to that family - one accent, used sparingly, is what makes a graphic look designed rather than generated. Describe colour only through the artwork; never letter a colour name, hex code or swatch row onto the image.

TYPE PLACEMENT: set every string whole, reading end to end with no letter leaving the frame. Put type where the artwork is quiet and well inside the composition, never along an edge and never across a busy object. A string that will not fit at the size you want is set smaller or broken onto another line - it is never pushed past an edge, never trailed off, and never continued outside the picture.
${
    opts.slide
      ? `
SLIDE ${opts.slide.index + 1} OF ${opts.slide.total}: this is one slide of a ${opts.slide.total}-slide carousel that will be read in order. Every slide shares one palette, one type treatment and one compositional language - this one must look like it came from the same deck as the others, not a separate picture. Place a small, quiet "${opts.slide.index + 1}/${opts.slide.total}" marker in a corner. Do not repeat the other slides' artwork; illustrate THIS slide's own point.
`
      : ""
}
QUALITY BAR: this must look like it came from a senior designer at a top studio - deliberate composition, real depth, believable materials and light, generous margins, nothing crowded against the edges. Full-bleed square, artwork running to every edge, with NO drawn border, frame or outer keyline.

SCREENS, CHARTS AND DIALS: draw them as clean abstract shapes - lines, bars, curves, segments, blocks - carrying NO numbers, axis values, percentages or interface wording of any kind. A model asked for a dashboard fills it with invented half-legible figures, and tiny garbled numbers inside a screen undo an otherwise good graphic. Only the headline and the labels listed above may be readable; a chart shows its shape, never its data.

NEVER: garbled or misspelled lettering, duplicated words, random glyphs, invented statistics, neon glow, circuit-board cliche, plastic AI sheen, warped hands or extra limbs, a fabricated portrait of a real identifiable person, stock-photo cheesiness, or any brand logo the post did not name.`;
}

/** The brief fields the art-directed prompt is built from. */
export interface ArtBriefInput {
  scene?: string;
  headline?: string;
  nodes?: string[];
  subject?: string;
  brands?: string[];
  visualStyle?: string;
  themeId?: string;
  layout?: string;
  statLine?: string;
  subhead?: string;
  chips?: string[];
}

/**
 * The exact prompt generateAndStoreArtImage() sends, without calling a model.
 *
 * Exported so the dev tools (/api/dev/art-prompt, the bake-off) build the
 * prompt through the same code as production. They used to re-assemble it by
 * hand and had drifted - a different palette function, no label cap - so a
 * provider comparison would have judged a prompt users never get.
 */
export function buildArtPromptFor(
  brief: ArtBriefInput,
  postId: string,
  category: ImageCategory,
  opts?: { themeSeed?: string; themeOffset?: number }
): { prompt: string; styleId: string; themeId: string } {
  // The register is pinned by the post's chosen style. The brief model used
  // to pick it per generation from a seeded slice, so a photographic style
  // could come back as a flat cartoon and nothing reconciled the two.
  const style = resolveVisualStyle(category.visualStyle, postId);
  // Palette: normally assigned from this post alone. A caller generating a SET
  // in one go passes one shared seed plus each image's index instead, which
  // walks consecutive palettes and so gives every image in that set a
  // different one. Hashing each post id separately only SPREADS them - over a
  // ten-image batch two would still land on the same palette often enough to
  // be the thing a user notices.
  const theme = assignThemeFrom(
    category.paletteFamilies,
    opts?.themeSeed ?? postId,
    opts?.themeOffset ?? 0
  );
  const layout = resolvePageLayout(brief.layout, postId);

  const prompt = buildArtImagePrompt({
    scene: brief.scene || `A clear, concrete scene representing: ${brief.headline ?? category.label}`,
    headline: brief.headline ?? "",
    // The art brief reuses `nodes` for the short labels that sit on elements in
    // the scene. A low-text style gets none, whatever the brief returned.
    labels: labelsFor(style.textLoad, brief.nodes),
    statLine: brief.statLine,
    subhead: brief.subhead,
    chips: brief.chips,
    layoutDirection: layout.direction,
    subject: brief.subject,
    brands: brief.brands,
    styleDirection: style.direction,
    styleName: style.name,
    textLoad: style.textLoad,
    palette: { phrase: theme.palettePhrase, mode: theme.mode },
    formatLabel: category.label,
    formatDirection: category.imageDirection,
  });

  return { prompt, styleId: style.id, themeId: theme.id };
}

/**
 * Generate the full image from the model and store it.
 *
 * Returns null on failure, with `lastImageGenError` set, so the caller can fall
 * back to the code renderer rather than leaving the user with nothing.
 */
export async function generateAndStoreArtImage(
  brief: ArtBriefInput,
  postId: string,
  category: ImageCategory,
  opts?: {
    themeSeed?: string;
    themeOffset?: number;
    /**
     * Called with the exact prompt the moment it is assembled, before the
     * model call. A pipeline can then show the prompt while the image is
     * still rendering instead of only once it lands.
     */
    onPrompt?: (prompt: string) => void;
  }
): Promise<string | null> {
  lastImageGenError = null;

  const { prompt, styleId, themeId } = buildArtPromptFor(brief, postId, category, opts);

  opts?.onPrompt?.(prompt);

  console.log(`[ArtImage] ${category.id} / ${styleId} / ${themeId}`);
  // A designed graphic with type on it, so Recraft is told to illustrate
  // rather than photograph. Ignored by the Gemini path.
  //
  // Resolution comes from IMAGE_SIZE - resolveImageSize() in lib/pricing.ts
  // says why the parse lives there. Recraft tops out at 1024 on a square, so a
  // Recraft-against-Gemini comparison wants 1K or it judges resolution rather
  // than the model. Rates per image: 1K $0.067 · 2K $0.101 · 4K $0.15.
  const size = resolveImageSize();
  const result = await generateImageBuffer(prompt, size, { style: "digital_illustration" });
  if (!result) return null;

  const filename = `post-${postId}-${Date.now()}.${result.ext}`;
  const blob = await put(`generated/${filename}`, result.buffer, {
    access: "public",
    contentType: result.contentType,
  });
  console.log(`[ArtImage] stored:`, blob.url);
  return blob.url;
}


// ─── Spec-driven images (lib/image-spec.ts ImageSpec -> buffer -> verify -> store) ───
//
// The pipeline is render -> verify -> store, and the order is the point: a
// failed attempt is never uploaded, so the Blob store and the paid/free cost
// split in lib/usage-analytics.ts only ever see images a user actually got.
// That is why rendering and storing are separate calls here.

/** Raw image bytes as both renderers hand them back. */
export interface ImageBufferResult {
  buffer: Buffer;
  ext: string;
  contentType: string;
}

/**
 * Upload a verified image and return its Blob URL.
 *
 * Filename shape is load-bearing twice over. lib/usage-analytics.ts recovers an
 * image's generation DATE from the 13-digit epoch embedded here (there is no
 * event table), and it tells paid from free images by the prefix: "post-" is a
 * model image and costs money, "card-" is a code render and costs nothing.
 * Carousel slides carry -c<index>, the shape the model-drawn slides used, so
 * the analytics parse is unchanged.
 *
 * `modelDraws` (> 0) adds -m<N> right before the epoch: the number of paid
 * Gemini image draws this delivered image cost, failed and aborted ones
 * included. A redraw or a code fallback after a rejected AI image is otherwise
 * invisible - the prefix alone says "one paid image" or "free". Placed before
 * the epoch so the prefix still classifies and the 13-digit date still parses:
 *   generated/post-<id>-m<N>-<epoch>.<ext>          model image, N draws
 *   generated/card-<id>[-c<i>]-m<N>-<epoch>.png     code fallback after N draws
 */
export async function storeImageBuffer(
  kind: "model" | "code",
  postId: string,
  buf: ImageBufferResult,
  slide?: { index: number },
  modelDraws?: number
): Promise<string> {
  const slideTag = slide ? `-c${slide.index}` : "";
  const drawTag = modelDraws && modelDraws > 0 ? `-m${Math.floor(modelDraws)}` : "";
  const filename =
    kind === "model"
      ? `post-${postId}${slideTag}${drawTag}-${Date.now()}.${buf.ext}`
      : // A code render is always PNG, whatever the caller passed.
        `card-${postId}${slideTag}${drawTag}-${Date.now()}.png`;
  const blob = await put(`generated/${filename}`, buf.buffer, {
    access: "public",
    contentType: kind === "model" ? buf.contentType : "image/png",
  });
  return blob.url;
}

/**
 * The per-text-node record render-card's collector reports, once it has one.
 *
 * Derived from RenderOptions rather than declared here, so this file follows
 * whatever shape lib/render-card.tsx settles on (the verify stage owns it) and
 * cannot drift from it. Until render-card has an `onNode` option this is
 * `unknown`, and `collect` simply returns an empty list.
 */
type RenderOnNode = RenderOptions extends { onNode?: infer F } ? NonNullable<F> : never;
export type CodeRenderNode = RenderOnNode extends (node: infer N, ...rest: never[]) => unknown ? N : unknown;

/**
 * Lay a designed format out in code and return the PNG, without storing it.
 *
 * Deterministic for a given spec + theme, which is why a failed verify is fixed
 * by tightening the spec, never by rendering the same spec again.
 *
 * `collect: true` asks render-card for the laid-out text nodes the code-path
 * verifier checks (bounds, overlap, font size, contrast). The collector is
 * passed as `onNode`; render-card may also return `{ buffer, nodes }`, and both
 * shapes are accepted so this seam does not care which one it chose.
 */
export async function renderCodeImageBuffer(
  category: ImageCategory,
  spec: DesignBrief,
  postId: string,
  opts: {
    /** Omit only for legacy callers: the post id then picks via assignTheme(). */
    theme?: ImageTheme;
    author?: { name?: string | null; headline?: string | null };
    slide?: { index: number; total: number };
    collect?: boolean;
  }
): Promise<{ buffer: Buffer; nodes?: CodeRenderNode[] }> {
  const collected: CodeRenderNode[] = [];
  const renderOpts = {
    category,
    // Code only: no picture behind the type. A background would need the
    // image model, and the code path is the $0 one.
    brief: { ...spec, backgroundScene: undefined },
    seed: postId,
    theme: opts.theme,
    author: opts.author,
    slide: opts.slide,
    ...(opts.collect ? { onNode: (node: CodeRenderNode) => collected.push(node) } : {}),
  } as RenderOptions;

  const out = (await renderDesignedImage(renderOpts)) as unknown;
  if (Buffer.isBuffer(out)) {
    return { buffer: out, nodes: opts.collect ? collected : undefined };
  }
  const shaped = out as { buffer: Buffer; nodes?: CodeRenderNode[] };
  return {
    buffer: shaped.buffer,
    nodes: opts.collect ? (shaped.nodes ?? collected) : undefined,
  };
}

/** How the spec's colorUsage.accentOn reads to an image model. */
const ACCENT_TARGET_DIRECTION: Record<ColorUsage["accentOn"], string> = {
  headline: "the headline type is set in the accent colour; everything else stays in the text and surface colours",
  nodes: "the accent marks the labelled elements of the artwork - their markers, outlines or fills - and nothing else",
  cards: "the accent fills the small pills behind the short benefit phrases, with their words in the on-accent colour",
  chart: "the accent is carried by the one key graphic element - the figure, the rising bar, the focal object - and nothing else",
  none: "the accent appears only as one or two small details; the page reads in its background, surface and text colours",
};

/**
 * Build the image-model prompt from an ImageSpec, so the picture follows the
 * JSON rather than the model's own idea of the post.
 *
 * Evolved from buildArtImagePrompt, with three differences that are the whole
 * reason for the spec:
 *   - the words are the spec's exact strings, counted, with nothing else
 *     allowed - which is also the verifier's checklist (spec.requiredText);
 *   - the palette is given as exact hex per role, with the spec's colour usage,
 *     instead of a phrase the model reinterprets (every image used to drift
 *     green);
 *   - a regeneration carries the previous attempt's failed checks, so the retry
 *     fixes the problem instead of rolling the dice again with the same prompt.
 */
export function buildModelImagePrompt(
  spec: ImageSpec,
  category: ImageCategory,
  theme: ImageTheme,
  opts?: { fixNotes?: string[] }
): string {
  const clean = (s?: string) => (s ?? "").replace(/\s+/g, " ").trim();
  const style = resolveVisualStyle(category.visualStyle, spec.categoryId);
  const layout = resolvePageLayout(spec.layout, spec.headline);

  // Each string once, in reading order, with the role it plays. Duplicates are
  // dropped case-insensitively, as the verifier compares - a figure the
  // headline repeats would otherwise be asked for twice.
  const seen = new Set<string>();
  const pieces: { role: string; text: string }[] = [];
  const add = (role: string, raw?: string) => {
    const text = clean(raw);
    const key = text.toLowerCase();
    if (!text || seen.has(key)) return;
    seen.add(key);
    pieces.push({ role, text });
  };
  add("the single largest thing on the page reads", spec.statLine);
  add("the headline reads", spec.headline);
  add("the supporting line beneath it reads", spec.subheadline || spec.subhead);
  for (const c of spec.chips ?? []) add("one small pill reads", c);
  // The spec already capped labels to the style's text load; labelsFor() is
  // only the safety net for a spec that came without `labels`.
  for (const l of spec.labels ?? labelsFor(style.textLoad, spec.nodes)) {
    add("one element in the artwork is labelled", l);
  }

  const textBlock =
    pieces.length === 0
      ? `TEXT: this image carries NO text at all. Not one letter, number, caption, watermark or sign.`
      : [
          // Same lessons as buildArtImagePrompt: plain quotes, no shouty
          // instruction words near the strings - instruction vocabulary set in
          // caps has been lettered onto the artwork as design copy before.
          `Words to letter onto the image, exactly as written - same spelling, same capitalisation, same punctuation - and no others anywhere in the frame:`,
          ...pieces.map((p) => `  ${p.role} "${p.text}"`),
          `That is ${pieces.length} piece${pieces.length === 1 ? "" : "s"} of text in the entire image, and there must be no others. Count them as you compose. Each appears once and only once - never repeat a string, never shorten or paraphrase one, never invent an extra caption to fill a gap.`,
          `Letter the words inside the quote marks and not the quote marks themselves, and do not letter any wording from these instructions.`,
          ...SURFACE_TEXT_RULES,
        ].join("\n");

  const bgHex = spec.colorUsage.background === "bgAlt" ? theme.bgAlt : theme.bg;
  const align =
    spec.alignment === "center"
      ? "Centre-align the type block: every line of text centred on one shared vertical axis."
      : "Left-align the type block: every line of text starts on one shared left edge.";

  const brands = (spec.brands ?? []).map(clean).filter(Boolean);
  const personalLine = category.personal
    ? `\nPEOPLE: show a tasteful REPRESENTATIVE person (over-the-shoulder, hands-only, a side or back angle, or no face) or just the real objects and workspace - never a fabricated portrait of a specific real individual.`
    : "";

  const fixNotes = (opts?.fixNotes ?? []).map(clean).filter(Boolean);
  const fixBlock =
    fixNotes.length > 0
      ? `\n\nPREVIOUS ATTEMPT FAILED CHECKS — fix:\n${fixNotes.map((n) => `- ${n}`).join("\n")}\nEverything else in this brief still applies; change only what these checks require.`
      : "";

  return `Create ONE premium, square (1:1) ${category.label} for a LinkedIn feed. Follow this brief exactly: every choice below has already been made, so do not substitute your own words, colours or layout. A person scrolling past should understand the idea from the picture alone, before reading anything.

FORMAT - this image is a ${category.label}, and that is what it must read as before anything else: ${category.imageDirection}

LAYOUT - this is a designed page, not a picture with words dropped onto it. Build it on this structure: ${layout.direction} ${align} Hold a generous, even margin on all four sides, align everything to that structure, and leave one clear area to breathe rather than filling every corner.

FRAMING - the square IS the whole picture, not a window onto a larger one. Every object, figure, panel, device and label is whole and completely visible, pulled in from the edges so the frame slices nothing. Only the background field runs to the edges.

VISUAL STYLE - ${style.name}: ${style.direction}

THE SCENE: ${clean(spec.scene) || `A clear, concrete scene representing: ${clean(spec.headline) || category.label}`}
FOCAL SUBJECT: ${clean(spec.subject) || "the single most important object in the scene"}${personalLine}

${textBlock}

${
    brands.length > 0
      ? `REAL PRODUCTS: this post names ${brands.join(
          ", "
        )}. Show them as their genuine, instantly recognisable real-world marks and products, in their true official colours and correct proportions - not invented substitutes, not recoloured to match the palette. If a mark cannot be drawn cleanly and accurately, show the product itself or leave it out. Add no brand beyond these.`
      : `REAL PRODUCTS: this post names none, so show no brand marks, logos or wordmarks of any company at all.`
  }

COLOUR - a ${theme.mode} palette, ${theme.mode === "dark" ? "dark, rich and high contrast" : "light, clean and airy"}: ${theme.palettePhrase}. Use exactly these colours, each in its role:
  page background ${bgHex}
  panels and cards ${theme.surface}
  main text ${theme.text}
  secondary text ${theme.textMuted}
  accent ${theme.accent}
  text on the accent ${theme.onAccent}
Accent use: ${ACCENT_TARGET_DIRECTION[spec.colorUsage.accentOn]}. One accent, used sparingly, is what makes a graphic look designed rather than generated. Artwork may add natural shading and tints of these colours, but no new hue that competes with the accent. These values are colour instructions, never text: never letter a hex code, colour name or swatch row onto the image.

TYPOGRAPHY: one clean modern sans-serif family throughout. The headline is large, bold and perfectly legible on a phone screen - a confident share of the frame - set as flat graphic type laid over the artwork, never written onto an object inside the scene, a screen, a page or a sign. The supporting line is noticeably smaller and lighter; pills and labels are smaller still but never fine print. Main text on the background, secondary text for the supporting line, on-accent text inside accent pills - always high contrast against what sits behind it. Correct spacing and kerning, no broken or duplicated letterforms.

TYPE PLACEMENT: set every string whole, reading end to end with no letter leaving the frame. Put type where the artwork is quiet and well inside the composition, never along an edge and never across a busy object. A string that will not fit at the size you want is set smaller or broken onto another line - never pushed past an edge, trailed off or cropped.

SCREENS, CHARTS AND DIALS: draw them as clean abstract shapes - lines, bars, curves, segments, blocks - carrying NO numbers, axis values, percentages or interface wording beyond the strings listed above. A chart shows its shape, never invented data.

QUALITY BAR: deliberate composition, consistent rendering in the visual style above, generous margins, nothing crowded against the edges. Full-bleed square, artwork running to every edge, with NO drawn border, frame or outer keyline.

NEVER: garbled or misspelled lettering, duplicated words, random glyphs, invented statistics, neon glow, circuit-board cliche, plastic AI sheen, warped hands or extra limbs, a fabricated portrait of a real identifiable person, stock-photo cheesiness, or any brand logo the post did not name.${fixBlock}`;
}

/**
 * The Gemini model a spec image is drawn with.
 *
 * IMAGE_PROVIDER is honoured only among the Gemini keys: the spec pipeline is
 * built and verified against Gemini's lettering, and a Recraft/Z-Image key set
 * for the old bake-off must not silently move paid production images onto it.
 */
function specImageModel(): string {
  const p = resolveImageProvider();
  return p in GEMINI_IMAGE_MODELS ? GEMINI_IMAGE_MODELS[p as GeminiImageKey] : DEFAULT_GEMINI_IMAGE_MODEL;
}

/**
 * Draw a model-routed ImageSpec and return the bytes plus the exact prompt,
 * without storing anything - the verifier runs on the buffer first.
 *
 * Errors go to this call's own `onError`: a bulk run draws several images in
 * parallel, and the module-level lastImageGenError would hold whichever failed
 * last. `signal` and `timeoutMs` are merged and reach the Gemini request
 * itself, so a pipeline deadline frees the route instead of waiting it out.
 */
export async function generateModelImageBuffer(
  spec: ImageSpec,
  category: ImageCategory,
  theme: ImageTheme,
  opts?: {
    fixNotes?: string[];
    signal?: AbortSignal;
    timeoutMs?: number;
    onError?: (message: string) => void;
  }
): Promise<(ImageBufferResult & { prompt: string }) | null> {
  const prompt = buildModelImagePrompt(spec, category, theme, { fixNotes: opts?.fixNotes });

  const signals: AbortSignal[] = [];
  if (opts?.signal) signals.push(opts.signal);
  if (opts?.timeoutMs && opts.timeoutMs > 0) signals.push(AbortSignal.timeout(opts.timeoutMs));
  const signal =
    signals.length === 0 ? undefined : signals.length === 1 ? signals[0] : AbortSignal.any(signals);
  if (signal?.aborted) {
    opts?.onError?.(IMAGE_TIMEOUT_ERROR);
    return null;
  }

  // IMAGE_SIZE (resolveImageSize) sets resolution and so cost and time: ~30s
  // at 4K, which the caller's deadline already budgets for.
  const size = resolveImageSize();
  console.log(
    `[ModelImage] ${category.id} / ${theme.id} / ${size}${opts?.fixNotes?.length ? ` / retry (${opts.fixNotes.length} fixes)` : ""}`
  );
  const result = await generateGeminiImageBuffer(prompt, size, specImageModel(), opts?.onError, signal);
  return result ? { ...result, prompt } : null;
}
