import { html } from "@/lib/render/html";
import { mix, rgba } from "@/lib/render/document";
import { head, headCss, iconSvg, labelPx } from "@/lib/render/parts";
import type { ImageSpec } from "@/lib/image-spec";
import type { ImageTheme } from "@/lib/image-themes";
import type { BrowserTemplate } from "@/lib/render/templates/types";

/**
 * starter-pack: 3 to 5 recognisable things, each an icon and a short label.
 *
 *   0 box      - a toy-shop pack: hanging card, one moulded tray per item
 *   1 stickers - die-cut stickers scattered on a coloured sheet
 *   2 tiles    - a full-bleed grid of flat colour tiles, the headline in one
 */

/** Items per row, so no layout is left with a lone item under a full row. */
function rowsOf(n: number): number[] {
  return n <= 3 ? [n] : n === 4 ? [2, 2] : [3, 2];
}

/** The items split into those rows, each with its index in the spec. */
function split(spec: ImageSpec): { label: string; i: number }[][] {
  let at = 0;
  return rowsOf(spec.nodes.length).map((count) => {
    const row = spec.nodes.slice(at, at + count).map((label, j) => ({ label, i: at + j }));
    at += count;
    return row;
  });
}

function box(spec: ImageSpec, t: ImageTheme) {
  const n = spec.nodes.length;
  const wide = n === 4;
  const card = t.accent;
  const tray = t.mode === "dark" ? t.surface : "#FFFFFF";
  const css = `
.wall{position:absolute;inset:0;background:${t.bgAlt}}
.pack{position:absolute;left:84px;right:84px;top:46px;bottom:46px;display:flex;flex-direction:column;gap:30px;padding:98px 44px 44px;border-radius:44px;background:${card};box-shadow:0 34px 70px ${rgba("#000000", 0.32)},inset 0 0 0 3px ${rgba("#FFFFFF", 0.22)}}
.hole{position:absolute;left:50%;top:34px;width:170px;height:34px;margin-left:-85px;border-radius:17px;background:${t.bgAlt};box-shadow:inset 0 5px 9px ${rgba("#000000", 0.34)}}
${headCss(spec, t, { width: 820, height: 144, max: 68, color: t.onAccent, muted: t.onAccent, center: true })}
.trays{flex:1;min-height:0;display:flex;flex-direction:column;gap:20px}
.line{flex:1 1 0;min-height:0;display:flex;gap:20px}
.tray{flex:1 1 0;min-width:0;overflow:hidden;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:${n === 3 ? 34 : 18}px;padding:18px 20px;border-radius:30px;background:${tray};box-shadow:inset 0 0 0 3px ${rgba("#000000", 0.05)},inset 0 12px 26px ${rgba("#000000", t.mode === "dark" ? 0.4 : 0.09)}}
.tray>*{flex:none}
.ic{color:${t.accent}}
.label{text-align:center;font-weight:800;font-size:${labelPx(spec.nodes, wide ? 350 : 210, 92, wide ? 38 : 32, 22)}px;line-height:1.14;letter-spacing:-.01em;color:${t.mode === "dark" ? t.text : "#1C1917"}}`;
  const body = html`<div class="wall"></div><div class="pack"><div class="hole"></div>${head(spec)}<div class="trays">${split(spec).map(
    (row) => html`<div class="line">${row.map(({ label, i }) => html`<div class="tray"><div class="ic">${iconSvg(spec.icons[i], label, wide ? 128 : n === 3 ? 140 : 112, 1.7)}</div><div class="label">${label}</div></div>`)}</div>`
  )}</div></div>`;
  return { css, body };
}

