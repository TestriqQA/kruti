import { html, raw, type SafeHtml } from "@/lib/render/html";
import { mix, rgba } from "@/lib/render/document";
import { lineHeightFor } from "@/lib/render/type";
import { chips, chipsCss, chipsHeight, head, headCss, headHeight, iconSvg, labelPx, pairPx } from "@/lib/render/parts";
import type { ImageSpec } from "@/lib/image-spec";
import type { ImageTheme } from "@/lib/image-themes";
import type { BrowserTemplate } from "@/lib/render/templates/types";

/**
 * before-after: two sides of one thing (nodes), each named (sideLabels) and
 * explained (notes).
 *
 *   0 halves   - the page split down the middle, an arrow across the split
 *   1 bands    - two full-width bands with a slanted cut, the second in colour
 *   2 switches - a settings panel: the first side switched off, the second on
 *
 * The first side is always the quiet one and the second carries the accent.
 */

interface Side {
  name: string;
  label: string;
  note: string;
  icon: string | undefined;
}

function sidesOf(spec: ImageSpec): [Side, Side] {
  const [a, b] = spec.sideLabels ?? ["Before", "After"];
  return [a, b].map((name, i) => ({ name, label: spec.nodes[i] ?? "", note: spec.notes[i] ?? "", icon: spec.icons[i] })) as [Side, Side];
}

/** The closing line or the chips; a spec never has both. */
function footOf(spec: ImageSpec, width: number): { body: SafeHtml | ""; height: number } {
  if (spec.bodyText) return { body: html`<div class="closing">${spec.bodyText}</div>`, height: Math.ceil((spec.bodyText.length * 30 * 0.56) / width) * 40 };
  return { body: chips(spec.cards), height: chipsHeight(spec.cards, width) };
}

const closingCss = (color: string) => `
.subheadline{text-wrap:balance}
.closing{flex:none;font-weight:600;font-size:30px;line-height:1.32;text-wrap:balance;color:${color}}`;

const ARROW_RIGHT = raw(`<svg viewBox="0 0 24 24" width="66" height="66" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h15M13 5.5 19.5 12 13 18.5"/></svg>`);
const CROSS = raw(`<svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>`);
const TICK = raw(`<svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 12.5 10 18 19.5 7"/></svg>`);

function halves(spec: ImageSpec, t: ImageTheme) {
  const sides = sidesOf(spec);
  const box = { width: 936, height: 160, max: 74 };
  const foot = footOf(spec, 936);
  const top = 62 + headHeight(spec, box) + 44;
  const bottom = foot.height ? foot.height + 80 : 0;
  const height = 1080 - top - bottom;
  // The name, the picture and the gaps; the words get the rest.
  const art = Math.max(110, Math.min(230, Math.round(height * 0.3)));
  const size = pairPx(spec.nodes, spec.notes, { width: 390, height: height - art - 220, label: [60, 30], note: [31, 22], gap: 14 });
  const quiet = mix(t.bg, t.text, t.mode === "dark" ? 0.12 : 0.09);
  const names = labelPx(sides.map((s) => s.name), 380, 44, 32, 24);
  const css = `
.head{position:absolute;left:72px;right:72px;top:62px}
${headCss(spec, t, { ...box, center: true })}
.halves{position:absolute;left:0;right:0;top:${top}px;height:${height}px;display:grid;grid-template-columns:1fr 1fr;grid-template-rows:auto 1fr auto}
.half{grid-row:1/4;min-width:0;overflow:hidden;display:grid;grid-template-rows:subgrid;padding:48px 76px 54px 72px}
.a{grid-column:1;background:${quiet};color:${t.text}}
.b{grid-column:2;padding:48px 60px 54px 88px;background:${t.accent};color:${t.onAccent}}
.name{justify-self:start;padding:10px 24px;border-radius:999px;font-weight:800;font-size:${names}px;line-height:1.2;white-space:nowrap}
.a .name{background:${mix(t.bg, t.text, 0.2)};color:${t.text}}
.b .name{background:${t.onAccent};color:${t.accent}}
.art{align-self:center;height:${art}px}
.a .art{opacity:.45}
.txt{display:flex;flex-direction:column;gap:14px}
.label{font-weight:800;font-size:${size.label}px;line-height:${lineHeightFor(spec.nodes.join(""), 1.1)};letter-spacing:-.025em;text-wrap:balance}
.note{font-size:${size.note}px;line-height:1.32;text-wrap:balance}
.go{grid-row:2;grid-column:1/3;place-self:center;z-index:1;width:116px;height:116px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:${t.bg};color:${t.mode === "dark" ? t.text : t.accent};box-shadow:0 14px 34px -8px rgba(0,0,0,.45)}
.foot{position:absolute;left:72px;right:72px;bottom:40px;display:flex;justify-content:center;text-align:center}
${closingCss(t.text)}
${chipsCss(mix(t.bg, t.accent, 0.14), t.text)}
.foot>div{flex:0 1 auto;justify-content:center}`;
  const body = html`${head(spec)}<div class="halves">${sides.map(
    (s, i) => html`<div class="half ${i === 0 ? "a" : "b"}"><div class="name">${s.name}</div><div class="art">${iconSvg(s.icon, s.label, art, 1.5)}</div><div class="txt"><div class="label">${s.label}</div>${s.note ? html`<div class="note">${s.note}</div>` : ""}</div></div>`
  )}<div class="go">${ARROW_RIGHT}</div></div>${foot.body ? html`<div class="foot">${foot.body}</div>` : ""}`;
  return { css, body };
}

