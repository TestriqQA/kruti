import { html, type SafeHtml } from "@/lib/render/html";
import { HAND_STACK, initialsOf, mix } from "@/lib/render/document";
import { fitText, lineHeightFor, widthEm } from "@/lib/render/type";
import { iconSvg } from "@/lib/render/parts";
import type { ImageSpec } from "@/lib/image-spec";
import type { ImageTheme } from "@/lib/image-themes";
import type { BrowserTemplate, BrowserTemplateInput } from "@/lib/render/templates/types";

/**
 * photo-frame: the author's OWN photo (never a generated one), framed with a
 * caption (headline) and the facts the post states about it (nodes: when,
 * where, what).
 *
 *   0 instant   - a white instant print on a tinted table, a handwritten caption
 *   1 editorial - the photo across the top, a caption panel under it
 *   2 gallery   - the photo in a white mat on a coloured wall, a label below
 *
 * The photo arrives already cropped to its box (PHOTO_BOXES, by
 * lib/render/photo.ts), so nothing here stretches or guesses where the faces
 * are. Every word sits on a solid panel, never over the photo: the verifier
 * measures contrast against the background behind the text, which a photo
 * would hide from it.
 */

/** Widest the editorial byline's name gets before it is shortened (it is not required text). */
const BYLINE_NAME_MAX = 340;

/** The photo's box in each layout, in pixels: the photo is cropped to exactly this. */
export const PHOTO_BOXES: { width: number; height: number }[] = [
  { width: 776, height: 600 },
  { width: 1080, height: 660 },
  { width: 840, height: 560 },
];

export function photoBoxFor(variant: number | undefined): { width: number; height: number } {
  return PHOTO_BOXES[(variant ?? 0) % PHOTO_BOXES.length];
}

function title(text: string, o: { width: number; height: number; max: number; min?: number; hand?: boolean }) {
  const lh = o.hand ? 1.22 : lineHeightFor(text, 1.06, 1.26);
  const spacing = o.hand ? 0 : -0.03;
  // Kalam is drawn wider than Inter; measured as Inter it would overflow.
  const { size, lines } = fitText(text, { width: o.hand ? o.width * 0.9 : o.width, height: o.height, min: o.min ?? 36, max: o.max, lineHeight: lh, letterSpacingEm: spacing });
  return {
    css: `font-weight:${o.hand ? 700 : 800};font-size:${size}px;line-height:${lh};letter-spacing:${spacing}em;text-wrap:balance`,
    height: Math.ceil(lines.length * size * lh),
  };
}

const photo = (input: BrowserTemplateInput, box: { width: number; height: number }): SafeHtml =>
  input.photo
    ? html`<img class="photo" src="${input.photo}" width="${box.width}" height="${box.height}" alt="">`
    : html`<div class="photo blank"></div>`;

/** The facts as a row of icon + label pairs, each label alone in its element. */
function facts(spec: ImageSpec, px: number, icon: number): SafeHtml | "" {
  return spec.nodes.length > 0
    ? html`<div class="facts">${spec.nodes.map((x, i) => html`<div class="fact">${iconSvg(spec.icons[i], x, icon)}<div class="label">${x}</div></div>`)}</div>`
    : "";
}

/** Rows the facts wrap to in this width, at this size (pad: a pill's side padding, both sides). */
function factRows(nodes: string[], px: number, icon: number, width: number, gap: number, pad = 0): number {
  let [rows, x] = [nodes.length > 0 ? 1 : 0, 0];
  for (const label of nodes) {
    const w = widthEm(label) * px + icon + 14 + pad;
    if (x > 0 && x + w > width) [rows, x] = [rows + 1, 0];
    x += w + gap;
  }
  return rows;
}

function byline(input: BrowserTemplateInput): SafeHtml | "" {
  const name = input.author?.name?.trim();
  return name ? html`<div class="by"><div class="av">${initialsOf(name)}</div><div class="name">${name}</div></div>` : "";
}

