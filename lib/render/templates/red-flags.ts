import { html, raw } from "@/lib/render/html";
import { HAND_STACK, mix, rgba } from "@/lib/render/document";
import { head, headCss, labelPx } from "@/lib/render/parts";
import type { ImageSpec } from "@/lib/image-spec";
import type { ImageTheme } from "@/lib/image-themes";
import type { BrowserTemplate } from "@/lib/render/templates/types";

/**
 * red-flags: warning signs (nodes) and what each one means (notes).
 *
 *   0 document - a printed page, phrases marked and annotated in red pen
 *   1 flags    - a red flag planted beside each sign
 *   2 pairs    - what is said on the left, what it means on the right
 *
 * The red is fixed: a flag in the palette's green would not read as a warning.
 * Every row has a height it may not pass, and clips there (see timeline.ts).
 */

const RED = "#C8291C";
const INK = "#1C1917";

const PEN_MARK = '<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4v7a4 4 0 0 0 4 4h12M15 10l5 5-5 5"/></svg>';
const FLAG = `<svg viewBox="0 0 64 80" width="64" height="80"><path d="M11 6v70" stroke="currentColor" stroke-width="6" stroke-linecap="round"/><path d="M14 9c14-8 24 7 44-1v31c-20 8-30-7-44 1z" fill="${RED}"/><path d="M36 11c7 2 13 2 22-3v31c-9 5-15 5-22 3z" fill="#A51E13"/></svg>`;
const ARROW = '<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h15M13 6l6 6-6 6"/></svg>';

function documentPage(spec: ImageSpec, t: ImageTheme) {
  const n = spec.nodes.length;
  const tight = n >= 5;
  const css = `
.desk{position:absolute;inset:0;background:${t.mode === "dark" ? t.bg : mix(t.accent, t.bg, 0.55)}}
.sheet{position:absolute;left:92px;right:92px;top:64px;bottom:0;display:flex;flex-direction:column;gap:${tight ? 22 : 32}px;padding:60px 70px 40px;background:#FFFFFF;border-radius:8px 8px 0 0;box-shadow:0 30px 70px rgba(0,0,0,.3)}
${headCss(spec, t, { width: 756, height: 150, max: 64, color: INK, muted: "#57534E" })}
.rule{flex:none;height:3px;background:${INK}}
.list{flex:1;min-height:0;overflow:hidden;margin:0 -16px;padding:0 16px;display:flex;flex-direction:column;justify-content:space-evenly}
.item{flex:none;display:flex;flex-direction:column;align-items:flex-start;gap:${tight ? 4 : 10}px}
.label{padding:3px 14px;margin-left:-14px;border-radius:6px 12px 5px 10px;background:#FFD5CF;font-weight:600;font-size:${labelPx(spec.nodes, 720, 46, tight ? 34 : 40, 28)}px;line-height:1.26;color:${INK}}
.note{display:flex;align-items:flex-start;gap:12px;padding-left:10px;color:${RED}}
.note svg{flex:none}
.why{font-family:${HAND_STACK};font-weight:700;font-size:${tight ? 27 : 33}px;line-height:1.22;color:${RED}}`;
  const body = html`<div class="desk"></div><div class="sheet">${head(spec)}<div class="rule"></div><div class="list">${spec.nodes.map(
    (label, i) => html`<div class="item"><div class="label">${label}</div>${spec.notes[i] ? html`<div class="note">${raw(PEN_MARK)}<div class="why">${spec.notes[i]}</div></div>` : ""}</div>`
  )}</div></div>`;
  return { css, body };
}