function bands(spec: ImageSpec, t: ImageTheme) {
  const sides = sidesOf(spec);
  const box = { width: 936, height: 150, max: 70 };
  const foot = footOf(spec, 936);
  const top = 58 + headHeight(spec, box) + 36;
  const cut = 64;
  const room = 1080 - top;
  const footRoom = foot.height ? foot.height + 34 : 0;
  // The second band runs to the edge and also carries the foot.
  const first = Math.round((room - footRoom) * 0.46);
  const second = room - first;
  const size = pairPx(spec.nodes, spec.notes, { width: 560, height: first - 60, label: [62, 30], note: [31, 22], gap: 10 });
  const names = labelPx(sides.map((s) => s.name), 288, 74, 62, 26);
  const quiet = mix(t.bg, t.text, t.mode === "dark" ? 0.12 : 0.09);
  const css = `
.head{position:absolute;left:72px;right:72px;top:58px}
${headCss(spec, t, box)}
.band{position:absolute;left:0;right:0;display:flex;flex-direction:column;justify-content:center}
.a{top:${top}px;height:${first + cut}px;padding:0 72px ${cut}px;background:${quiet};color:${t.text}}
.b{top:${top + first}px;height:${second}px;padding:${cut - 6}px 72px ${foot.height ? 38 : 26}px;gap:26px;background:${t.accent};color:${t.onAccent};clip-path:polygon(0 ${cut}px,100% 0,100% 100%,0 100%)}
.row{display:flex;align-items:center;gap:40px}
.side{flex:none;width:300px;display:flex;flex-direction:column;gap:20px}
.name{font-weight:800;font-size:${names}px;line-height:1.16;letter-spacing:-.03em;white-space:nowrap}
.art{height:104px}
.a .art{opacity:.45}
.txt{flex:1;min-width:0;display:flex;flex-direction:column;gap:10px;padding-left:40px;border-left:5px solid ${rgba(t.text, 0.28)}}
.b .txt{border-color:${rgba(t.onAccent, 0.5)}}
.label{font-weight:800;font-size:${size.label}px;line-height:${lineHeightFor(spec.nodes.join(""), 1.1)};letter-spacing:-.025em;text-wrap:balance}
.note{font-size:${size.note}px;line-height:1.32;text-wrap:balance}
${closingCss(t.onAccent)}
${chipsCss(t.onAccent, t.accent)}`;
  const row = (s: Side) =>
    html`<div class="row"><div class="side"><div class="name">${s.name}</div><div class="art">${iconSvg(s.icon, s.label, 104, 1.6)}</div></div><div class="txt"><div class="label">${s.label}</div>${s.note ? html`<div class="note">${s.note}</div>` : ""}</div></div>`;
  const body = html`${head(spec)}<div class="band a">${row(sides[0])}</div><div class="band b">${row(sides[1])}${foot.body}</div>`;
  return { css, body };
}

