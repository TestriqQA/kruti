import { html, raw, type SafeHtml } from "@/lib/render/html";
import { mix, rgba } from "@/lib/render/document";
import { head, headCss, iconSvg, labelPx } from "@/lib/render/parts";
import { isMatrix, type ImageSpec } from "@/lib/image-spec";
import type { ImageTheme } from "@/lib/image-themes";
import type { BrowserTemplate } from "@/lib/render/templates/types";

/**
 * venn-matrix: two diagrams in one style, told apart by the spec (isMatrix).
 *
 *   Venn (2-3 nodes + core)            2x2 (4 nodes + axes)
 *   0 circles - tinted, overlapping    0 cards  - four cards on a cross
 *   1 rings   - outlines on a dark     1 panels - four full-width colour fields
 *               or solid field
 *   2 sum     - A + B = core           2 plot   - arrows and icons on a plain page
 *
 * Words over a drawn circle sit on a patch of that circle's own flat colour:
 * the shapes are SVG, which the verifier cannot see behind text.
 */

// ─── Venn ────────────────────────────────────────────────────────────────────

interface Circle {
  x: number;
  y: number;
  r: number;
  /** Where its words go: centre and width, clear of the other circles. */
  tx: number;
  ty: number;
  tw: number;
}

const TWO: Circle[] = [
  { x: 368, y: 672, r: 306, tx: 238, ty: 672, tw: 276 },
  { x: 712, y: 672, r: 306, tx: 842, ty: 672, tw: 276 },
];
const THREE: Circle[] = [
  { x: 540, y: 530, r: 230, tx: 540, ty: 420, tw: 300 },
  { x: 402, y: 776, r: 230, tx: 330, ty: 860, tw: 226 },
  { x: 678, y: 776, r: 230, tx: 750, ty: 860, tw: 226 },
];
/** Centre of the overlap, and how wide its label may be. */
const CORE = { 2: { x: 540, y: 672, w: 290 }, 3: { x: 540, y: 694, w: 290 } } as const;

function coreLabel(spec: ImageSpec, bg: string, fg: string, padX: number, shape: string): { css: string; body: SafeHtml } {
  const at = CORE[spec.nodes.length === 2 ? 2 : 3];
  const size = labelPx([spec.core ?? ""], at.w - 2 * padX, 96, 38, 20);
  return {
    css: `.core{position:absolute;left:${at.x}px;top:${at.y}px;width:max-content;max-width:${at.w}px;transform:translate(-50%,-50%);padding:19px ${padX}px;text-align:center;text-wrap:balance;
  font-weight:800;font-size:${size}px;line-height:1.14;letter-spacing:-.01em;background:${bg};color:${fg};${shape}}`,
    body: html`<div class="core">${spec.core}</div>`,
  };
}

function circleWords(spec: ImageSpec, circles: Circle[], paint: (i: number) => { bg: string; fg: string; soft: string }): { css: string; body: SafeHtml } {
  const size = labelPx(spec.nodes, Math.min(...circles.map((c) => c.tw)), circles.length === 2 ? 180 : 110, circles.length === 2 ? 46 : 38, 24);
  return {
    css: `.in{position:absolute;transform:translate(-50%,-50%);text-align:center;display:flex;flex-direction:column;gap:14px}
.label{font-weight:800;font-size:${size}px;line-height:1.14;letter-spacing:-.015em;text-wrap:balance}
.why{font-size:26px;line-height:1.36}`,
    body: html`${spec.nodes.map((label, i) => {
      const c = circles[i];
      const p = paint(i);
      return html`<div class="in" style="left:${c.tx}px;top:${c.ty}px;width:${c.tw}px;background:${p.bg}"><div class="label" style="color:${p.fg}">${label}</div>${
        spec.notes[i] ? html`<div class="why" style="color:${p.soft}">${spec.notes[i]}</div>` : ""
      }</div>`;
    })}`,
  };
}

function vennPage(spec: ImageSpec, t: ImageTheme, svg: SafeHtml, words: { css: string; body: SafeHtml }, core: { css: string; body: SafeHtml }, page: { bg: string; text: string; muted: string }) {
  return {
    css: `
.field{position:absolute;inset:0;background:${page.bg}}
.field>svg{position:absolute;inset:0}
.page{position:absolute;left:70px;right:70px;top:${spec.nodes.length === 2 ? 76 : 56}px}
${headCss(spec, t, { width: 940, height: spec.nodes.length === 2 ? 180 : 126, max: spec.nodes.length === 2 ? 78 : 62, color: page.text, muted: page.muted, center: true })}
${words.css}
${core.css}`,
    body: html`<div class="field">${svg}<div class="page">${head(spec)}</div>${words.body}${core.body}</div>`,
  };
}

