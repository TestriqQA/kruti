import { html } from "@/lib/render/html";
import { mix, rgba } from "@/lib/render/document";
import { chips, chipsCss, chipsHeight, head, headCss, headHeight, iconSvg, pairPx } from "@/lib/render/parts";
import { fitText } from "@/lib/render/type";
import type { ImageSpec } from "@/lib/image-spec";
import type { ImageTheme } from "@/lib/image-themes";
import type { BrowserTemplate } from "@/lib/render/templates/types";

/**
 * infographic: 2 to 5 points (nodes), what each one means (notes, optional)
 * and a few supporting chips (cards).
 *
 *   0 bento - tiles of different sizes, the first one in the accent colour
 *   1 split - the headline on a tall accent panel, the points beside it
 *   2 sheet - a cheat sheet: a dark title bar over tabbed boxes
 *
 * Every tile clips what does not fit, so the verifier sees it (see timeline.ts).
 */

/** Column spans on a 12-column grid, by number of tiles; rows fill left to right. */
const BENTO: Record<number, number[]> = { 2: [12, 12], 3: [12, 6, 6], 4: [7, 5, 5, 7], 5: [7, 5, 4, 4, 4] };

function bento(spec: ImageSpec, t: ImageTheme) {
  const n = spec.nodes.length;
  const spans = BENTO[n] ?? BENTO[5];
  const dark = t.mode === "dark";
  const rows = spans.reduce((sum, s) => sum + s, 0) / 12;
  const box = { width: 780, height: 156, max: 74 };
  const foot = chipsHeight(spec.cards, 936);
  const room = 956 - Math.max(112, headHeight(spec, box)) - 32 - (foot ? foot + 32 : 0);
  const height = (room - 18 * (rows - 1)) / rows - 55;
  const ico = height < 190 ? 46 : height < 250 ? 84 : 100;
  const sizes = spec.nodes.map((label, i) =>
    pairPx([label], [spec.notes[i] ?? ""], {
      width: (936 - 18 * (12 / spans[i] - 1)) / (12 / spans[i]) - 63,
      height: height - ico - 12,
      label: [spans[i] === 12 ? 68 : spans[i] >= 7 ? 54 : spans[i] === 4 ? 34 : 44, 24],
      note: [n >= 5 ? 25 : 28, 21],
    })
  );
  const css = `
.page{position:absolute;inset:0;display:flex;flex-direction:column;gap:32px;padding:64px 72px 60px}
.top{flex:none;display:flex;align-items:flex-start;justify-content:space-between;gap:36px}
.badge{flex:none;width:112px;height:112px;border-radius:30px;display:flex;align-items:center;justify-content:center;background:${mix(t.bg, t.accent, 0.16)};color:${t.accent}}
${headCss(spec, t, box)}
.top .head{flex:1;min-width:0}
.grid{flex:1;min-height:0;display:grid;grid-template-columns:repeat(12,1fr);grid-auto-rows:minmax(0,1fr);gap:18px}
.tile{position:relative;min-width:0;min-height:0;overflow:hidden;display:flex;flex-direction:column;justify-content:space-between;gap:12px;padding:26px 30px;border-radius:30px;background:${t.surface};border:1.5px solid ${t.border};color:${t.accent};box-shadow:0 16px 34px -20px ${rgba("#000000", dark ? 0.7 : 0.25)}}
.tile>*{flex:none}
.lead{background:${t.accent};border-color:${t.accent};color:${t.onAccent}}
.ghost{position:absolute;right:-16px;top:-22px;opacity:.2}
.ico{width:${ico}px;height:${ico}px;border-radius:${Math.round(ico * 0.26)}px;display:flex;align-items:center;justify-content:center;background:${mix(t.surface, t.accent, 0.14)}}
.lead .ico{background:${t.onAccent};color:${t.accent}}
.txt{position:relative;display:flex;flex-direction:column;gap:8px}
.label{font-weight:800;line-height:1.16;letter-spacing:-.015em;color:${t.text}}
.note{line-height:1.3;text-wrap:balance;color:${t.textMuted}}
.lead .label,.lead .note{color:${t.onAccent}}
${chipsCss(mix(t.bg, t.accent, 0.14), t.text)}`;
  const body = html`<div class="page"><div class="top">${head(spec)}<div class="badge">${iconSvg(spec.heroIcon, spec.headline, 64)}</div></div>
<div class="grid">${spec.nodes.map((label, i) => {
    return html`<div class="${i === 0 ? "tile lead" : "tile"}" style="grid-column:span ${spans[i]}">${i === 0 && spans[i] > 6 ? html`<div class="ghost">${iconSvg(spec.icons[i], label, Math.min(230, Math.round(height * 0.72)), 1.4)}</div>` : ""}<div class="ico">${iconSvg(spec.icons[i], label, Math.round(ico * 0.56))}</div><div class="txt"><div class="label" style="font-size:${sizes[i].label}px">${label}</div>${spec.notes[i] ? html`<div class="note" style="font-size:${sizes[i].note}px">${spec.notes[i]}</div>` : ""}</div></div>`;
  })}</div>${chips(spec.cards)}</div>`;
  return { css, body };
}

