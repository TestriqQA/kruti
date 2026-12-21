import { html, raw } from "@/lib/render/html";
import { away, mix } from "@/lib/render/document";
import { chips, chipsCss, chipsHeight, head, headCss, headHeight, iconSvg, labelPx } from "@/lib/render/parts";
import { lineHeightFor } from "@/lib/render/type";
import type { ImageSpec } from "@/lib/image-spec";
import type { ImageTheme } from "@/lib/image-themes";
import type { BrowserTemplate } from "@/lib/render/templates/types";

/**
 * playbook-cover: a printed thing with 2 to 5 items to do or check (nodes).
 *
 *   0 book      - a bound playbook, each item an index tab along its edge
 *   1 clipboard - a ticked checklist on a board
 *   2 spread    - the playbook lying open, title left and list right
 */

const PAPER = "#FFFDF7";
const INK = "#1C1917";
const FADED = "#57504A";

const TICK = raw(`<svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 12.5 10 18 19.5 7"/></svg>`);
/** A tick made by hand, longer than its box. */
const penTick = (size: number) => raw(`<svg viewBox="0 0 80 80" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"><path d="M14 42c6 5 11 12 16 21C38 42 50 24 70 8"/></svg>`);

/** The surface the object lies on. */
const tableOf = (t: ImageTheme) => (t.mode === "dark" ? mix(t.bg, t.accent, 0.1) : mix(t.bg, t.accent, 0.2));
/** An accent dark enough to draw with on paper. */
const penOf = (t: ImageTheme) => (t.mode === "dark" ? mix(t.accent, "#000000", 0.3) : t.accent);

function book(spec: ImageSpec, t: ImageTheme) {
  const n = spec.nodes.length;
  const table = tableOf(t);
  const foot = chipsHeight(spec.cards, 936);
  const height = 1080 - 84 - (foot ? foot + 120 : 104);
  const gap = 18;
  const tabH = Math.min(168, Math.floor((height - 110 - gap * (n - 1)) / n));
  const label = labelPx(spec.nodes, 268, tabH - 32, 40, 25);
  // The title leaves room for its line and a picture; the picture takes what is left.
  const inner = height - 106;
  const under = spec.subheadline ? Math.ceil((spec.subheadline.length * 29 * 0.55) / 388) * 40 + 14 : 0;
  const box = { width: 388, height: Math.max(200, Math.min(440, inner - under - 150)), min: 30, max: 84 };
  const left = inner - headHeight(spec, box) - 30;
  const art = left < 90 ? 0 : Math.min(210, left);
  const css = `
.page{position:absolute;inset:0;background:${table}}
.edge{position:absolute;left:92px;top:100px;width:512px;height:${height}px;border-radius:6px 18px 18px 6px;background:repeating-linear-gradient(90deg,#FFFFFF 0 3px,#D9D3C7 3px 5px);box-shadow:0 50px 80px -30px rgba(0,0,0,.55)}
.cover{position:absolute;left:72px;top:84px;width:512px;height:${height}px;overflow:hidden;display:flex;flex-direction:column;justify-content:space-between;padding:56px 44px 50px 78px;border-radius:8px 18px 18px 8px;background:${t.accent};color:${t.onAccent}}
.subheadline{text-wrap:balance}
.spine{position:absolute;left:0;top:0;bottom:0;width:44px;background:${mix(t.accent, "#000000", 0.2)};border-right:3px solid ${mix(t.accent, "#000000", 0.34)}}
.disc{position:absolute;right:-90px;bottom:-90px;width:430px;height:430px;border-radius:50%;background:${away(t.accent, t.onAccent, 0.12)}}
.head,.art{position:relative}
.art{align-self:flex-end}
${headCss(spec, t, { ...box, color: t.onAccent, muted: t.onAccent })}
.tabs{position:absolute;left:584px;right:48px;top:84px;height:${height}px;display:flex;flex-direction:column;justify-content:center;gap:${gap}px}
.tab{flex:none;height:${tabH}px;overflow:hidden;display:flex;align-items:center;gap:22px;padding:0 26px 0 34px;border-radius:0 24px 24px 0;background:${t.mode === "dark" ? t.surface : "#FFFFFF"};border-left:12px solid ${mix(t.accent, table, 0.35)};box-shadow:0 16px 30px -16px rgba(0,0,0,.4)}
.box{flex:none;width:54px;height:54px;padding:9px;border-radius:50%;background:${t.accent};color:${t.onAccent}}
.box svg{display:block}
.label{flex:1;min-width:0;font-weight:800;font-size:${label}px;line-height:${lineHeightFor(spec.nodes.join(""), 1.16)};letter-spacing:-.015em;text-wrap:balance;color:${t.text}}
.foot{position:absolute;left:72px;right:72px;bottom:46px}
${chipsCss(t.mode === "dark" ? mix(table, t.accent, 0.2) : mix(table, "#FFFFFF", 0.6), t.text)}`;
  const body = html`<div class="page"><div class="edge"></div><div class="tabs">${spec.nodes.map((x) => html`<div class="tab"><div class="box">${TICK}</div><div class="label">${x}</div></div>`)}</div>
<div class="cover"><div class="disc"></div><div class="spine"></div>${head(spec)}${art > 0 ? html`<div class="art">${iconSvg(spec.heroIcon, spec.headline, art, 1.4)}</div>` : ""}</div>
${foot ? html`<div class="foot">${chips(spec.cards)}</div>` : ""}</div>`;
  return { css, body };
}