function circles(spec: ImageSpec, t: ImageTheme) {
  const set = spec.nodes.length === 2 ? TWO : THREE;
  const dark = t.mode === "dark";
  const fills = dark
    ? [mix(t.surface, t.accent, 0.1), mix(t.surface, "#FFFFFF", 0.12), mix(t.surface, t.accent, 0.26)]
    : [mix(t.accent, "#FFFFFF", 0.82), mix(t.text, "#FFFFFF", 0.86), mix(t.accent, "#FFFFFF", 0.68)];
  const lens = mix(t.accent, t.bg, 0.35);
  // The overlap is drawn by clipping one circle with the next, so it is a flat
  // colour of its own rather than two see-through layers.
  const svg = html`<svg width="1080" height="1080" viewBox="0 0 1080 1080"><defs>${set.map((c, i) => html`<clipPath id="c${i}"><circle cx="${c.x}" cy="${c.y}" r="${c.r}"/></clipPath>`)}</defs>
${set.map((c, i) => html`<circle cx="${c.x}" cy="${c.y}" r="${c.r}" fill="${fills[i]}"/>`)}
${set.map((_, i) => set.slice(i + 1).map((d) => html`<circle cx="${d.x}" cy="${d.y}" r="${d.r}" fill="${lens}" opacity="${set.length === 2 ? 1 : 0.5}" clip-path="url(#c${i})"/>`))}
${set.length === 3 ? html`<g clip-path="url(#c0)"><g clip-path="url(#c1)"><circle cx="${set[2].x}" cy="${set[2].y}" r="${set[2].r}" fill="${t.accent}"/></g></g>` : ""}
${set.map((c) => html`<circle cx="${c.x}" cy="${c.y}" r="${c.r}" fill="none" stroke="${t.bg}" stroke-width="6"/>`)}</svg>`;
  const ink = dark ? t.text : mix(t.text, "#000000", 0.2);
  const words = circleWords(spec, set, (i) => ({ bg: fills[i], fg: ink, soft: dark ? mix(t.text, t.surface, 0.12) : mix(t.text, "#000000", 0.05) }));
  const core = coreLabel(spec, t.accent, t.onAccent, 24, `border-radius:20px;box-shadow:0 14px 30px ${rgba("#000000", dark ? 0.4 : 0.2)}`);
  return vennPage(spec, t, svg, words, core, { bg: t.bg, text: t.text, muted: t.textMuted });
}

function rings(spec: ImageSpec, t: ImageTheme) {
  const set = spec.nodes.length === 2 ? TWO : THREE;
  const bg = t.accent;
  const line = t.onAccent;
  const svg = html`<svg width="1080" height="1080" viewBox="0 0 1080 1080" fill="none" stroke="${line}">
${set.map((c) => html`<circle cx="${c.x}" cy="${c.y}" r="${c.r}" stroke-width="5"/><circle cx="${c.x}" cy="${c.y}" r="${c.r - 16}" stroke-width="2" stroke-dasharray="3 13" stroke-linecap="round" opacity=".55"/>`)}</svg>`;
  const words = circleWords(spec, set, () => ({ bg: "transparent", fg: line, soft: line }));
  const core = coreLabel(spec, line, bg, 34, "border-radius:999px");
  return vennPage(spec, t, svg, words, core, { bg, text: line, muted: line });
}

