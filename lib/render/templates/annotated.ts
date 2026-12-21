import { html, raw } from "@/lib/render/html";
import { FONT_STACK, HAND_STACK, SERIF_STACK, initialsOf, mix, rgba } from "@/lib/render/document";
import { fitText, lineHeightFor } from "@/lib/render/type";
import { head, marked } from "@/lib/render/parts";
import type { ImageSpec } from "@/lib/image-spec";
import type { ImageTheme } from "@/lib/image-themes";
import type { BrowserTemplate, BrowserTemplateInput } from "@/lib/render/templates/types";

/**
 * annotated-page: the author's own sentences (passage), phrases marked and
 * notes beside them.
 *
 *   0 marker   - a printed page, highlighter and red pen
 *   1 review   - a document with comment cards in the margin
 *   2 footnote - large type with numbered marks, the notes at the foot
 *
 * Each sentence is a paragraph of its own and, where notes sit beside the
 * text, shares a row with its note: a note can never drift from its words.
 */

const INK = "#1C1917";
const PEN = "#B3261E";
const HIGHLIGHT = "#FFE27A";
const HOOK =
  '<svg viewBox="0 0 40 24" width="40" height="24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M37 5C27 3 14 6 4 14M12 5l-8 9 11 5"/></svg>';

interface PassageBox {
  width: number;
  height: number;
  gap: number;
  /** Average letter width of the face, in em. */
  em: number;
  lineHeight: number;
  max: number;
  min: number;
}

/** Without a single note the margin is empty paper, so the text takes it. */
const hasNotes = (spec: ImageSpec) => (spec.passage ?? []).some((p) => p.note);

/** The largest size at which all the sentences, `gap` apart, fit the box. */
function passagePx(spec: ImageSpec, o: PassageBox): number {
  const texts = (spec.passage ?? []).map((p) => p.text);
  for (let px = o.max; px > o.min; px--) {
    const lines = texts.reduce((n, x) => n + Math.ceil((Array.from(x).length * o.em * px * 1.05) / o.width), 0);
    if (lines * px * o.lineHeight + o.gap * (texts.length - 1) <= o.height) return px;
  }
  return o.min;
}

function titleCss(spec: ImageSpec, o: { width: number; height: number; max: number; color: string; muted: string; family: string }): string {
  const lh = lineHeightFor(spec.headline, 1.08);
  return `
.head{flex:none;display:flex;flex-direction:column;gap:12px}
.headline{font-family:${o.family};font-weight:800;font-size:${fitText(spec.headline, { width: o.family === SERIF_STACK ? o.width / 1.07 : o.width, height: o.height, min: 38, max: o.max, lineHeight: lh, letterSpacingEm: -0.02 }).size}px;line-height:${lh};letter-spacing:-.02em;text-wrap:balance;color:${o.color}}
.subheadline{font-size:27px;line-height:1.35;color:${o.muted}}`;
}

function marker(spec: ImageSpec, t: ImageTheme) {
  const wide = !hasNotes(spec);
  const px = passagePx(spec, { width: wide ? 810 : 570, height: 640, gap: 24, em: 0.45, lineHeight: 1.36, max: 42, min: 27 });
  const css = `
.desk{position:absolute;inset:0;background:${t.mode === "dark" ? t.bg : mix(t.accent, t.bg, 0.45)}}
.sheet{position:absolute;left:64px;right:64px;top:54px;bottom:0;display:flex;flex-direction:column;gap:26px;padding:56px 0 36px 62px;background:#FFFDF8;border-radius:6px 6px 0 0;box-shadow:0 30px 70px rgba(0,0,0,.32)}
${titleCss(spec, { width: 820, height: 140, max: 60, color: INK, muted: "#57534E", family: SERIF_STACK })}
.head{padding-right:62px}
.rule{flex:none;height:3px;width:120px;background:${INK}}
.list{flex:1;min-height:0;overflow:hidden;margin-left:-10px;padding-left:10px;display:flex;flex-direction:column;justify-content:space-evenly}
.row{flex:none;display:flex;align-items:center;gap:22px;padding-right:34px}
.text{flex:none;width:${wide ? 820 : 578}px;font-family:${SERIF_STACK};font-weight:400;font-size:${px}px;line-height:1.36;color:${INK}}
.mark{background:${HIGHLIGHT};color:${INK};font-weight:600;padding:.06em .1em 0;margin:0 -.1em;box-decoration-break:clone;-webkit-box-decoration-break:clone}
.margin{flex:1;min-width:0;display:flex;align-items:flex-start;gap:10px;color:${PEN}}
.margin svg{flex:none;margin-top:6px}
.note{font-family:${HAND_STACK};font-weight:700;font-size:28px;line-height:1.18;color:${PEN}}`;
  const body = html`<div class="desk"></div><div class="sheet">${head(spec)}<div class="rule"></div><div class="list">${(spec.passage ?? []).map(
    (p) => html`<div class="row"><div class="text">${marked(p.text, p.mark)}</div>${p.note ? html`<div class="margin">${raw(HOOK)}<div class="note">${p.note}</div></div>` : ""}</div>`
  )}</div></div>`;
  return { css, body };
}