function switches(spec: ImageSpec, t: ImageTheme) {
  const sides = sidesOf(spec);
  const dark = t.mode === "dark";
  const page = dark ? mix(t.bg, t.accent, 0.1) : mix(t.bg, t.accent, 0.16);
  const panel = dark ? t.surface : "#FFFFFF";
  const box = { width: 936, height: 150, max: 72 };
  const foot = footOf(spec, 936);
  const height = Math.floor((1080 - 60 - headHeight(spec, box) - 40 - (foot.height ? foot.height + 34 : 0) - 56 - 28) / 2);
  const size = pairPx(spec.nodes, spec.notes, { width: 560, height: height - 150, label: [56, 30], note: [30, 22], gap: 10 });
  const names = labelPx(sides.map((s) => s.name), 500, 42, 32, 24);
  const css = `
.page{position:absolute;inset:0;display:flex;flex-direction:column;justify-content:space-between;padding:60px 72px 56px;background:${page}}
${headCss(spec, t, { ...box, muted: mix(t.textMuted, t.text, 0.5) })}
.rows{flex:none;display:flex;flex-direction:column;gap:28px}
.row{position:relative;height:${height}px;overflow:hidden;display:flex;align-items:center;justify-content:space-between;gap:40px;padding:34px 48px;border-radius:40px}
.a{background:${mix(page, panel, 0.45)};border:3px dashed ${mix(page, t.text, 0.34)}}
.b{background:${panel};border:5px solid ${t.accent};box-shadow:0 30px 60px -26px rgba(0,0,0,.5)}
.txt{flex:1;min-width:0;display:flex;flex-direction:column;gap:10px}
.name{display:flex;align-items:center;gap:14px;padding-bottom:6px;color:${dark ? t.text : mix(t.textMuted, t.text, 0.5)}}
.name div{font-weight:800;font-size:${names}px;line-height:1.2;white-space:nowrap}
.b .name{color:${t.accent}}
.name i{flex:none;width:38px;height:38px;padding:7px;border-radius:50%;background:${mix(page, t.text, 0.2)};color:${t.text}}
.b .name i{background:${t.accent};color:${t.onAccent}}
.name i svg{display:block}
.label{font-weight:800;font-size:${size.label}px;line-height:${lineHeightFor(spec.nodes.join(""), 1.12)};letter-spacing:-.025em;text-wrap:balance;color:${t.text}}
.note{font-size:${size.note}px;line-height:1.32;text-wrap:balance;color:${mix(t.textMuted, t.text, 0.4)}}
.toggle{flex:none;position:relative;width:212px;height:118px;border-radius:999px;background:${mix(page, t.text, 0.24)};box-shadow:inset 0 5px 12px rgba(0,0,0,.18)}
.knob{position:absolute;top:10px;left:10px;width:98px;height:98px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:#FFFFFF;color:#6B7280;box-shadow:0 8px 18px rgba(0,0,0,.3)}
.b .toggle{background:${t.accent}}
.b .knob{left:104px;color:${dark ? "#111827" : t.accent}}
${closingCss(t.text)}
${chipsCss(mix(page, t.accent, 0.2), t.text)}`;
  const body = html`<div class="page">${head(spec)}<div class="rows">${sides.map(
    (s, i) => html`<div class="row ${i === 0 ? "a" : "b"}"><div class="txt"><div class="name"><i>${i === 0 ? CROSS : TICK}</i><div>${s.name}</div></div><div class="label">${s.label}</div>${s.note ? html`<div class="note">${s.note}</div>` : ""}</div><div class="toggle"><div class="knob">${iconSvg(s.icon, s.label, 54, 2)}</div></div></div>`
  )}</div>${foot.body}</div>`;
  return { css, body };
}

const LAYOUTS = [halves, bands, switches];

export const comparison: BrowserTemplate = ({ spec, theme }) => LAYOUTS[(spec.variant ?? 0) % LAYOUTS.length](spec, theme);
