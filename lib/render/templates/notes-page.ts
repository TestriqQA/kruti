import { html, raw } from "@/lib/render/html";
import { mix, rgba } from "@/lib/render/document";
import { head, headCss, iconSvg, labelPx } from "@/lib/render/parts";
import type { ImageSpec } from "@/lib/image-spec";
import type { ImageTheme } from "@/lib/image-themes";
import type { BrowserTemplate } from "@/lib/render/templates/types";

/**
 * notes-page: a page from a generic notes app - title, points, one callout.
 *
 *   0 page  - a cover band, a page icon and numbered points
 *   1 todo  - the app window with its side panel and ticked boxes
 *   2 table - the points as rows of a small database
 *
 * No real product's name, logo or wording. Side-panel lines are plain bars.
 * The list clips at the page's edge, so a point that does not fit is reported.
 */

const TICK = '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.6 4.6L19.5 7"/></svg>';

/** The palette as paper: white in a light theme, its raised surface in a dark one. */
function paper(t: ImageTheme) {
  const dark = t.mode === "dark";
  return {
    dark,
    bg: dark ? t.surface : "#FFFFFF",
    tint: dark ? mix(t.surface, "#FFFFFF", 0.06) : mix(t.accent, "#FFFFFF", 0.9),
    line: dark ? mix(t.surface, "#FFFFFF", 0.16) : "#E7E5E4",
    shadow: `0 34px 80px ${rgba("#000000", dark ? 0.5 : 0.2)}`,
  };
}

/** Whether the page carries more words than its usual sizes leave room for. */
function isCrowded(spec: ImageSpec): boolean {
  const lines = spec.notes.filter((x) => x.length > 48).length;
  return spec.nodes.length + lines + (spec.core ? 1 : 0) + (spec.core && spec.core.length > 60 ? 1 : 0) >= 7;
}

function calloutCss(t: ImageTheme, bg: string, crowded: boolean): string {
  return `
.callout{flex:none;display:flex;align-items:center;gap:22px;padding:${crowded ? "13px 24px" : "22px 28px"};border-radius:16px;background:${bg}}
.callout svg{flex:none;color:${t.accent}}
.core{font-weight:600;font-size:${crowded ? 25 : 29}px;line-height:1.32;color:${t.text}}`;
}

function callout(spec: ImageSpec) {
  return spec.core ? html`<div class="callout">${iconSvg("insight", "", 44, 2.2)}<div class="core">${spec.core}</div></div>` : "";
}

function page(spec: ImageSpec, t: ImageTheme) {
  const n = spec.nodes.length;
  const crowded = isCrowded(spec);
  const tight = crowded || n >= 5 || (n === 4 && !!spec.core);
  const p = paper(t);
  // A crowded page gives up the icon and most of the cover before any words.
  const cover = crowded ? 60 : tight ? 128 : 176;
  const css = `
.desk{position:absolute;inset:0;background:${t.bgAlt}}
.sheet{position:absolute;left:64px;right:64px;top:56px;bottom:56px;overflow:hidden;border-radius:26px;background:${p.bg};box-shadow:${p.shadow}}
.cover{position:absolute;left:0;right:0;top:0;height:${cover}px;overflow:hidden;background:${t.accent}}
.cover i{position:absolute;border-radius:50%;background:${rgba("#FFFFFF", 0.16)}}
.icon{position:absolute;left:68px;top:${cover - 56}px;width:112px;height:112px;border-radius:26px;display:flex;align-items:center;justify-content:center;background:${p.bg};color:${t.accent};box-shadow:0 10px 24px ${rgba("#000000", 0.18)}}
.in{position:absolute;left:${crowded ? 54 : 68}px;right:${crowded ? 54 : 68}px;top:${cover + (crowded ? 36 : 78)}px;bottom:${crowded ? 32 : 44}px;display:flex;flex-direction:column;gap:${crowded ? 16 : tight ? 20 : 28}px}
${headCss(spec, t, { width: 816, height: tight ? 112 : 132, max: crowded ? 48 : tight ? 54 : 62 })}
.subheadline{font-size:${crowded ? 24 : 27}px}
.list{flex:1;min-height:0;overflow:hidden;display:flex;flex-direction:column;justify-content:space-evenly;border-top:2px solid ${p.line}}
.item{flex:none;display:flex;align-items:${spec.notes.length ? "flex-start" : "center"};gap:22px}
.num{flex:none;width:44px;height:44px;border-radius:12px;display:flex;align-items:center;justify-content:center;background:${p.tint};color:${t.text};font-weight:800;font-size:24px}
.txt{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px}
.label{font-weight:800;font-size:${crowded ? 28 : tight ? 31 : 37}px;line-height:1.24;letter-spacing:-.01em;color:${t.text}}
.why{font-size:${crowded ? 22 : tight ? 24 : 28}px;line-height:1.32;color:${t.textMuted}}
${calloutCss(t, p.tint, crowded)}`;
  const body = html`<div class="desk"></div><div class="sheet"><div class="cover"><i style="width:360px;height:360px;right:-60px;top:-170px"></i><i style="width:210px;height:210px;right:250px;top:60px"></i></div>${crowded ? "" : html`<div class="icon">${iconSvg(spec.heroIcon, spec.headline, 62, 2)}</div>`}<div class="in">${head(spec)}<div class="list">${spec.nodes.map(
    (label, i) => html`<div class="item"><div class="num">${i + 1}</div><div class="txt"><div class="label">${label}</div>${spec.notes[i] ? html`<div class="why">${spec.notes[i]}</div>` : ""}</div></div>`
  )}</div>${callout(spec)}</div></div>`;
  return { css, body };
}