function sum(spec: ImageSpec, t: ImageTheme) {
  const n = spec.nodes.length;
  const size = labelPx(spec.nodes, 640, 60, 50, 30);
  const css = `
.page{position:absolute;inset:0;display:flex;flex-direction:column;padding:74px 70px 0}
${headCss(spec, t, { width: 940, height: 176 })}
.rows{flex:1;min-height:0;display:flex;flex-direction:column;justify-content:center;gap:${n === 2 ? 30 : 22}px;padding:20px 0}
.row{flex:none;display:flex;align-items:center;gap:34px}
.sign{flex:none;width:${n === 2 ? 108 : 92}px;height:${n === 2 ? 108 : 92}px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:${mix(t.accent, t.bg, 0.82)};color:${t.accent}}
.box{flex:1;min-width:0;display:flex;flex-direction:column;gap:8px;padding:${n === 2 ? 30 : 26}px 36px;border-radius:26px;background:${t.surface};border:1.5px solid ${t.border}}
.label{font-weight:800;font-size:${size}px;line-height:1.16;letter-spacing:-.02em;color:${t.text}}
.why{font-size:28px;line-height:1.34;color:${t.textMuted}}
.total{flex:none;display:flex;align-items:center;gap:38px;margin:0 -70px;padding:${n === 2 ? 50 : 42}px 70px;background:${t.accent};color:${t.onAccent}}
.eq{flex:none;width:100px;display:flex;flex-direction:column;gap:18px}
.eq i{height:14px;border-radius:7px;background:${t.onAccent}}
.core{flex:1;min-width:0;font-weight:800;font-size:${labelPx([spec.core ?? ""], 780, 150, 84, 44)}px;line-height:1.08;letter-spacing:-.03em;color:${t.onAccent}}`;
  const plus = (i: number) => (i === 0 ? iconSvg(spec.icons[0], spec.nodes[0], 50, 2.2) : raw(PLUS));
  const body = html`<div class="page">${head(spec)}<div class="rows">${spec.nodes.map(
    (label, i) => html`<div class="row"><div class="sign">${plus(i)}</div><div class="box"><div class="label">${label}</div>${spec.notes[i] ? html`<div class="why">${spec.notes[i]}</div>` : ""}</div></div>`
  )}</div><div class="total"><div class="eq"><i></i><i></i></div><div class="core">${spec.core}</div></div></div>`;
  return { css, body };
}

const PLUS = '<svg viewBox="0 0 24 24" width="56" height="56" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M12 4v16M4 12h16"/></svg>';

// ─── 2x2 ─────────────────────────────────────────────────────────────────────

const RIGHT = '<svg viewBox="0 0 44 24" width="52" height="28" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12h36M30 4l9 8-9 8"/></svg>';
const UP = '<svg viewBox="0 0 24 44" width="26" height="48" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M12 41V5M4 14l8-9 8 9"/></svg>';

/** The quadrant the post points at, -1 when it names none: then all four look alike. */
function keyQuadrant(spec: ImageSpec): number {
  return spec.core ? spec.nodes.indexOf(spec.core) : -1;
}

/** The four quadrants' words, sized together. */
function quads(spec: ImageSpec, width: number, max: number): { label: number; why: number } {
  return { label: labelPx(spec.nodes, width, max * 2.4, max, 28), why: 27 };
}

function cards(spec: ImageSpec, t: ImageTheme) {
  const q = quads(spec, 360, 46);
  const key = keyQuadrant(spec);
  const dark = t.mode === "dark";
  const css = `
.page{position:absolute;inset:0;display:flex;flex-direction:column;gap:26px;padding:66px 70px 54px}
${headCss(spec, t, { width: 940, height: 130, max: 70 })}
.axis{flex:none;display:flex;align-items:center;gap:14px;font-weight:800;font-size:28px;line-height:1.2;color:${t.accent}}
.grid{flex:1;min-height:0;display:grid;grid-template-columns:1fr 1fr;grid-template-rows:1fr 1fr;gap:18px;padding:0 0 0 22px;border-left:5px solid ${t.accent}}
.wrap{flex:1;min-height:0;display:flex;flex-direction:column}
.floor{flex:none;height:5px;margin-top:22px;background:${t.accent};border-radius:0 3px 3px 0}
.q{min-height:0;overflow:hidden;display:flex;flex-direction:column;justify-content:center;gap:12px;padding:20px 34px;border-radius:24px;background:${t.surface};border:1.5px solid ${t.border};color:${t.text}}
.q>*{flex:none}
.q.best{background:${t.accent};border-color:${t.accent};color:${t.onAccent};box-shadow:0 20px 40px ${rgba(dark ? "#000000" : t.accent, 0.3)}}
.label{font-weight:800;font-size:${q.label}px;line-height:1.12;letter-spacing:-.02em}
.why{font-size:${q.why}px;line-height:1.34}
.ic{height:46px}
.x{justify-content:flex-end}`;
  const [x, y] = spec.axes ?? ["", ""];
  const body = html`<div class="page">${head(spec)}<div class="axis">${raw(UP)}<span>${y}</span></div><div class="wrap"><div class="grid">${spec.nodes.map(
    (label, i) => html`<div class="${i === key ? "q best" : "q"}"><div class="ic">${iconSvg(spec.icons[i], label, 46)}</div><div class="label">${label}</div>${spec.notes[i] ? html`<div class="why">${spec.notes[i]}</div>` : ""}</div>`
  )}</div><div class="floor"></div></div><div class="axis x"><span>${x}</span>${raw(RIGHT)}</div></div>`;
  return { css, body };
}