const factCss = (px: number, color: string, iconColor: string, gap: number) => `
.facts{flex:0 1 auto;min-width:0;display:flex;flex-wrap:wrap;column-gap:${gap}px;row-gap:12px}
.fact{display:flex;align-items:center;gap:14px;color:${iconColor}}
.fact svg{flex:none}
.label{font-weight:600;font-size:${px}px;line-height:1.3;white-space:nowrap;color:${color}}`;

// ─── 0 instant ───────────────────────────────────────────────────────────────

function instant(input: BrowserTemplateInput) {
  const { spec, theme: t } = input;
  const box = PHOTO_BOXES[0];
  const table = mix(t.bg, t.accent, t.mode === "dark" ? 0.1 : 0.16);
  const paper = "#FFFFFF";
  const ink = "#1F1D1A";
  const n = spec.nodes.length;
  const rows = factRows(spec.nodes, 26, 26, 936, 18, 44);
  const factsH = rows ? rows * 58 - 12 : 0;
  // The card: 32 of white around the photo, the caption under it.
  const capH = 196;
  const cardH = 32 + box.height + capH;
  const top = Math.max(48, Math.round((1080 - cardH - (factsH ? factsH + 34 : 0)) / 2));
  const head = title(spec.headline, { width: box.width - 20, height: capH - 44, max: 62, min: 34, hand: true });
  const css = `
.page{position:absolute;inset:0;overflow:hidden;background:${table}}
.grain{position:absolute;inset:0;background:repeating-linear-gradient(115deg,${mix(table, t.text, 0.04)} 0 2px,transparent 2px 9px)}
.card{position:absolute;left:${(1080 - box.width - 64) / 2}px;top:${top}px;width:${box.width + 64}px;height:${cardH}px;padding:32px 32px 0;background:${paper};box-shadow:0 30px 60px -28px rgba(0,0,0,.55),0 2px 6px rgba(0,0,0,.18);display:flex;flex-direction:column;align-items:center}
.photo{display:block;flex:none;width:${box.width}px;height:${box.height}px;background:#D9D6D0;object-fit:cover}
.tape{position:absolute;left:50%;top:-22px;width:190px;height:46px;margin-left:-95px;background:${mix(t.accent, "#FFFFFF", 0.55)};opacity:.85}
.cap{flex:none;width:${box.width}px;height:${capH}px;display:flex;align-items:center;justify-content:center;text-align:center;overflow:hidden}
.headline{font-family:${HAND_STACK};color:${ink};${head.css}}
.row{position:absolute;left:72px;right:72px;top:${top + cardH + 34}px;display:flex;justify-content:center}
${factCss(26, t.text, t.accent, 18)}
.fact{padding:0 22px;height:46px;border-radius:23px;background:${t.surface}}
.facts{justify-content:center}`;
  return {
    css,
    body: html`<div class="page"><div class="grain"></div><div class="card"><div class="tape"></div>${photo(input, box)}<div class="cap"><div class="headline">${spec.headline}</div></div></div>${n ? html`<div class="row">${facts(spec, 26, 26)}</div>` : ""}</div>`,
  };
}

// ─── 1 editorial ─────────────────────────────────────────────────────────────

