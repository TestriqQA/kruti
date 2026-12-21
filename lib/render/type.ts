/**
 * Type measuring for the browser templates.
 *
 * Pages run no JavaScript in the renderer, so a headline that must fill its
 * space is sized here, before the page exists. An estimate is enough: the
 * verifier still rejects anything that really overflows.
 *
 * Pure and dependency-free.
 */

/** Inter 800 advance widths, hundredths of an em, for U+0020 to U+007E (lib/fonts/Inter-800.woff). */
const INTER_800 = [
  22, 36, 59, 66, 66, 103, 68, 35, 38, 38, 58, 69, 35, 47, 35, 40, 69, 44, 64, 66, 69, 63, 66, 59, 66, 66, 35, 36, 69, 69,
  69, 58, 104, 77, 66, 74, 72, 61, 59, 75, 75, 29, 59, 74, 57, 94, 77, 77, 65, 78, 66, 66, 68, 73, 77, 106, 76, 75, 68, 38,
  40, 38, 49, 48, 38, 59, 64, 60, 64, 60, 41, 64, 64, 28, 28, 59, 28, 93, 64, 62, 64, 64, 42, 57, 38, 64, 62, 86, 59, 62,
  58, 49, 39, 49, 69,
];

/** Combining marks (Hindi matras, accents): no width of their own. */
const MARKS = new RegExp("\\p{M}", "gu");

/** Width of `text` in Inter 800, in em. Characters outside ASCII count as a wide letter. */
export function widthEm(text: string, letterSpacingEm = 0): number {
  const chars = Array.from(text.replace(MARKS, ""));
  return chars.reduce((n, c) => n + (INTER_800[c.charCodeAt(0) - 32] ?? 80) / 100 + letterSpacingEm, 0);
}

export interface FitOptions {
  width: number;
  height: number;
  min: number;
  max: number;
  lineHeight: number;
  letterSpacingEm?: number;
}

/**
 * The largest size at which `text`, wrapped at spaces, fits the box, and the
 * lines it wraps to. At `min` the lines are returned even if they are too tall.
 */
export function fitText(text: string, o: FitOptions): { size: number; lines: string[] } {
  const words = text.split(/\s+/).filter(Boolean);
  // 3% held back: kerning and hinting move real widths a little either way.
  const room = o.width * 0.97;
  for (let size = o.max; ; size = Math.max(o.min, size - 2)) {
    const lines: string[] = [];
    for (const w of words) {
      const joined = lines.length > 0 ? `${lines[lines.length - 1]} ${w}` : w;
      if (lines.length > 0 && widthEm(joined, o.letterSpacingEm) * size <= room) lines[lines.length - 1] = joined;
      else lines.push(w);
    }
    const widest = Math.max(0, ...lines.map((l) => widthEm(l, o.letterSpacingEm) * size));
    if (size <= o.min || (widest <= room && lines.length * size * o.lineHeight <= o.height)) return { size, lines };
  }
}

/** Anything past Latin letters and punctuation. */
const TALL = new RegExp("[^\\u0000-\\u024F\\u2010-\\u2027]");

/** Tight line heights are cut for Latin: Hindi has marks above and below the line and needs more. */
export function lineHeightFor(text: string, latin: number, tall = latin + 0.16): number {
  return TALL.test(text) ? tall : latin;
}

/** Font size for a wrapped headline: the largest that fits `width` x `height`. */
export function headlinePx(text: string, width: number, height: number, max = 78, min = 40): number {
  return fitText(text, { width, height, min, max, lineHeight: 1.08, letterSpacingEm: -0.025 }).size;
}