function panels(spec: ImageSpec, t: ImageTheme) {
  const q = quads(spec, 430, 52);
  const key = keyQuadrant(spec);
  const dark = t.mode === "dark";
  // Two tones, chequered, so the four fields stay apart on a dark page too.
  const tones = dark ? [mix(t.surface, "#FFFFFF", 0.1), t.surface] : [mix(t.accent, "#FFFFFF", 0.82), mix(t.accent, "#FFFFFF", 0.92)];
  const fill = (i: number) => (i === key ? t.accent : tones[i === 0 || i === 3 ? 0 : 1]);
  const css = `
.top{position:absolute;left:0;right:0;top:0;height:286px;display:flex;flex-direction:column;justify-content:center;padding:0 60px}
${headCss(spec, t, { width: 960, height: 142, max: 72 })}
.q{position:absolute;width:540px;height:366px;overflow:hidden;display:flex;flex-direction:column;justify-content:center;gap:14px;padding:44px 50px}
.q>*{flex:none}
.label{font-weight:800;font-size:${q.label}px;line-height:1.1;letter-spacing:-.025em}
.why{font-size:28px;line-height:1.34}
.tag{position:absolute;display:flex;align-items:center;gap:12px;padding:10px 24px;border-radius:99px;background:${t.text};color:${t.bg};font-weight:800;font-size:25px;line-height:1.3}
.y{left:540px;top:286px;transform:translate(-50%,-50%)}
.x{right:28px;top:652px;transform:translateY(-50%)}
.up{display:flex;height:30px}.up svg,.rt svg{height:28px;width:auto}.rt{display:flex}`;
  const [x, y] = spec.axes ?? ["", ""];
  const body = html`<div class="top">${head(spec)}</div>${spec.nodes.map(
    (label, i) => html`<div class="q" style="left:${(i % 2) * 540}px;top:${286 + Math.floor(i / 2) * 366}px;height:${i < 2 ? 366 : 428}px;background:${fill(i)};color:${i === key ? t.onAccent : t.text}"><div class="label">${label}</div>${spec.notes[i] ? html`<div class="why">${spec.notes[i]}</div>` : ""}</div>`
  )}<div class="tag y"><span class="up">${raw(UP)}</span><span>${y}</span></div><div class="tag x"><span>${x}</span><span class="rt">${raw(RIGHT)}</span></div>`;
  return { css, body };
}

function plot(spec: ImageSpec, t: ImageTheme) {
  const q = quads(spec, 350, 44);
  const key = keyQuadrant(spec);
  const css = `
.page{position:absolute;left:70px;right:70px;top:64px}
${headCss(spec, t, { width: 940, height: 126, max: 66, center: true })}
.lines{position:absolute;inset:0;color:${t.text}}
.q{position:absolute;width:404px;height:290px;overflow:hidden;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;text-align:center}
.q>*{flex:none}
.dot{width:92px;height:92px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:${mix(t.accent, t.bg, 0.84)};color:${t.accent}}
.dot.best{background:${t.accent};color:${t.onAccent}}
.label{font-weight:800;font-size:${q.label}px;line-height:1.12;letter-spacing:-.02em;color:${t.text}}
.why{max-width:372px;font-size:25px;line-height:1.32;color:${t.textMuted}}
.ax{position:absolute;font-weight:800;font-size:27px;line-height:1.2;color:${t.accent}}
.y{left:568px;top:302px}
.x{right:70px;top:${CROSS + 16}px}`;
  const [x, y] = spec.axes ?? ["", ""];
  const lines = `<svg width="1080" height="1080" viewBox="0 0 1080 1080" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M540 1030V306M528 322l12-18 12 18M70 ${CROSS}h940M994 ${CROSS - 12}l18 12-18 12"/></svg>`;
  const body = html`<div class="lines">${raw(lines)}</div><div class="page">${head(spec)}</div>${spec.nodes.map(
    (label, i) => html`<div class="q" style="left:${i % 2 ? 574 : 102}px;top:${i < 2 ? 352 : 722}px"><div class="${i === key ? "dot best" : "dot"}">${iconSvg(spec.icons[i], label, 46)}</div><div class="label">${label}</div>${spec.notes[i] ? html`<div class="why">${spec.notes[i]}</div>` : ""}</div>`
  )}<div class="ax y">${y}</div><div class="ax x">${x}</div>`;
  return { css, body };
}
const CROSS = 664;

const VENN = [circles, rings, sum];
const MATRIX = [cards, panels, plot];

export const vennMatrix: BrowserTemplate = ({ spec, theme }) => {
  const set = isMatrix(spec) ? MATRIX : VENN;
  return set[(spec.variant ?? 0) % set.length](spec, theme);
};
