import { html } from "@/lib/render/html";
import { HAND_STACK, mix, rgba } from "@/lib/render/document";
import { fitText } from "@/lib/render/type";
import { chips, chipsCss, chipsHeight, iconSvg, labelPx, noise } from "@/lib/render/parts";
import type { ImageSpec } from "@/lib/image-spec";
import type { ImageTheme } from "@/lib/image-themes";
import type { BrowserTemplate } from "@/lib/render/templates/types";

/**
 * mind-map: one idea (headline) and the 2 to 5 ideas around it (nodes).
 *
 *   0 radial     - a hub in the middle, branches that thin out to cards
 *   1 tree       - the idea at the left, branches fanning out to the right
 *   2 whiteboard - the same map drawn by hand in marker pens
 *
 * Positions are worked out here, because a branch has to end where its idea
 * is. Cards have fixed boxes and clip, so text can never run over a branch.
 */

type Point = [x: number, y: number];

const HUB_R = 180;

/** Centres of the ideas round a hub at (540, cy), spread over `height`. */
function around(n: number, cy: number, height: number): Point[] {
  const [l, r] = [204, 876];
  const up = Math.min(330, cy - 82 - 44);
  const down = Math.min(330, height - cy - 82 - 12);
  switch (n) {
    case 2:
      return [[l, cy - up], [r, cy + down]];
    case 3:
      return [[540, cy - up], [l, cy + down], [r, cy + down]];
    case 4:
      return [[l, cy - up], [r, cy - up], [l, cy + down], [r, cy + down]];
    default:
      return [[540, cy - up], [l, cy - up + 128], [r, cy - up + 128], [l, cy + down], [r, cy + down]];
  }
}

/** Space under the map for the supporting line and the chips. */
function footHeight(spec: ImageSpec): number {
  const line = spec.subheadline ? (spec.subheadline.length > 62 ? 92 : 54) : 0;
  const rows = spec.cards.length > 0 ? chipsHeight(spec.cards, 936) + 24 : 0;
  return line + rows + (line || rows ? 56 : 30);
}

/** The hub sits lower when an idea hangs above it. */
function hubY(n: number, height: number): number {
  return Math.round(height / 2 + (n === 3 || n >= 5 ? 30 : 0));
}

/** A filled branch from `a` to `b`, `wa` wide at its start and `wb` at its end. */
function branch(a: Point, b: Point, bend: Point, wa: number, wb: number): string {
  const side = (from: Point, to: Point, w: number): Point => {
    const d = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
    return [(-(to[1] - from[1]) / d) * (w / 2), ((to[0] - from[0]) / d) * (w / 2)];
  };
  const [sa, sb, sm] = [side(a, bend, wa), side(bend, b, wb), side(a, b, (wa + wb) / 2)];
  const p = (q: Point, s: Point, k: number) => `${(q[0] + s[0] * k).toFixed(1)} ${(q[1] + s[1] * k).toFixed(1)}`;
  return `M${p(a, sa, 1)}Q${p(bend, sm, 1)} ${p(b, sb, 1)}L${p(b, sb, -1)}Q${p(bend, sm, -1)} ${p(a, sa, -1)}z`;
}

/** The bend that makes a branch leave the hub sideways and arrive from above or below. */
const bendOf = (cy: number, [x, y]: Point): Point => (x === 540 ? [540, (cy + y) / 2] : [x, cy + (y - cy) * 0.12]);

function foot(spec: ImageSpec) {
  return spec.subheadline || spec.cards.length > 0
    ? html`<div class="foot">${spec.subheadline ? html`<div class="subheadline">${spec.subheadline}</div>` : ""}${chips(spec.cards)}</div>`
    : "";
}

const FOOT_CSS = `
.foot{position:absolute;left:72px;right:72px;bottom:44px;display:flex;flex-direction:column;align-items:center;gap:20px;text-align:center}
.foot .chips{justify-content:center}`;