function clipboard(spec: ImageSpec, t: ImageTheme) {
  const n = spec.nodes.length;
  const pen = penOf(t);
  const box = { width: 720, height: 150, max: 70 };
  const foot = chipsHeight(spec.cards, 720);
  const room = 1080 - 96 - 130 - headHeight(spec, box) - 30 - (foot ? foot + 24 : 0) - 104;
  const row = Math.min(n <= 3 ? 172 : 132, Math.floor(room / n));
  const label = labelPx(spec.nodes, 540, row - 22, 48, 27);
  const tickBox = Math.min(58, Math.round(row * 0.62));
  const css = `
.page{position:absolute;inset:0;background:${tableOf(t)}}
.board{position:absolute;left:92px;right:92px;top:62px;bottom:40px;border-radius:40px;background:${t.accent};box-shadow:0 50px 90px -34px rgba(0,0,0,.6),inset 0 0 0 6px ${mix(t.accent, "#000000", 0.16)}}
.paper{position:absolute;left:136px;right:136px;top:96px;bottom:84px;display:flex;flex-direction:column;justify-content:space-between;padding:104px 44px 30px;border-radius:8px;background:${PAPER};color:${INK};box-shadow:0 10px 22px -8px rgba(0,0,0,.4)}
.clip{position:absolute;left:390px;top:26px;width:300px;height:112px;border-radius:22px 22px 14px 14px;background:linear-gradient(#E5E7EB,#9CA3AF);box-shadow:0 12px 20px -8px rgba(0,0,0,.5)}
.clip i{position:absolute;left:50%;top:18px;width:44px;height:44px;margin-left:-22px;border-radius:50%;background:${tableOf(t)};box-shadow:inset 0 3px 6px rgba(0,0,0,.4)}
.clip b{position:absolute;left:24px;right:24px;bottom:16px;height:8px;border-radius:4px;background:rgba(0,0,0,.16)}
${headCss(spec, t, { ...box, color: INK, muted: FADED })}
.list{flex:none}
.item{height:${row}px;display:flex;align-items:center;gap:30px;border-top:3px solid #E3DCCF}
.box{position:relative;flex:none;width:${tickBox}px;height:${tickBox}px;border:5px solid ${INK};border-radius:12px;color:${pen}}
.box svg{position:absolute;left:${-Math.round(tickBox * 0.24)}px;top:${-Math.round(tickBox * 0.45)}px}
.label{flex:1;min-width:0;font-weight:800;font-size:${label}px;line-height:${lineHeightFor(spec.nodes.join(""), 1.14)};letter-spacing:-.02em;text-wrap:balance;color:${INK}}
.subheadline{text-wrap:balance}
.ico{flex:none;color:${pen}}
${chipsCss("#EFE8DA", INK)}`;
  const body = html`<div class="page"><div class="board"></div><div class="paper">${head(spec)}<div class="list">${spec.nodes.map(
    (x, i) => html`<div class="item"><div class="box">${penTick(Math.round(tickBox * 1.48))}</div><div class="label">${x}</div><div class="ico">${iconSvg(spec.icons[i], x, Math.min(50, row - 16), 1.8)}</div></div>`
  )}</div>${chips(spec.cards)}</div><div class="clip"><i></i><b></b></div></div>`;
  return { css, body };
}