function stickers(spec: ImageSpec, t: ImageTheme) {
  const n = spec.nodes.length;
  const wide = n === 4;
  const tilt = [-4, 3, 3.5, -3, 4];
  const drop = [0, 18, -8, 10, -4];
  const w = wide ? 390 : 288;
  // Darker shades take a white icon, so a light accent has to move further.
  const light = t.onAccent !== "#FFFFFF";
  const tints = [t.accent, mix(t.accent, "#000000", light ? 0.68 : 0.42), mix(t.accent, "#000000", light ? 0.52 : 0.2)];
  const css = `
.sheet{position:absolute;inset:0;background:${t.bg}}
.sheet i{position:absolute;border-radius:50%;background:${mix(t.accent, t.bg, 0.8)}}
.page{position:absolute;inset:0;display:flex;flex-direction:column;gap:30px;padding:72px 60px 60px}
${headCss(spec, t, { width: 940, height: 168, center: true })}
.pile{flex:1;min-height:0;display:flex;flex-direction:column;justify-content:center;gap:34px}
.line{display:flex;justify-content:center;gap:${wide ? 52 : 34}px}
.sticker{width:${w}px;height:${n === 3 ? 400 : 306}px;overflow:hidden;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:20px;padding:20px 24px;border-radius:52px 60px 48px 62px;background:#FFFFFF;box-shadow:0 3px 5px rgba(0,0,0,.2),0 22px 34px -10px rgba(0,0,0,.36)}
.sticker>*{flex:none}
.disc{width:${n === 3 ? 176 : 148}px;height:${n === 3 ? 176 : 148}px;border-radius:50%;display:flex;align-items:center;justify-content:center;color:#FFFFFF}
.label{text-align:center;font-weight:800;font-size:${labelPx(spec.nodes, w - 48, 88, wide ? 38 : 33, 22)}px;line-height:1.14;letter-spacing:-.01em;color:#1C1917}`;
  const body = html`<div class="sheet"><i style="width:620px;height:620px;left:-240px;top:250px"></i><i style="width:460px;height:460px;right:-150px;bottom:-120px"></i></div><div class="page">${head(spec)}<div class="pile">${split(spec).map(
    (row) => html`<div class="line">${row.map(
      ({ label, i }) => html`<div class="sticker" style="transform:translateY(${drop[i % 5]}px) rotate(${tilt[i % 5]}deg)"><div class="disc" style="background:${tints[i % 3]};color:${i % 3 === 0 ? t.onAccent : "#FFFFFF"}">${iconSvg(spec.icons[i], label, n === 3 ? 96 : 80, 1.9)}</div><div class="label">${label}</div></div>`
    )}</div>`
  )}</div></div>`;
  return { css, body };
}

function tiles(spec: ImageSpec, t: ImageTheme) {
  const n = spec.nodes.length;
  const dark = t.mode === "dark";
  const strong = { bg: t.accent, fg: t.onAccent };
  const soft = { bg: dark ? t.surface : mix(t.accent, "#FFFFFF", 0.82), fg: t.text };
  const deep = { bg: dark ? mix(t.surface, "#FFFFFF", 0.1) : mix(t.text, "#FFFFFF", 0.06), fg: dark ? t.text : "#FFFFFF" };
  // Neighbours never share a colour, in two columns or three.
  const order = n === 5 ? [soft, strong, strong, deep, soft] : n === 4 ? [strong, strong, deep, soft] : [strong, deep, soft];
  const cols = n === 3 ? 2 : 3;
  const w = 1080 / cols;
  const span = n === 4 ? 2 : 1;
  const css = `
.grid{position:absolute;inset:0;display:grid;grid-template-columns:repeat(${cols},1fr);grid-template-rows:1fr 1fr}
.title{grid-column:span ${span};min-width:0;display:flex;flex-direction:column;justify-content:center;padding:0 ${n === 5 ? 34 : 56}px;background:${t.bg}}
${headCss(spec, t, { width: w * span - (n === 5 ? 68 : 112), height: n === 5 ? 300 : 280, max: 82 })}
.subheadline{font-size:${n === 5 ? 24 : 28}px}
.tile{min-width:0;min-height:0;overflow:hidden;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:34px;padding:30px 26px}
.tile>*{flex:none}
.label{text-align:center;font-weight:800;font-size:${labelPx(spec.nodes, w - 60, 130, n === 3 ? 48 : 38, 24)}px;line-height:1.14;letter-spacing:-.015em}`;
  const body = html`<div class="grid"><div class="title">${head(spec)}</div>${spec.nodes.map(
    (label, i) => html`<div class="tile" style="background:${order[i].bg};color:${order[i].fg}"><div>${iconSvg(spec.icons[i], label, 156, 1.5)}</div><div class="label">${label}</div></div>`
  )}</div>`;
  return { css, body };
}

const LAYOUTS = [box, stickers, tiles];

export const starterPack: BrowserTemplate = ({ spec, theme }) => LAYOUTS[(spec.variant ?? 0) % LAYOUTS.length](spec, theme);