function radial(spec: ImageSpec, t: ImageTheme) {
  const n = spec.nodes.length;
  const height = 1080 - footHeight(spec);
  const cy = hubY(n, height);
  const spots = around(n, cy, height);
  const css = `
.map{position:absolute;left:0;top:0}
.glow{position:absolute;left:${540 - HUB_R - 26}px;top:${cy - HUB_R - 26}px;width:${HUB_R * 2 + 52}px;height:${HUB_R * 2 + 52}px;border-radius:50%;background:${mix(t.bg, t.accent, 0.2)}}
.hub{position:absolute;left:${540 - HUB_R}px;top:${cy - HUB_R}px;width:${HUB_R * 2}px;height:${HUB_R * 2}px;border-radius:50%;overflow:hidden;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;background:${t.accent};color:${t.onAccent}}
.headline{width:304px;font-weight:800;font-size:${fitText(spec.headline, { width: 304, height: 196, min: 27, max: 54, lineHeight: 1.1, letterSpacingEm: -0.02 }).size}px;line-height:1.1;letter-spacing:-.02em;text-align:center;text-wrap:balance;color:${t.onAccent}}
.idea{position:absolute;width:304px;height:164px;margin:-82px 0 0 -152px;overflow:hidden;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:0 20px;border-radius:28px;background:${t.surface};border:4px solid ${t.accent};color:${t.accent};box-shadow:0 16px 34px -18px ${rgba("#000000", t.mode === "dark" ? 0.7 : 0.3)}}
.label{font-weight:800;font-size:${labelPx(spec.nodes, 252, 72, 34, 24)}px;line-height:1.14;letter-spacing:-.015em;text-align:center;text-wrap:balance;color:${t.text}}
.subheadline{font-size:29px;line-height:1.32;color:${t.textMuted}}
${FOOT_CSS}
${chipsCss(mix(t.bg, t.accent, 0.14), t.text)}`;
  const body = html`<svg class="map" viewBox="0 0 1080 1080" width="1080" height="1080"><path d="${spots
    .map((s) => branch([540, cy], s, bendOf(cy, s), 54, 12))
    .join("")}" fill="${mix(t.bg, t.accent, 0.62)}"/></svg><div class="glow"></div>
<div class="hub">${iconSvg(spec.heroIcon, spec.headline, 66)}<div class="headline">${spec.headline}</div></div>
${spec.nodes.map((label, i) => html`<div class="idea" style="left:${spots[i][0]}px;top:${spots[i][1]}px">${iconSvg(spec.icons[i], label, 48)}<div class="label">${label}</div></div>`)}${foot(spec)}`;
  return { css, body };
}

function tree(spec: ImageSpec, t: ImageTheme) {
  const n = spec.nodes.length;
  const footer = spec.cards.length > 0 ? chipsHeight(spec.cards, 960) + 78 : 0;
  const root = spec.subheadline.length > 60 ? 640 : 540;
  const height = 1080 - footer;
  const cy = height / 2;
  const pitch = Math.min(214, (height - 90) / n);
  const box = Math.min(150, pitch - 24);
  const ys = spec.nodes.map((_, i) => cy + (i - (n - 1) / 2) * pitch);
  const soft = mix(t.accent, t.onAccent, 0.45);
  const css = `
.field{position:absolute;inset:0;background:${t.accent}}
.map{position:absolute;left:0;top:0}
.root{position:absolute;left:60px;top:${cy - root / 2}px;width:416px;height:${root}px;overflow:hidden;display:flex;flex-direction:column;justify-content:center;gap:22px;padding:0 38px;border-radius:44px;background:${t.onAccent};color:${t.accent}}
.root>*{flex:none}
.headline{font-weight:800;font-size:${fitText(spec.headline, { width: 340, height: spec.subheadline ? 238 : 330, min: 34, max: 66, lineHeight: 1.08, letterSpacingEm: -0.025 }).size}px;line-height:1.08;letter-spacing:-.025em;color:${t.accent}}
.subheadline{font-size:26px;line-height:1.34;text-wrap:balance;color:${t.accent}}
.idea{position:absolute;left:606px;width:414px;height:${box}px;overflow:hidden;display:flex;align-items:center;gap:20px;padding:0 24px;border-radius:26px;background:${t.surface};color:${t.accent};box-shadow:0 18px 30px -18px rgba(0,0,0,.45)}
.idea svg{flex:none}
.label{font-weight:800;font-size:${labelPx(spec.nodes, 290, Math.min(88, box - 24), 38, 25)}px;line-height:1.16;letter-spacing:-.015em;color:${t.text}}
.foot{position:absolute;left:60px;right:60px;bottom:46px}
${chipsCss(t.onAccent, t.accent)}`;
  const body = html`<div class="field"></div><svg class="map" viewBox="0 0 1080 1080" width="1080" height="1080" fill="none" stroke="${soft}" stroke-width="12" stroke-linecap="round">${ys.map(
    (y) => html`<path d="M470 ${cy}C560 ${cy} 520 ${y} 606 ${y}"/>`
  )}</svg>
<div class="root">${iconSvg(spec.heroIcon, spec.headline, 92, 1.8)}<div class="headline">${spec.headline}</div>${spec.subheadline ? html`<div class="subheadline">${spec.subheadline}</div>` : ""}</div>
${spec.nodes.map((label, i) => html`<div class="idea" style="top:${ys[i] - box / 2}px">${iconSvg(spec.icons[i], label, 56)}<div class="label">${label}</div></div>`)}${
    spec.cards.length > 0 ? html`<div class="foot">${chips(spec.cards)}</div>` : ""
  }`;
  return { css, body };
}