function todo(spec: ImageSpec, t: ImageTheme) {
  const n = spec.nodes.length;
  const crowded = isCrowded(spec);
  const tight = crowded || n >= 5 || (n === 4 && !!spec.core);
  const p = paper(t);
  const side = p.dark ? mix(t.surface, "#000000", 0.28) : mix(t.text, "#FFFFFF", 0.95);
  const bar = p.dark ? mix(t.surface, "#FFFFFF", 0.14) : mix(t.text, "#FFFFFF", 0.82);
  const css = `
.desk{position:absolute;inset:0;background:${t.accent}}
.win{position:absolute;left:54px;top:64px;right:-40px;bottom:-40px;display:flex;overflow:hidden;border-radius:26px;background:${p.bg};box-shadow:0 34px 80px ${rgba("#000000", 0.34)}}
.side{flex:none;width:212px;padding:40px 30px;display:flex;flex-direction:column;gap:26px;background:${side}}
.side i{height:16px;border-radius:8px;background:${bar}}
.side b{display:block;width:56px;height:56px;margin-bottom:16px;border-radius:16px;background:${t.accent}}
.side .on{height:44px;margin:0 -14px;border-radius:12px;background:${mix(t.accent, side, 0.72)}}
.main{flex:1;min-width:0;display:flex;flex-direction:column;gap:${crowded ? 16 : tight ? 22 : 32}px;padding:${crowded ? "44px 78px 72px 44px" : "62px 96px 88px 58px"}}
${headCss(spec, t, { width: 640, height: crowded ? 112 : tight ? 168 : 190, max: crowded ? 48 : 62 })}
.subheadline{font-size:${crowded ? 24 : 27}px}
.list{flex:1;min-height:0;overflow:hidden;display:flex;flex-direction:column;justify-content:space-evenly}
.item{flex:none;display:flex;align-items:${spec.notes.length ? "flex-start" : "center"};gap:22px}
.box{flex:none;width:42px;height:42px;margin-top:2px;border-radius:11px;display:flex;align-items:center;justify-content:center;background:${t.accent};color:${t.onAccent}}
.txt{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px}
.label{font-weight:800;font-size:${labelPx(spec.nodes, 600, 48, crowded ? 29 : tight ? 33 : 39, 26)}px;line-height:1.22;letter-spacing:-.01em;color:${t.text}}
.why{font-size:${crowded ? 22 : tight ? 24 : 28}px;line-height:1.32;color:${t.textMuted}}
${calloutCss(t, p.tint, crowded)}`;
  const bars = [120, 92, 134, 0, 104, 126, 84, 112];
  const body = html`<div class="desk"></div><div class="win"><div class="side"><b></b>${bars.map((w) => (w ? html`<i style="width:${w}px"></i>` : html`<i class="on"></i>`))}</div><div class="main">${head(spec)}<div class="list">${spec.nodes.map(
    (label, i) => html`<div class="item"><div class="box">${raw(TICK)}</div><div class="txt"><div class="label">${label}</div>${spec.notes[i] ? html`<div class="why">${spec.notes[i]}</div>` : ""}</div></div>`
  )}</div>${callout(spec)}</div></div>`;
  return { css, body };
}

function table(spec: ImageSpec, t: ImageTheme) {
  const n = spec.nodes.length;
  const crowded = isCrowded(spec);
  const p = paper(t);
  const css = `
.page{position:absolute;inset:0;display:flex;flex-direction:column;gap:${crowded ? 24 : 32}px;padding:${crowded ? "54px 60px 46px" : "68px 64px 60px"};background:${p.bg}}
.crumb{flex:none;display:flex;align-items:center;gap:20px;color:${t.accent}}
.crumb i{width:120px;height:14px;border-radius:7px;background:${p.line}}
.crumb i+i{width:190px}
${headCss(spec, t, { width: 950, height: crowded ? 116 : 150, max: crowded ? 54 : 70 })}
.table{flex:1;min-height:0;display:flex;flex-direction:column;border:2px solid ${p.line};border-radius:18px;overflow:hidden}
.row{flex:1 1 0;min-height:0;display:flex}
.row+.row{border-top:2px solid ${p.line}}
.name{flex:${spec.notes.length ? "none;width:424px" : "1;min-width:0"};overflow:hidden;display:flex;align-items:center;gap:20px;padding:0 22px 0 28px;background:${p.tint}}
.name svg{flex:none;color:${t.accent}}
.label{min-width:0;font-weight:800;font-size:${labelPx(spec.nodes, spec.notes.length ? 306 : 820, 86, 36, 25)}px;line-height:1.18;letter-spacing:-.01em;color:${t.text}}
.cell{flex:1;min-width:0;overflow:hidden;display:flex;align-items:center;padding:0 28px;border-left:2px solid ${p.line}}
.why{font-size:${crowded ? 24 : n >= 5 ? 27 : 30}px;line-height:1.32;color:${t.textMuted}}
${calloutCss(t, p.tint, crowded)}`;
  const body = html`<div class="page">${crowded ? "" : html`<div class="crumb">${iconSvg(spec.heroIcon, spec.headline, 46, 2.2)}<i></i><i></i></div>`}${head(spec)}<div class="table">${spec.nodes.map(
    (label, i) => html`<div class="row"><div class="name">${iconSvg(spec.icons[i], label, 40, 2.2)}<div class="label">${label}</div></div>${spec.notes.length ? html`<div class="cell"><div class="why">${spec.notes[i]}</div></div>` : ""}</div>`
  )}</div>${callout(spec)}</div>`;
  return { css, body };
}

const LAYOUTS = [page, todo, table];

export const notesPage: BrowserTemplate = ({ spec, theme }) => LAYOUTS[(spec.variant ?? 0) % LAYOUTS.length](spec, theme);
