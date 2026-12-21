import { html, raw } from "@/lib/render/html";
import { MONO_STACK, away, mix, rgba } from "@/lib/render/document";
import { chips, chipsCss, chipsHeight, head, headCss, headHeight, iconSvg, pairPx } from "@/lib/render/parts";
import type { ImageSpec } from "@/lib/image-spec";
import type { ImageTheme } from "@/lib/image-themes";
import type { BrowserTemplate } from "@/lib/render/templates/types";

/**
 * flowchart-framework: 2 to 5 ordered steps (nodes), what happens in each
 * (notes, optional) and a few chips (cards).
 *
 *   0 cascade   - each step starts further right than the one before it
 *   1 chevrons  - full-width bands that point into the next one
 *   2 blueprint - outlined boxes joined by arrows on a technical drawing
 */

/** Few steps and nothing under them: the names carry the page, so they are set larger. */
const roomy = (spec: ImageSpec) => spec.nodes.length <= 3 && spec.notes.length === 0;

function cascade(spec: ImageSpec, t: ImageTheme) {
  const n = spec.nodes.length;
  const step = n >= 5 ? 50 : 64;
  const gap = n >= 5 ? 16 : 24;
  const width = 944 - step * (n - 1);
  const line = mix(t.bg, t.accent, 0.7);
  const big = roomy(spec);
  const box = { width: 944, height: 156, max: 76 };
  const between = n >= 5 ? 28 : 38;
  const foot = chipsHeight(spec.cards, 944);
  const room = 962 - headHeight(spec, box) - between - (foot ? foot + between : 0);
  const height = Math.min(190, (room - gap * (n - 1)) / n);
  const size = pairPx(spec.nodes, spec.notes, { width: width - (n >= 5 ? 232 : 252), height: height - 14, label: [n >= 5 ? 38 : big ? 58 : 44, 25], note: [n >= 5 ? 25 : 28, 21], gap: 5 });
  const css = `
.page{position:absolute;inset:0;display:flex;flex-direction:column;gap:${between}px;padding:62px 68px 56px}
${headCss(spec, t, box)}
.list{flex:1;min-height:0;display:flex;flex-direction:column;justify-content:center;gap:${gap}px}
.step{position:relative;flex:0 1 190px;min-height:0;width:${width}px}
.elbow{position:absolute;left:${-Math.round(step / 2)}px;top:${-gap}px;width:${Math.round(step / 2) - 10}px;height:calc(50% + ${gap}px);border-left:6px solid ${line};border-bottom:6px solid ${line};border-bottom-left-radius:18px}
.tip{position:absolute;left:-17px;top:50%;margin-top:-13px;width:0;height:0;border-left:16px solid ${line};border-top:10px solid transparent;border-bottom:10px solid transparent}
.card{height:100%;overflow:hidden;display:flex;align-items:center;gap:26px;padding:0 32px 0 28px;border-radius:24px;background:${t.surface};border:1.5px solid ${t.border};box-shadow:0 14px 30px -18px ${rgba("#000000", t.mode === "dark" ? 0.7 : 0.3)};color:${t.accent}}
.num{flex:none;width:${n >= 5 ? 66 : 76}px;height:${n >= 5 ? 66 : 76}px;border-radius:20px;display:flex;align-items:center;justify-content:center;background:${mix(t.surface, t.accent, 0.16)};color:${t.accent};font-weight:800;font-size:38px}
.txt{flex:1;min-width:0;display:flex;flex-direction:column;gap:5px}
.label{font-weight:800;font-size:${size.label}px;line-height:1.16;letter-spacing:-.015em;color:${t.text}}
.note{font-size:${size.note}px;line-height:1.28;text-wrap:balance;color:${t.textMuted}}
.card>svg{flex:none}
.end .card{background:${t.accent};border-color:${t.accent};color:${t.onAccent}}
.end .num{background:${t.onAccent};color:${t.accent}}
.end .label,.end .note{color:${t.onAccent}}
${chipsCss(mix(t.bg, t.accent, 0.14), t.text)}`;
  const body = html`<div class="page">${head(spec)}<div class="list">${spec.nodes.map(
    (label, i) => html`<div class="${i === n - 1 ? "step end" : "step"}" style="margin-left:${i * step}px">${i > 0 ? raw('<div class="elbow"></div><div class="tip"></div>') : ""}<div class="card"><div class="num">${i + 1}</div><div class="txt"><div class="label">${label}</div>${spec.notes[i] ? html`<div class="note">${spec.notes[i]}</div>` : ""}</div>${iconSvg(spec.icons[i], label, n >= 5 ? 52 : 62)}</div></div>`
  )}</div>${chips(spec.cards)}</div>`;
  return { css, body };
}

