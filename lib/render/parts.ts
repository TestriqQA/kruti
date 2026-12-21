/**
 * Pieces several browser templates share: icons, a headline block and label
 * sizing. Pure - no network, no server import.
 */
import { html, raw, type SafeHtml } from "@/lib/render/html";
import { fitText, headlinePx, lineHeightFor, widthEm } from "@/lib/render/type";
import { resolveIcon } from "@/lib/image-icons";
import type { ImageTheme } from "@/lib/image-themes";
import type { ImageSpec } from "@/lib/image-spec";

type IconNode = [tag: string, attrs: Record<string, string>][];

/**
 * A concept from lib/image-icons.ts as inline SVG in the current text colour.
 *
 * The icons are lucide-react components and react-dom/server is refused where
 * templates run (lib/render/html.ts), so the shapes are read off the element
 * the component returns. Those come from the library, never from a post.
 */
export function iconSvg(concept: string | undefined, seed: string, size: number, stroke = 2): SafeHtml {
  const icon = resolveIcon(concept, seed) as unknown as {
    render?: (props: object, ref: null) => { props: { iconNode?: IconNode } };
  };
  const shapes = icon.render?.({}, null).props.iconNode ?? [];
  const inner = shapes.map(([tag, attrs]) => {
    const list = Object.entries(attrs).filter(([name]) => name !== "key");
    return html`<${raw(tag)}${list.map(([name, value]) => html` ${raw(name)}="${value}"`)}/>`;
  });
  return html`<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
}

/** The headline and its supporting line, as one block. */
export function headCss(spec: ImageSpec, t: ImageTheme, o: { width: number; height: number; max?: number; min?: number; color?: string; muted?: string; center?: boolean }): string {
  return `
.head{flex:none;display:flex;flex-direction:column;gap:14px;${o.center ? "text-align:center;align-items:center;" : ""}}
.headline{font-weight:800;font-size:${headlinePx(spec.headline, o.width, o.height, o.max ?? 78, o.min)}px;line-height:1.08;letter-spacing:-.025em;text-wrap:balance;color:${o.color ?? t.text}}
.subheadline{font-size:29px;line-height:1.35;color:${o.muted ?? t.textMuted}}`;
}

export function head(spec: ImageSpec): SafeHtml {
  return html`<div class="head"><div class="headline">${spec.headline}</div>${spec.subheadline ? html`<div class="subheadline">${spec.subheadline}</div>` : ""}</div>`;
}

/** Height the headline block takes, for a layout that sizes a drawing to what is left. */
export function headHeight(spec: ImageSpec, o: { width: number; height: number; max?: number }): number {
  const max = o.max ?? 78;
  const { size, lines } = fitText(spec.headline, { width: o.width, height: o.height, min: 40, max, lineHeight: 1.08, letterSpacingEm: -0.025 });
  // 0.52em is a wide average for regular text, so this errs on the tall side.
  const sub = spec.subheadline ? Math.ceil((spec.subheadline.length * 29 * 0.52) / o.width) * 40 + 14 : 0;
  return Math.ceil(lines.length * size * 1.08) + sub;
}

/** The supporting chips, or nothing. */
export function chips(cards: string[]): SafeHtml | "" {
  return cards.length > 0 ? html`<div class="chips">${cards.map((c) => html`<div class="chip">${c}</div>`)}</div>` : "";
}

export function chipsCss(background: string, color: string): string {
  return `
.chips{flex:none;display:flex;flex-wrap:wrap;gap:12px}
.chip{padding:11px 22px;border-radius:999px;background:${background};color:${color};font-weight:600;font-size:25px;line-height:1.2;white-space:nowrap}`;
}

/** One size for a set of labels: the largest at which every one fits the same box. */
export function labelPx(labels: string[], width: number, height: number, max: number, min: number): number {
  return Math.min(max, ...labels.map((text) => fitText(text, { width, height, min, max, lineHeight: 1.16 }).size));
}

/** Height the chips take in a row this wide, 0 without any. */
export function chipsHeight(cards: string[], width: number): number {
  let [rows, x] = [cards.length > 0 ? 1 : 0, 0];
  for (const c of cards) {
    const w = widthEm(c) * 25 + 44;
    if (x > 0 && x + w > width) [rows, x] = [rows + 1, 0];
    x += w + 12;
  }
  return rows > 0 ? rows * 64 - 12 : 0;
}

export interface PairSizes {
  label: number;
  note: number;
}

/**
 * Sizes for a set of labels with an explanation under each: the largest at
 * which every pair fits `width` x `height`, shrinking both together. At the
 * smallest step they are returned even if they do not fit, and the verifier
 * decides.
 */
export function pairPx(
  labels: string[],
  notes: string[],
  o: { width: number; height: number; label: [max: number, min: number]; note: [max: number, min: number]; gap?: number }
): PairSizes {
  const lines = (text: string, size: number, width: number) => fitText(text, { width, height: 0, min: size, max: size, lineHeight: 1 }).lines;
  const STEPS = 10;
  for (let step = 0; ; step++) {
    const at = ([max, min]: [number, number]) => Math.round(max - ((max - min) * step) / STEPS);
    const [label, note] = [at(o.label), at(o.note)];
    const fits = labels.every((text, i) => {
      const top = lines(text, label, o.width);
      // Regular weight runs about 7% narrower than the 800 that is measured.
      const under = notes[i] ? lines(notes[i], note, o.width / 0.93).length * note * 1.32 + (o.gap ?? 8) : 0;
      return top.every((l) => widthEm(l) * label <= o.width) && top.length * label * lineHeightFor(text, 1.16) + under <= o.height;
    });
    if (fits || step === STEPS) return { label, note };
  }
}

/** What can stand right beside a whole word. */
const EDGE = /[\s.,!?;:"'“”‘’()[\]।-]/;

/**
 * `text` with `phrase` in its own element, so a layout can mark it. The words
 * around it sit in elements too: the verifier joins neighbouring elements back
 * into the full string (findSplitRun in lib/image-verify.ts).
 */
export function marked(text: string, phrase: string | undefined): SafeHtml {
  // Whole words only: "now" must not light up inside "know".
  let at = -1;
  for (let i = phrase ? text.indexOf(phrase) : -1; phrase && i >= 0 && at < 0; i = text.indexOf(phrase, i + 1)) {
    const [before, after] = [text[i - 1] ?? " ", text[i + phrase.length] ?? " "];
    if (EDGE.test(before) && EDGE.test(after)) at = i;
  }
  if (!phrase || at < 0) return html`<span>${text}</span>`;
  // Spaces stay outside the elements, or a mark with padding shows them as a gap.
  const side = (part: string) => [/^\s/.test(part) ? " " : "", part.trim() ? html`<span>${part.trim()}</span>` : "", /\s$/.test(part) ? " " : ""];
  return html`${side(text.slice(0, at))}<span class="mark">${phrase}</span>${side(text.slice(at + phrase.length))}`;
}

/** A repeatable stream of numbers in 0..1 for decoration (wave heights, bar codes): one post always draws the same. */
export function noise(seed: string, count: number): number[] {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return Array.from({ length: count }, () => {
    h = (Math.imul(h ^ (h >>> 15), 2246822519) + 0x9e3779b9) | 0;
    return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
  });
}
