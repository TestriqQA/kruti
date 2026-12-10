import fs from "node:fs";
import path from "node:path";

/**
 * Fonts for the code-rendered post images (lib/render-card.tsx).
 *
 * ─── Why the files are vendored rather than fetched ──────────────────────────
 *
 * Satori has no bundled fallback face: hand it no font and it throws. So the
 * font cannot be a runtime dependency on an external CDN - a slow or unreachable
 * fonts.googleapis.com would mean no image at all, not a slightly worse one.
 *
 * The three weights therefore live in lib/fonts and are read from disk once per
 * instance. They came from Google Fonts' css2 endpoint. Inter is WOFF and the
 * Noto fallbacks below are TTF; Satori reads ttf, otf and woff, and since 0.55
 * woff2 as well, so any of the four is fine - keep each file in the format it
 * was downloaded in rather than re-encoding it.
 *
 * lib/fonts rather than public/fonts on purpose. Files under public/ are served
 * by the CDN and are not guaranteed to exist on a serverless function's own
 * filesystem, so a read at request time can fail in production while working
 * perfectly in dev. These are server-only assets, and next.config.mjs pins them
 * into the function bundle with outputFileTracingIncludes - if you move them,
 * move that entry too.
 *
 * ─── Fallback scripts: Hindi, emoji, symbols ──────────────────────────────────
 *
 * Inter covers Latin only. A headline in Hindi, or a word with an emoji in it,
 * used to come out as empty boxes. Two more vendored families sit behind Inter
 * in the same font list, and Satori falls back to them glyph by glyph:
 *   - Noto Sans Devanagari 400/600/800 for Hindi, Marathi and the rupee sign.
 *     Satori shapes it with HarfBuzz, so conjuncts and matras join correctly.
 *   - Noto Emoji (monochrome). Satori draws glyph outlines, not colour layers,
 *     so a colour emoji font would come out as a solid blob anyway; the outline
 *     font renders every emoji as a clean line icon in the text colour, which
 *     also suits the flat card look.
 *
 * They are in the list from the start on purpose, NOT handed over lazily through
 * Satori's `loadAdditionalAsset`. Satori keeps one font manager per `fonts`
 * array for the life of the process, and its addFonts appends without checking
 * for duplicates. Graphemes carrying U+FE0F (❤️ ✔️ ⚠️) never count as covered,
 * so every render containing one appended the emoji face again: the list grew
 * by a few entries per render forever, flushed the shaping cache each time, and
 * a brief in a script we do not ship rendered differently depending on what
 * the instance had drawn before. A fixed list costs one parse per instance
 * (Satori caches parsed fonts by Buffer) and renders the same every time.
 *
 * Satori converts every glyph to an SVG <path>, so the rasteriser afterwards
 * needs no font support at all. That is what lets sharp - already a dependency
 * for image cropping - do the PNG step, instead of adding a second native module.
 */

export interface RenderFont {
  name: string;
  data: Buffer;
  weight: 400 | 500 | 600 | 800;
  style: "normal";
}

/** Must match the `fontFamily` the layouts set. */
export const FONT_FAMILY = "Inter";

const WEIGHTS: Array<400 | 600 | 800> = [400, 600, 800];

let cached: RenderFont[] | null = null;

/**
 * The font set for Satori: Inter first, then the fallbacks.
 *
 * Deliberately throws if an Inter file is missing rather than degrading: a
 * render with no font produces a blank image, and a loud failure at the first
 * image is far easier to diagnose than silently empty graphics. The caller
 * (renderVerifiedCode in lib/generation/image-pipeline.ts) already turns a
 * throw into a clean user-facing error. A missing FALLBACK file only costs
 * one script its glyphs, so that is logged and skipped instead.
 *
 * Always returns the same array instance: Satori caches its font manager on it.
 */
export function getRenderFonts(): RenderFont[] {
  if (cached) return cached;

  const inter = WEIGHTS.map((weight) => ({
    name: FONT_FAMILY,
    data: fs.readFileSync(path.join(fontDir(), `Inter-${weight}.woff`)),
    weight,
    style: "normal" as const,
  }));
  cached = [...inter, ...optional(devanagariFonts), ...optional(emojiFonts)];
  return cached;
}

function optional(load: () => RenderFont[]): RenderFont[] {
  try {
    return load();
  } catch (err) {
    console.warn("[og-fonts] fallback font unavailable, rendering without it:", err);
    return [];
  }
}

const DEVANAGARI_FAMILY = "Noto Sans Devanagari";
const EMOJI_FAMILY = "Noto Emoji";

function fontDir(): string {
  return path.join(process.cwd(), "lib", "fonts");
}

function devanagariFonts(): RenderFont[] {
  return WEIGHTS.map((weight) => ({
    name: DEVANAGARI_FAMILY,
    data: fs.readFileSync(path.join(fontDir(), `NotoSansDevanagari-${weight}.ttf`)),
    weight,
    style: "normal" as const,
  }));
}

function emojiFonts(): RenderFont[] {
  // One weight is enough: Satori picks the nearest weight, and an outline emoji
  // at 500 reads correctly next to both the 400 body and the 800 headline.
  //
  // The file is PATCHED, not as downloaded: upstream Noto Emoji gives the space
  // glyph a full emoji-cell advance (1.27em), and Satori draws the space right
  // after an emoji with this font, so "today 🎉 Took" came out with a gap five
  // times too wide. The space advance is set to 0.26em, Inter's own width. A
  // fresh download must be patched again - see lib/fonts/README.md.

  return [
    {
      name: EMOJI_FAMILY,
      data: fs.readFileSync(path.join(fontDir(), "NotoEmoji-500.ttf")),
      weight: 500,
      style: "normal" as const,
    },
  ];
}