function chevrons(spec: ImageSpec, t: ImageTheme) {
  const n = spec.nodes.length;
  const V = 44;
  const big = roomy(spec);
  const box = { width: 936, height: 150, max: 74 };
  const foot = chipsHeight(spec.cards, 936);
  const room = 1080 - 92 - headHeight(spec, box) - (foot ? foot + 64 : 0);
  // The point of the band above reaches into this one.
  const height = (room + (V - 10) * (n - 1)) / n - V - 22;
  const size = pairPx(spec.nodes, spec.notes, { width: 590, height, label: [n >= 5 ? 40 : big ? 68 : 48, 25], note: [n >= 5 ? 26 : 29, 21], gap: 4 });
  const css = `
.page{position:absolute;inset:0;display:flex;flex-direction:column}
.top{flex:none;padding:58px 72px 34px}
${headCss(spec, t, { ...box, center: true })}
.list{flex:1;min-height:0;display:flex;flex-direction:column}
.band{position:relative;flex:1 1 0;min-height:0;overflow:hidden;display:flex;align-items:center;justify-content:center;gap:30px;padding:${V - 10}px 90px 14px;color:${t.onAccent};clip-path:polygon(0 0,50% ${V}px,100% 0,100% calc(100% - ${V}px),50% 100%,0 calc(100% - ${V}px))}
.band+.band{margin-top:${10 - V}px}
.band:first-child{padding-top:14px;padding-bottom:${V - 14}px;clip-path:polygon(0 0,100% 0,100% calc(100% - ${V}px),50% 100%,0 calc(100% - ${V}px))}
.band:last-child{padding-bottom:0;clip-path:polygon(0 0,50% ${V}px,100% 0,100% 100%,0 100%)}
.num{flex:none;width:${n >= 5 ? 72 : 88}px;font-weight:800;font-size:${n >= 5 ? 76 : 96}px;line-height:1;letter-spacing:-.05em;text-align:right}
.band svg{flex:none}
.txt{width:590px;display:flex;flex-direction:column;gap:4px}
.label{font-weight:800;font-size:${size.label}px;line-height:1.14;letter-spacing:-.02em;color:${t.onAccent}}
.note{font-size:${size.note}px;line-height:1.26;text-wrap:balance;color:${t.onAccent}}
.foot{flex:none;padding:24px 72px 40px}
.foot .chips{justify-content:center}
${chipsCss(mix(t.bg, t.accent, 0.14), t.text)}`;
  const body = html`<div class="page"><div class="top">${head(spec)}</div><div class="list">${spec.nodes.map(
    (label, i) => html`<div class="band" style="background:${away(t.accent, t.onAccent, (0.42 * i) / Math.max(1, n - 1))}"><div class="num">${i + 1}</div><div class="txt"><div class="label">${label}</div>${spec.notes[i] ? html`<div class="note">${spec.notes[i]}</div>` : ""}</div>${iconSvg(spec.icons[i], label, n >= 5 ? 64 : 80, 1.8)}</div>`
  )}</div>${spec.cards.length > 0 ? html`<div class="foot">${chips(spec.cards)}</div>` : ""}</div>`;
  return { css, body };
}

type Dir = "right" | "left" | "down";

const TURN: Record<Dir, number> = { right: 0, down: 90, left: 180 };

function arrow(dir: Dir) {
  return raw(
    `<svg viewBox="0 0 60 60" width="60" height="60" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" style="transform:rotate(${TURN[dir]}deg)"><path d="M4 30h50M38 14l16 16-16 16"/></svg>`
  );
}

/** Where step `i` of `n` sits (column, row), and the arrow that leads into it. */
function plan(n: number): { at: string; into?: { at: string; dir: Dir } }[] {
  if (n <= 3) return Array.from({ length: n }, (_, i) => ({ at: `1/${i * 2 + 1}`, into: i > 0 ? { at: `1/${i * 2}`, dir: "down" as const } : undefined }));
  // Snakes: right along the first row, down, then left along the second.
  return [
    { at: "1/1" },
    { at: "3/1", into: { at: "2/1", dir: "right" as const } },
    { at: "3/3", into: { at: "3/2", dir: "down" as const } },
    { at: "1/3", into: { at: "2/3", dir: "left" as const } },
    { at: "1 / span 3/5", into: { at: "1/4", dir: "down" as const } },
  ].slice(0, n);
}