function split(spec: ImageSpec, t: ImageTheme) {
  const n = spec.nodes.length;
  const foot = chipsHeight(spec.cards, 540);
  const height = (1080 - (n >= 5 ? 80 : 116) - (foot ? foot + 20 : 0)) / n - 14;
  const size = pairPx(spec.nodes, spec.notes, { width: 414, height, label: [42, 25], note: [28, 21], gap: 6 });
  const css = `
.left{position:absolute;left:0;top:0;bottom:0;width:432px;overflow:hidden;padding:72px 44px 0 60px;background:${t.accent};color:${t.onAccent}}
${headCss(spec, t, { width: 328, height: 430, min: 28, max: 66, color: t.onAccent, muted: t.onAccent })}
.art{position:absolute;left:36px;bottom:-60px;opacity:.9}
.right{position:absolute;left:432px;right:0;top:0;bottom:0;display:flex;flex-direction:column;gap:20px;padding:${n >= 5 ? 40 : 60}px 56px ${n >= 5 ? 40 : 56}px 52px}
.list{flex:1;min-height:0;display:flex;flex-direction:column}
.row{flex:1 1 0;min-height:0;overflow:hidden;display:flex;align-items:center;gap:26px;border-bottom:2px solid ${t.border}}
.row:last-child{border-bottom:0}
.icon{flex:none;width:92px;height:92px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:${mix(t.bg, t.accent, 0.16)};color:${t.accent}}
.txt{flex:1;min-width:0;display:flex;flex-direction:column;gap:6px}
.label{font-weight:800;font-size:${size.label}px;line-height:1.16;letter-spacing:-.015em;color:${t.text}}
.note{font-size:${size.note}px;line-height:1.3;text-wrap:balance;color:${t.textMuted}}
${chipsCss(mix(t.bg, t.accent, 0.14), t.text)}`;
  const body = html`<div class="left">${head(spec)}<div class="art">${iconSvg(spec.heroIcon, spec.headline, 340, 1.2)}</div></div>
<div class="right"><div class="list">${spec.nodes.map(
    (label, i) => html`<div class="row"><div class="icon">${iconSvg(spec.icons[i], label, 48)}</div><div class="txt"><div class="label">${label}</div>${spec.notes[i] ? html`<div class="note">${spec.notes[i]}</div>` : ""}</div></div>`
  )}</div>${chips(spec.cards)}</div>`;
  return { css, body };
}