function editorial(input: BrowserTemplateInput) {
  const { spec, theme: t } = input;
  const box = PHOTO_BOXES[1];
  const panel = t.surface;
  const by = byline(input);
  const byWidth = input.author?.name?.trim() ? Math.min(BYLINE_NAME_MAX, Math.ceil(widthEm(input.author.name.trim()) * 24)) + 54 + 14 : 0;
  // The facts wrap in the room the byline leaves them.
  const rows = factRows(spec.nodes, 26, 28, by ? 936 - byWidth - 30 : 936, 30);
  const footH = Math.max(rows ? rows * 46 - 12 : 0, by ? 54 : 0);
  const sub = spec.subheadline ? 44 : 0;
  // The panel is 1080 - 660 - 10 = 410 high: 46 top, 54 bottom, 22 above the foot.
  const room = 410 - 46 - 54 - (footH ? footH + 22 : 0) - sub;
  // A short caption may grow into the room the panel has: a small one floats.
  const head = title(spec.headline, { width: 936, height: room, max: 96, min: 36 });
  const css = `
.page{position:absolute;inset:0;overflow:hidden;background:${panel}}
.photo{position:absolute;left:0;top:0;display:block;width:${box.width}px;height:${box.height}px;background:#D9D6D0;object-fit:cover}
.rule{position:absolute;left:0;top:${box.height}px;width:1080px;height:10px;background:${t.accent}}
.panel{position:absolute;left:72px;right:72px;top:${box.height + 10 + 46}px;bottom:54px;display:flex;flex-direction:column;justify-content:space-between}
.headline{flex:none;color:${t.text};${head.css}}
.words{overflow:hidden}
.subheadline{flex:none;font-size:28px;line-height:1.3;white-space:nowrap;overflow:hidden;color:${mix(t.textMuted, t.text, 0.3)}}
.words{display:flex;flex-direction:column;gap:10px}
.foot{flex:none;display:flex;align-items:flex-end;justify-content:space-between;gap:30px}
${factCss(26, t.text, t.accent, 30)}
.by{flex:none;display:flex;align-items:center;gap:14px}
.av{flex:none;width:54px;height:54px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:22px;background:${t.accent};color:${t.onAccent}}
.name{font-weight:600;font-size:24px;line-height:1.3;white-space:nowrap;max-width:${BYLINE_NAME_MAX}px;overflow:hidden;text-overflow:ellipsis;color:${t.text}}`;
  return {
    css,
    body: html`<div class="page">${photo(input, box)}<div class="rule"></div><div class="panel"><div class="words"><div class="headline">${spec.headline}</div>${spec.subheadline ? html`<div class="subheadline">${spec.subheadline}</div>` : ""}</div><div class="foot">${facts(spec, 26, 28) || html`<i></i>`}${by}</div></div></div>`,
  };
}

// ─── 2 gallery ───────────────────────────────────────────────────────────────

function gallery(input: BrowserTemplateInput) {
  const { spec, theme: t } = input;
  const box = PHOTO_BOXES[2];
  const wall = t.accent;
  const ink = t.onAccent;
  const mat = 30;
  const frameTop = 64;
  const rows = factRows(spec.nodes, 25, 26, 936, 14, 44);
  const factsH = rows ? rows * 58 - 12 : 0;
  // Under the frame: its 12px border, a 44px gap and a 60px margin.
  const below = 1080 - frameTop - (box.height + mat * 2 + 24) - 44 - 60;
  const head = title(spec.headline, { width: 936, height: below - (factsH ? factsH + 26 : 0), max: 84, min: 34 });
  const css = `
.page{position:absolute;inset:0;overflow:hidden;background:${wall}}
.light{position:absolute;left:140px;top:-300px;width:800px;height:700px;border-radius:50%;background:${mix(wall, "#FFFFFF", 0.1)}}
.frame{position:absolute;left:${(1080 - box.width - mat * 2 - 24) / 2}px;top:${frameTop}px;padding:12px;background:${mix(wall, "#000000", 0.45)};box-shadow:0 34px 60px -26px rgba(0,0,0,.6)}
.mat{padding:${mat}px;background:#FBFAF7}
.photo{display:block;width:${box.width}px;height:${box.height}px;background:#D9D6D0;object-fit:cover}
.label-card{position:absolute;left:72px;right:72px;top:${frameTop + box.height + mat * 2 + 24 + 44}px;bottom:60px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:26px;text-align:center}
.headline{color:${ink};${head.css}}
${factCss(25, wall, wall, 14)}
.facts{justify-content:center}
.fact{padding:0 22px;height:46px;border-radius:23px;background:${ink};color:${wall}}`;
  return {
    css,
    body: html`<div class="page"><div class="light"></div><div class="frame"><div class="mat">${photo(input, box)}</div></div><div class="label-card"><div class="headline">${spec.headline}</div>${facts(spec, 25, 26)}</div></div>`,
  };
}

const LAYOUTS = [instant, editorial, gallery];


export const photoFrame: BrowserTemplate = (input) => LAYOUTS[(input.spec.variant ?? 0) % LAYOUTS.length](input);