function blueprint(spec: ImageSpec, t: ImageTheme) {
  const n = spec.nodes.length;
  const paper = mix(t.accent, "#0A1220", 0.76);
  const bright = mix(t.accent, "#FFFFFF", 0.62);
  const wide = n <= 3;
  const big = roomy(spec);
  const box = { width: 944, height: 156, max: 74 };
  const rows = wide ? n : n === 4 ? 2 : 3;
  const foot = chipsHeight(spec.cards, 944);
  const room = 962 - headHeight(spec, box) - 34 - (foot ? foot + 34 : 0);
  const height = (room - 62 * (rows - 1)) / rows - 6;
  // A short box carries the number and the icon smaller.
  const small = !wide && height < 215;
  // Too short for that as well: the number goes beside the words, the icon goes.
  const tiny = !wide && height < 160;
  const size = pairPx(spec.nodes, spec.notes, {
    width: wide ? 640 : tiny ? 320 : 370,
    height: wide || tiny ? height - 12 : height - (small ? 74 : n >= 5 ? 98 : 130),
    label: [big ? 68 : wide ? 50 : 40, 25],
    note: [n >= 5 ? 25 : 28, 21],
    gap: 7,
  });
  const cell = (at: string) => {
    const [col, row] = [at.slice(0, at.lastIndexOf("/")), at.slice(at.lastIndexOf("/") + 1)];
    return `grid-column:${col};grid-row:${row}`;
  };
  const css = `
.page{position:absolute;inset:0;display:flex;flex-direction:column;gap:34px;padding:62px 68px 56px;background:${paper};background-image:linear-gradient(rgba(255,255,255,.055) 2px,transparent 2px),linear-gradient(90deg,rgba(255,255,255,.055) 2px,transparent 2px);background-size:40px 40px;background-position:-2px -2px}
.head{background:${paper}}
${headCss(spec, t, { ...box, color: "#FFFFFF", muted: "#E2E8F0" })}
.grid{flex:1;min-height:0;display:grid;grid-template-columns:${wide ? "1fr" : "1fr 66px 1fr"};grid-template-rows:${Array.from({ length: wide ? n : n === 4 ? 2 : 3 }, () => "minmax(0,1fr)").join(" 62px ")}}
.go{display:flex;align-items:center;justify-content:center;color:${bright}}
.box{min-width:0;min-height:0;overflow:hidden;display:flex;${wide ? "align-items:center;gap:36px;padding:0 44px" : tiny ? "align-items:center;gap:16px;padding:0 22px" : `flex-direction:column;justify-content:space-between;gap:10px;padding:${small ? 14 : n >= 5 ? 22 : 30}px 30px`};background:${mix(paper, "#FFFFFF", 0.06)};border:3px solid ${bright};border-radius:10px;color:${bright}}
.box>*{flex:none}
.box .txt{${wide || tiny ? "flex:1;min-width:0;" : ""}display:flex;flex-direction:column;gap:7px}
.tag{display:flex;align-items:center;justify-content:space-between;gap:20px}
.num{font-family:${MONO_STACK};font-weight:700;font-size:${wide ? 64 : small ? 30 : 40}px;line-height:1.2;color:${bright}}
.label{font-weight:800;font-size:${size.label}px;line-height:1.16;letter-spacing:-.015em;color:#FFFFFF}
.note{font-size:${size.note}px;line-height:1.28;text-wrap:balance;color:#E2E8F0}
${chipsCss(bright, "#0A1220")}`;
  const steps = plan(n);
  const body = html`<div class="page">${head(spec)}<div class="grid">${spec.nodes.map((label, i) => {
    const words = html`<div class="txt"><div class="label">${label}</div>${spec.notes[i] ? html`<div class="note">${spec.notes[i]}</div>` : ""}</div>`;
    const num = html`<div class="num">${String(i + 1).padStart(2, "0")}</div>`;
    const icon = iconSvg(spec.icons[i], label, wide ? 84 : small ? 36 : n >= 5 ? 44 : 60, 1.7);
    const into = steps[i].into;
    return html`${into ? html`<div class="go" style="${cell(into.at)}">${arrow(into.dir)}</div>` : ""}<div class="box" style="${cell(steps[i].at)}">${wide ? html`${num}${words}${icon}` : tiny ? html`${num}${words}` : html`<div class="tag">${num}${icon}</div>${words}`}</div>`;
  })}</div>${chips(spec.cards)}</div>`;
  return { css, body };
}

const LAYOUTS = [cascade, chevrons, blueprint];

export const flowchart: BrowserTemplate = ({ spec, theme }) => LAYOUTS[(spec.variant ?? 0) % LAYOUTS.length](spec, theme);