function review(spec: ImageSpec, t: ImageTheme, author: BrowserTemplateInput["author"]) {
  const wide = !hasNotes(spec);
  const px = passagePx(spec, { width: wide ? 930 : 560, height: 690, gap: 26, em: 0.53, lineHeight: 1.42, max: 38, min: 25 });
  const dark = t.mode === "dark";
  const page = dark ? t.surface : "#FFFFFF";
  const name = (author?.name ?? "").trim();
  const css = `
.bar{position:absolute;left:0;right:0;top:0;height:74px;display:flex;align-items:center;gap:16px;padding:0 56px;background:${mix(page, t.text, 0.06)};border-bottom:2px solid ${t.border}}
.bar i{height:13px;border-radius:7px;background:${mix(page, t.text, 0.2)}}
.bar i:first-child{width:34px;height:34px;border-radius:9px;background:${t.accent}}
.doc{position:absolute;left:0;right:0;top:74px;bottom:0;display:flex;flex-direction:column;gap:26px;padding:50px 44px 44px 60px;background:${page}}
${titleCss(spec, { width: 900, height: 130, max: 60, color: t.text, muted: t.textMuted, family: FONT_STACK })}
.list{flex:1;min-height:0;overflow:hidden;display:flex;flex-direction:column;justify-content:space-evenly;margin:0 -12px;padding:0 12px}
.row{flex:none;display:flex;align-items:center;gap:36px}
.text{flex:none;width:${wide ? 950 : 572}px;font-size:${px}px;line-height:1.42;color:${t.text}}
.mark{background:${mix(page, t.accent, dark ? 0.3 : 0.2)};font-weight:600;color:${t.text};border-bottom:4px solid ${t.accent};box-decoration-break:clone;-webkit-box-decoration-break:clone}
.card{flex:1;min-width:0;display:flex;align-items:flex-start;gap:14px;padding:18px 18px 18px 16px;border-radius:16px;background:${dark ? mix(page, "#FFFFFF", 0.07) : "#FFFFFF"};border:1.5px solid ${t.border};border-left:6px solid ${t.accent};box-shadow:0 10px 24px -10px ${rgba("#000000", dark ? 0.6 : 0.25)}}
.face{flex:none;width:42px;height:42px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:${t.accent};color:${t.onAccent};font-weight:800;font-size:17px}
.note{flex:1;min-width:0;font-weight:600;font-size:25px;line-height:1.28;color:${t.text}}`;
  const body = html`<div class="bar"><i></i><i style="width:150px"></i><i style="width:90px"></i><i style="width:120px"></i></div><div class="doc">${head(spec)}<div class="list">${(spec.passage ?? []).map(
    (p) => html`<div class="row"><div class="text">${marked(p.text, p.mark)}</div>${p.note ? html`<div class="card">${name ? html`<div class="face">${initialsOf(name)}</div>` : ""}<div class="note">${p.note}</div></div>` : ""}</div>`
  )}</div></div>`;
  return { css, body };
}

function footnote(spec: ImageSpec, t: ImageTheme) {
  const passage = spec.passage ?? [];
  const notes = passage.filter((p) => p.note).map((p) => p.note);
  const foot = notes.length === 0 ? 0 : notes.length > 2 ? 200 : 130;
  const px = passagePx(spec, { width: 900, height: 780 - foot - (spec.subheadline ? 48 : 0), gap: 24, em: 0.45, lineHeight: 1.34, max: 54, min: 30 });
  const css = `
.page{position:absolute;inset:0;display:flex;flex-direction:column;gap:28px;padding:62px 70px ${notes.length > 0 ? 0 : 50}px}
${titleCss(spec, { width: 940, height: 124, max: 58, color: t.text, muted: t.textMuted, family: FONT_STACK })}
.list{flex:1;min-height:0;overflow:hidden;margin:0 -10px;padding:0 10px;display:flex;flex-direction:column;justify-content:space-evenly}
.text{flex:none;font-family:${SERIF_STACK};font-weight:400;font-size:${px}px;line-height:1.34;color:${t.text}}
.mark{background:${t.accent};color:${t.onAccent};font-weight:600;padding:.08em .12em 0;margin:0 -.04em;box-decoration-break:clone;-webkit-box-decoration-break:clone}
.num{display:inline-flex;align-items:center;justify-content:center;width:38px;height:38px;border-radius:50%;background:${t.text};color:${t.bg};font-weight:800;font-size:21px;line-height:1;font-family:${FONT_STACK}}
.text .num{vertical-align:.14em}
.foot{flex:none;margin:0 -70px;padding:26px 70px 34px;display:grid;grid-template-columns:repeat(${notes.length === 1 ? 1 : 2},1fr);gap:16px 36px;background:${mix(t.bg, t.text, 0.08)}}
.item{display:flex;align-items:center;gap:16px}
.item .num{flex:none}
.note{font-weight:600;font-size:27px;line-height:1.26;color:${t.text}}`;
  let k = 0;
  const body = html`<div class="page">${head(spec)}<div class="list">${passage.map(
    (p) => html`<div class="text">${marked(p.text, p.mark)}${p.note ? html`\u00a0<b class="num">${++k}</b>` : ""}</div>`
  )}</div>${notes.length > 0 ? html`<div class="foot">${notes.map((note, i) => html`<div class="item"><b class="num">${i + 1}</b><div class="note">${note}</div></div>`)}</div>` : ""}</div>`;
  return { css, body };
}

const LAYOUTS = [marker, review, footnote];

export const annotatedPage: BrowserTemplate = ({ spec, theme, author }) => LAYOUTS[(spec.variant ?? 0) % LAYOUTS.length](spec, theme, author);