/** Marker pens, each 4.5:1 or better on the board. */
const PENS = ["#1D4ED8", "#B91C1C", "#15803D", "#7E22CE", "#C2410C"];
const BOARD = "#FCFCFA";
const INK = "#1F2937";

/** A ring as a hand draws it: twice round, never quite closing. */
function scrawl(cx: number, cy: number, rx: number, ry: number, seed: string): string {
  const wobble = noise(seed, 28);
  const pts = Array.from({ length: 26 }, (_, i) => {
    const a = -2.2 + (i / 25) * Math.PI * 4.1;
    const k = 1 + (wobble[i] - 0.5) * 0.05 + (i > 12 ? 0.025 : 0);
    return [cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k];
  });
  return pts
    .slice(1, -1)
    .reduce((d, p, i) => `${d}Q${p[0].toFixed(1)} ${p[1].toFixed(1)} ${((p[0] + pts[i + 2][0]) / 2).toFixed(1)} ${((p[1] + pts[i + 2][1]) / 2).toFixed(1)}`, `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`);
}

function whiteboard(spec: ImageSpec, t: ImageTheme) {
  const n = spec.nodes.length;
  // The tray and the board's edge take the bottom 60px.
  const height = 1080 - footHeight(spec) - 60;
  const cy = hubY(n, height);
  const spots = around(n, cy, height);
  const css = `
.wall{position:absolute;inset:0;background:${mix(t.accent, "#FFFFFF", t.mode === "dark" ? 0.25 : 0.4)}}
.board{position:absolute;inset:22px 22px 58px;border-radius:20px;background:${BOARD};border:10px solid #D6D3D1;box-shadow:inset 0 0 60px rgba(0,0,0,.05),0 14px 40px rgba(0,0,0,.25)}
.tray{position:absolute;left:150px;right:150px;bottom:30px;height:24px;border-radius:4px 4px 10px 10px;background:#A8A29E;box-shadow:0 10px 18px rgba(0,0,0,.3)}
.pen{position:absolute;bottom:50px;width:120px;height:20px;border-radius:10px 5px 5px 10px}
.map{position:absolute;left:0;top:0}
.hub{position:absolute;left:${540 - 176}px;top:${cy - 122}px;width:352px;height:244px;overflow:hidden;display:flex;align-items:center;justify-content:center;background:${BOARD};border-radius:50%}
.headline{width:290px;font-family:${HAND_STACK};font-weight:700;font-size:${fitText(spec.headline, { width: 306, height: 186, min: 30, max: 58, lineHeight: 1.12 }).size}px;line-height:1.12;text-align:center;text-wrap:balance;color:${INK}}
.idea{position:absolute;width:296px;height:158px;margin:-79px 0 0 -148px;overflow:hidden;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;background:${BOARD}}
.label{font-family:${HAND_STACK};font-weight:700;font-size:${labelPx(spec.nodes, 296, 84, 44, 28)}px;line-height:1.14;text-align:center;text-wrap:balance}
.subheadline{font-family:${HAND_STACK};font-size:32px;line-height:1.24;color:${INK};background:${BOARD}}
${FOOT_CSS}
.foot{bottom:92px}
${chipsCss("#FEF3C7", INK)}`;
  const body = html`<div class="wall"></div><div class="board"></div><div class="tray"></div>${PENS.slice(0, 4).map((c, i) => html`<div class="pen" style="left:${230 + i * 158}px;background:linear-gradient(90deg,${c} 34%,#FFFFFF 34% 38%,${c} 38%)"></div>`)}
<svg class="map" viewBox="0 0 1080 1080" width="1080" height="1080" fill="none" stroke-linecap="round" stroke-linejoin="round">${spots.map(
    (s, i) => {
      const [bx, by] = bendOf(cy, s);
      return html`<path d="M540 ${cy}Q${bx + (i % 2 ? 14 : -14)} ${by} ${s[0]} ${s[1]}" stroke="${PENS[i % PENS.length]}" stroke-width="7"/>`;
    }
  )}<ellipse cx="540" cy="${cy}" rx="200" ry="150" fill="${BOARD}"/><path d="${scrawl(540, cy, 200, 150, spec.headline)}" stroke="${INK}" stroke-width="6"/></svg>
<div class="hub"><div class="headline">${spec.headline}</div></div>
${spec.nodes.map(
    (label, i) => html`<div class="idea" style="left:${spots[i][0]}px;top:${spots[i][1]}px;color:${PENS[i % PENS.length]}">${iconSvg(spec.icons[i], label, 60, 2.2)}<div class="label" style="color:${PENS[i % PENS.length]}">${label}</div></div>`
  )}${foot(spec)}`;
  return { css, body };
}

const LAYOUTS = [radial, tree, whiteboard];

export const mindMap: BrowserTemplate = ({ spec, theme }) => LAYOUTS[(spec.variant ?? 0) % LAYOUTS.length](spec, theme);