function sheet(spec: ImageSpec, t: ImageTheme) {
  const n = spec.nodes.length;
  const dark = t.mode === "dark";
  const page = mix(t.bg, t.accent, dark ? 0.08 : 0.12);
  const [bar, onBar] = dark ? [t.surface, t.text] : [t.text, t.bg];
  const single = n === 2;
  // Two rows leave tall boxes: the icon goes above the words and grows.
  const stacked = n === 3 || n === 4;
  const box = { width: 800, height: 146, max: 68 };
  const rows = single ? 2 : Math.ceil(n / 2);
  const foot = chipsHeight(spec.cards, 960);
  const room = 1080 - 88 - Math.max(120, headHeight(spec, box)) - (foot ? foot + 104 : 88);
  const height = (room - 22 * (rows - 1)) / rows - 6;
  const names = pairPx(spec.nodes, [], { width: single ? 840 : 400, height: 84, label: [36, 24], note: [0, 0] });
  // A name on two lines makes the tab taller; every tab is measured as the tallest.
  const tab = 26 + Math.max(...spec.nodes.map((x) => fitText(x, { width: single ? 840 : 400, height: 0, min: names.label, max: names.label, lineHeight: 1 }).lines.length)) * names.label * 1.17;
  const art = stacked ? Math.max(56, Math.min(112, Math.round(height - tab - 130))) : Math.max(24, Math.min(72, Math.round(height - tab - 16)));
  // Without a note the icon has the box to itself, but never more than the room under the tab.
  const alone = Math.max(24, Math.min(100, Math.round(height - tab - 24)));
  const text = pairPx(spec.notes, [], { width: (single ? 864 : 420) - (stacked ? 0 : 94), height: height - tab - (stacked ? art + 42 : 12), label: [n >= 5 ? 28 : 34, 21], note: [0, 0] });
  const css = `
.page{position:absolute;inset:0;display:flex;flex-direction:column;background:${page} radial-gradient(${rgba(t.text, 0.13)} 2px,transparent 2.5px) 0 0/30px 30px}
.top{flex:none;display:flex;align-items:center;justify-content:space-between;gap:36px;padding:46px 60px 42px;background:${bar};color:${t.accent}}
${headCss(spec, t, { ...box, color: onBar, muted: onBar })}
.top .head{flex:1;min-width:0}
.art{flex:none;color:${dark ? t.accent : onBar}}
.grid{flex:1;min-height:0;display:grid;grid-template-columns:${single ? "1fr" : "1fr 1fr"};grid-auto-rows:minmax(0,1fr);gap:22px;padding:34px 60px ${spec.cards.length > 0 ? 24 : 54}px}
.box{min-width:0;min-height:0;overflow:hidden;display:flex;flex-direction:column;border-radius:18px;background:${dark ? t.surface : "#FFFFFF"};border:3px solid ${t.accent}}
.box:nth-child(odd):last-child{${single ? "" : "grid-column:span 2"}}
.tab{flex:none;padding:13px 24px;background:${t.accent};color:${t.onAccent}}
.label{font-weight:800;font-size:${names.label}px;line-height:1.16;letter-spacing:-.01em;color:${t.onAccent}}
.in{flex:1;min-height:0;display:flex;align-items:center;gap:22px;padding:0 24px;${stacked ? "flex-direction:column;justify-content:center;text-align:center;" : ""}color:${dark ? t.accent : t.text}}
.in svg{flex:none}
.note{font-size:${text.label}px;line-height:1.3;text-wrap:balance;color:${dark ? t.text : "#292524"}}
.foot{flex:none;padding:0 60px 46px}
${chipsCss(t.accent, t.onAccent)}`;
  const body = html`<div class="page"><div class="top">${head(spec)}<div class="art">${iconSvg(spec.heroIcon, spec.headline, 120, 1.6)}</div></div>
<div class="grid">${spec.nodes.map(
    (label, i) => html`<div class="box"><div class="tab"><div class="label">${label}</div></div><div class="in"${spec.notes[i] ? "" : html` style="justify-content:center"`}>${iconSvg(spec.icons[i], label, spec.notes[i] ? art : alone, 1.7)}${spec.notes[i] ? html`<div class="note">${spec.notes[i]}</div>` : ""}</div></div>`
  )}</div>${spec.cards.length > 0 ? html`<div class="foot">${chips(spec.cards)}</div>` : ""}</div>`;
  return { css, body };
}

const LAYOUTS = [bento, split, sheet];

export const infographic: BrowserTemplate = ({ spec, theme }) => LAYOUTS[(spec.variant ?? 0) % LAYOUTS.length](spec, theme);