function flags(spec: ImageSpec, t: ImageTheme) {
  const n = spec.nodes.length;
  const tight = n >= 5;
  const dark = t.mode === "dark";
  const css = `
.page{position:absolute;inset:0;display:flex;flex-direction:column;gap:${tight ? 26 : 38}px;padding:70px 70px 60px}
${headCss(spec, t, { width: 940, height: tight ? 136 : 168, max: tight ? 66 : 78 })}
.list{flex:1;min-height:0;display:flex;flex-direction:column;justify-content:center;gap:${tight ? 14 : 22}px}
.row{flex:0 1 ${n <= 3 ? 208 : n === 4 ? 168 : 138}px;min-height:0;display:flex;align-items:center;gap:32px;padding:0 38px 0 40px;border-radius:24px;background:${t.surface};border:1.5px solid ${t.border};box-shadow:0 14px 30px -14px ${rgba("#000000", dark ? 0.6 : 0.22)}}
.flag{flex:none;color:${dark ? "#E7E5E4" : "#44403C"}}
.flag svg{display:block;height:${tight ? 78 : 96}px;width:auto}
.txt{flex:1;min-width:0;max-height:100%;overflow:hidden;display:flex;flex-direction:column;gap:${tight ? 4 : 8}px}
.txt>div{flex:none}
.label{font-weight:800;font-size:${labelPx(spec.nodes, 740, 52, tight ? 36 : 44, 28)}px;line-height:1.16;letter-spacing:-.015em;color:${t.text}}
.why{font-size:${tight ? 25 : 29}px;line-height:1.32;color:${t.textMuted}}`;
  const body = html`<div class="page">${head(spec)}<div class="list">${spec.nodes.map(
    (label, i) => html`<div class="row"><div class="flag">${raw(FLAG)}</div><div class="txt"><div class="label">${label}</div>${spec.notes[i] ? html`<div class="why">${spec.notes[i]}</div>` : ""}</div></div>`
  )}</div></div>`;
  return { css, body };
}

function pairs(spec: ImageSpec, t: ImageTheme) {
  const n = spec.nodes.length;
  const tight = n >= 5;
  const css = `
.top{position:absolute;left:0;right:0;top:0;height:${tight ? 270 : 300}px;display:flex;flex-direction:column;justify-content:center;padding:0 64px}
${headCss(spec, t, { width: 950, height: 140, max: 72 })}
.table{position:absolute;left:0;right:0;top:${tight ? 270 : 300}px;bottom:0;display:flex;flex-direction:column}
.row{flex:1 1 0;min-height:0;display:flex;border-top:3px solid ${t.bg}}
.said{position:relative;width:470px;min-height:0;overflow:hidden;display:flex;align-items:center;padding:0 60px 0 64px;background:${t.mode === "dark" ? t.surface : mix(t.text, "#FFFFFF", 0.9)}}
.means{flex:1;min-width:0;overflow:hidden;display:flex;align-items:center;padding:0 48px 0 62px;background:${RED}}
.cell{position:relative;width:0;color:${RED}}
.knob{position:absolute;left:-34px;top:50%;width:68px;height:68px;margin-top:-34px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:#FFFFFF;z-index:1}
.label{font-weight:800;font-size:${labelPx(spec.nodes, 346, 128, tight ? 34 : 40, 26)}px;line-height:1.16;letter-spacing:-.015em;color:${t.text}}
.why{font-weight:600;font-size:${tight ? 27 : 31}px;line-height:1.3;color:#FFFFFF}`;
  const body = html`<div class="top">${head(spec)}</div><div class="table">${spec.nodes.map(
    (label, i) => html`<div class="row"><div class="said"><div class="label">${label}</div></div><div class="cell"><div class="knob">${raw(ARROW)}</div></div><div class="means"><div class="why">${spec.notes[i] ?? ""}</div></div></div>`
  )}</div>`;
  return { css, body };
}

export const redFlags: BrowserTemplate = ({ spec, theme }) => {
  const layout = [documentPage, flags, pairs][(spec.variant ?? 0) % 3];
  // A two-column page with an empty side says nothing: it needs every meaning.
  const complete = spec.notes.length > 0 && spec.notes.every(Boolean);
  return (layout === pairs && !complete ? flags : layout)(spec, theme);
};