function spread(spec: ImageSpec, t: ImageTheme) {
  const n = spec.nodes.length;
  const pen = penOf(t);
  const row = Math.floor(740 / n);
  const label = labelPx(spec.nodes, 268, Math.min(row, 170) - 30, 42, 26);
  // The left page holds the title first, then its line and the chips; the picture gives way.
  const under = chipsHeight(spec.cards, 372) + (spec.subheadline ? Math.ceil((spec.subheadline.length * 29 * 0.55) / 372) * 40 + 14 : 0);
  const art = under > 330 ? 0 : 130;
  const titleH = Math.min(400, 740 - 60 - art - under);
  const css = `
.page{position:absolute;inset:0;background:${t.accent}}
.cover{position:absolute;left:44px;right:44px;top:104px;bottom:96px;border-radius:26px;background:${mix(t.accent, "#000000", 0.42)};box-shadow:0 54px 90px -30px rgba(0,0,0,.6)}
.leaf{position:absolute;top:120px;bottom:112px;width:476px;overflow:hidden;display:flex;flex-direction:column;background:${PAPER};color:${INK}}
.l{left:64px;justify-content:space-between;padding:58px 50px 50px 46px;border-radius:14px 0 0 14px;box-shadow:inset -46px 0 46px -46px rgba(0,0,0,.4)}
.r{left:540px;justify-content:center;padding:34px 40px 34px 50px;border-radius:0 14px 14px 0;box-shadow:inset 46px 0 46px -46px rgba(0,0,0,.4)}
.subheadline{text-wrap:balance}
.art{color:${pen}}
${headCss(spec, t, { width: 372, height: titleH, min: 28, max: 78, color: INK, muted: FADED })}
.item{flex:none;min-height:0;height:${row}px;display:flex;align-items:center;gap:24px;border-bottom:3px solid #E3DCCF}
.item:last-child{border-bottom:0}
.box{flex:none;width:60px;height:60px;padding:11px;border-radius:16px;background:${pen};color:${t.mode === "dark" ? "#FFFFFF" : t.onAccent}}
.box svg{display:block}
.label{flex:1;min-width:0;font-weight:800;font-size:${label}px;line-height:${lineHeightFor(spec.nodes.join(""), 1.16)};letter-spacing:-.02em;text-wrap:balance;color:${INK}}
${chipsCss("#EFE8DA", INK)}
.chip{font-size:23px;padding:9px 18px}`;
  const body = html`<div class="page"><div class="cover"></div><div class="leaf l">${art > 0 ? html`<div class="art">${iconSvg(spec.heroIcon, spec.headline, art, 1.6)}</div>` : ""}${head(spec)}${chips(spec.cards)}</div>
<div class="leaf r">${spec.nodes.map((x) => html`<div class="item"><div class="box">${TICK}</div><div class="label">${x}</div></div>`)}</div></div>`;
  return { css, body };
}

const LAYOUTS = [book, clipboard, spread];

export const playbook: BrowserTemplate = ({ spec, theme }) => LAYOUTS[(spec.variant ?? 0) % LAYOUTS.length](spec, theme);
