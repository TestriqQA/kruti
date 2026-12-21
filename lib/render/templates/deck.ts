import { html, raw, type SafeHtml } from "@/lib/render/html";
import { away, mix } from "@/lib/render/document";
import { fitText, lineHeightFor } from "@/lib/render/type";
import { iconSvg, labelPx } from "@/lib/render/parts";
import type { ImageSpec } from "@/lib/image-spec";
import type { ImageTheme } from "@/lib/image-themes";

/**
 * Carousel slides: one design for the whole deck, chosen once by the caller.
 *
 *   0 trail   - one line runs through every slide and ends at the takeaway
 *   1 poster  - colour blocks that change from slide to slide, huge numbers
 *   2 folders - a file with a tab per slide, the open one in front
 *
 * A slide is a statement (the hook, the takeaway, any slide without labels) or
 * a point with 1 to 4 labels (nodes). Its place in the deck only decides the
 * number, the colour and whether something leads on to the next slide.
 */

export const DECK_VARIANTS = 3;

export interface DeckSlide {
  index: number;
  total: number;
  /** Which design the deck is drawn in, the same for every slide of it. */
  variant: number;
}

type Slide = { css: string; body: SafeHtml };

const isFirst = (s: DeckSlide) => s.index === 0;
/** A deck cut down to one slide is all hook. */
const isLast = (s: DeckSlide) => s.index > 0 && s.index === s.total - 1;

const arrow = (size: number) =>
  raw(`<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h15M13 5.5 19.5 12 13 18.5"/></svg>`);

function titleCss(text: string, o: { width: number; height: number; max: number; min?: number }): string {
  const lh = lineHeightFor(text, 1.04, 1.26);
  const { size } = fitText(text, { width: o.width, height: o.height, min: o.min ?? 40, max: o.max, lineHeight: lh, letterSpacingEm: -0.03 });
  return `font-weight:800;font-size:${size}px;line-height:${lh};letter-spacing:-.03em;text-wrap:balance`;
}

/** Height a title takes at the size titleCss gives it. */
function titleHeight(text: string, o: { width: number; height: number; max: number; min?: number }): number {
  const lh = lineHeightFor(text, 1.04, 1.26);
  const { size, lines } = fitText(text, { width: o.width, height: o.height, min: o.min ?? 40, max: o.max, lineHeight: lh, letterSpacingEm: -0.03 });
  return Math.ceil(lines.length * size * lh);
}

/** Height the supporting line takes, its gap included. */
const subHeight = (text: string, px: number, width: number, gap: number) =>
  text ? fitText(text, { width, height: 0, min: px, max: px, lineHeight: 1.34 }).lines.length * Math.ceil(px * 1.34) + gap : 0;

const words = (spec: ImageSpec) =>
  html`<div class="words"><div class="headline">${spec.headline}</div>${spec.subheadline ? html`<div class="subheadline">${spec.subheadline}</div>` : ""}</div>`;

const labelLine = (spec: ImageSpec, latin = 1.14) => lineHeightFor(spec.nodes.join(""), latin);

// ─── 0 trail ─────────────────────────────────────────────────────────────────

function trail(spec: ImageSpec, t: ImageTheme, s: DeckSlide): Slide {
  const dark = t.mode === "dark";
  const page = mix(t.bg, t.accent, dark ? 0.08 : 0.12);
  const hill = mix(page, t.accent, 0.16);
  const n = spec.nodes.length;
  const last = isLast(s);
  // The line leaves and enters at the same height, so it joins up across a swipe.
  const line = isFirst(s) ? "M150 118C290 96 350 60 540 60S880 130 1080 130" : last ? "M0 130C200 130 300 60 540 60" : "M0 130C200 130 300 60 540 60S880 130 1080 130";
  // The goal is large only where no cards reach down to it.
  const end = last && n === 0;
  const goal = end ? 212 : 136;
  const strip = html`<svg class="strip" viewBox="0 0 1080 250" width="1080" height="250" fill="none"><path d="M0 130C200 130 300 60 540 60S880 130 1080 130V250H0z" fill="${hill}"/><path d="${line}" stroke="${t.accent}" stroke-width="26" stroke-linecap="round"/></svg>
${isFirst(s) ? html`<div class="start"></div>` : html`<div class="stop">${last ? iconSvg(spec.heroIcon, spec.headline, end ? 112 : 72, 1.8) : html`<div class="num">${s.index}</div>`}</div>`}${last || s.total === 1 ? "" : html`<div class="go">${arrow(50)}</div>`}`;
  const base = `
.page{position:absolute;inset:0;background:${page}}
.strip{position:absolute;left:0;bottom:0}
.start{position:absolute;left:112px;bottom:94px;width:76px;height:76px;border-radius:50%;background:${page};border:20px solid ${t.accent}}
.stop{position:absolute;left:${540 - goal / 2}px;bottom:${190 - goal / 2}px;width:${goal}px;height:${goal}px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:${t.accent};color:${t.onAccent};box-shadow:0 0 0 ${end ? 22 : 14}px ${page},0 0 0 ${end ? 34 : 14}px ${end ? t.accent : page}}
.num{font-weight:800;font-size:72px;line-height:1}
.go{position:absolute;right:56px;bottom:80px;width:96px;height:96px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:${t.accent};color:${t.onAccent};box-shadow:0 0 0 10px ${page}}
.icon{flex:none;display:flex;align-items:center;justify-content:center;background:${t.accent};color:${t.onAccent}}
.headline{color:${t.text}}
.subheadline{text-wrap:balance;color:${mix(t.textMuted, t.text, 0.5)}}`;

  if (n === 0) {
    const under = subHeight(spec.subheadline, 38, last ? 860 : 900, 26);
    // Between the edge and the line, clear of the numbered stop.
    const mainH = last ? 590 : isFirst(s) ? 740 : 696;
    const box = { width: last ? 900 : 936, height: Math.min(470, mainH - under - (last ? 0 : 214)), max: 150 };
    const css = `${base}
.main{position:absolute;left:72px;right:72px;top:${last ? 88 : 72}px;height:${mainH}px;display:flex;flex-direction:column;${last ? "align-items:center;justify-content:center;text-align:center" : "justify-content:space-between"}}
.icon{width:184px;height:184px;border-radius:52px}
.words{flex:none;display:flex;flex-direction:column;gap:26px;${last ? "align-items:center" : ""}}
.headline{${titleCss(spec.headline, box)}}
.subheadline{max-width:${last ? 860 : 900}px;font-size:38px;line-height:1.34}`;
    const body = html`<div class="page">${strip}<div class="main">${last ? "" : html`<div class="icon">${iconSvg(spec.heroIcon, spec.headline, 104, 1.8)}</div>`}${words(spec)}</div></div>`;
    return { css, body };
  }

  const box = { width: 780, height: 190, max: 86 };
  const head = Math.max(128, titleHeight(spec.headline, box) + subHeight(spec.subheadline, 32, 780, 16));
  const [cols, rows] = n === 4 ? [2, 2] : [1, n];
  const cardH = Math.min(n === 1 ? 300 : 210, Math.floor((728 - head - 40 - 20 * (rows - 1)) / rows));
  const ico = Math.max(56, Math.min(cols === 2 ? 92 : 116, cardH - 40));
  const px = labelPx(spec.nodes, (cols === 2 ? 458 : 936) - 74 - ico - 28, cardH - 28, cols === 2 ? 42 : 58, 22);
  const css = `${base}
.main{position:absolute;left:72px;right:72px;top:68px;height:728px;display:flex;flex-direction:column;justify-content:space-between;gap:40px}
.top{flex:none;display:flex;align-items:flex-start;justify-content:space-between;gap:28px}
.icon{width:128px;height:128px;border-radius:38px}
.words{width:780px;display:flex;flex-direction:column;gap:16px}
.headline{${titleCss(spec.headline, box)}}
.subheadline{font-size:32px;line-height:1.34}
.cards{flex:1;display:grid;grid-template-columns:repeat(${cols},minmax(0,1fr));align-content:space-evenly;gap:20px}
.card{height:${cardH}px;overflow:hidden;display:flex;align-items:center;gap:28px;padding:0 36px;border-radius:34px;background:${dark ? t.surface : "#FFFFFF"};border:2px solid ${dark ? mix(t.surface, t.text, 0.16) : "#FFFFFF"};box-shadow:0 22px 40px -26px rgba(0,0,0,.45)}
.ico{flex:none;width:${ico}px;height:${ico}px;border-radius:${Math.round(ico * 0.3)}px;display:flex;align-items:center;justify-content:center;background:${mix(dark ? t.surface : "#FFFFFF", t.accent, 0.16)};color:${t.accent}}
.label{flex:1;min-width:0;font-weight:800;font-size:${px}px;line-height:${labelLine(spec)};letter-spacing:-.02em;text-wrap:balance;color:${t.text}}`;
  const body = html`<div class="page">${strip}<div class="main"><div class="top">${words(spec)}<div class="icon">${iconSvg(spec.heroIcon, spec.headline, 72)}</div></div>
<div class="cards">${spec.nodes.map((x, i) => html`<div class="card"><div class="ico">${iconSvg(spec.icons[i], x, Math.round(ico * 0.56))}</div><div class="label">${x}</div></div>`)}</div></div></div>`;
  return { css, body };
}

// ─── 1 poster ────────────────────────────────────────────────────────────────

function poster(spec: ImageSpec, t: ImageTheme, s: DeckSlide): Slide {
  const dark = t.mode === "dark";
  const n = spec.nodes.length;
  const loud = isFirst(s) || isLast(s);
  const night = !loud && s.index % 2 === 0;
  const fill = loud ? t.accent : night ? (dark ? t.surface : t.text) : t.bg;
  const ink = loud ? t.onAccent : night && !dark ? t.bg : t.text;
  /** Large drawing colour: icons and numbers, never words. */
  const pen = loud ? t.onAccent : night && !dark ? mix(t.accent, t.bg, 0.5) : t.accent;
  const base = `
.page{position:absolute;inset:0;overflow:hidden;background:${fill};color:${ink}}
.ghost{position:absolute;color:${loud ? away(fill, ink, 0.12) : fill}}
.bar{position:absolute;left:72px;right:72px;bottom:58px;display:flex;gap:14px}
.bar i{flex:1;height:12px;border-radius:6px;background:${mix(fill, ink, 0.24)}}
.bar .on{background:${pen}}
.go{flex:none;width:136px;height:136px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:${pen};color:${fill}}
.headline,.subheadline{color:${ink}}
.subheadline{text-wrap:balance}`;
  const bar = html`<div class="bar">${Array.from({ length: s.total }, (_, i) => html`<i class="${i <= s.index ? "on" : ""}"></i>`)}</div>`;

  if (n === 0) {
    const last = isLast(s);
    const under = subHeight(spec.subheadline, 40, last ? 936 : 740, 0);
    const box = { width: 936, height: last ? Math.min(430, 560 - under) : Math.min(620, 760 - Math.max(136, under) - (loud ? 0 : 250)), max: last ? 136 : loud ? 168 : 140 };
    const css = `${base}
.ghost{right:-150px;${last ? "top:-150px" : "bottom:-90px"}}
.main{position:absolute;left:72px;right:72px;top:72px;height:${1080 - 72 - 128}px;display:flex;flex-direction:column;justify-content:space-between}
.top{flex:none;height:210px;display:flex;align-items:center;justify-content:space-between;color:${pen}}
.num{font-weight:800;font-size:284px;line-height:210px;letter-spacing:-.05em}
.icon{flex:none;width:224px;height:224px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:${pen};color:${fill}}
.headline{${titleCss(spec.headline, box)}}
.words{flex:none;display:flex;flex-direction:column;gap:30px}
.foot{flex:none;min-height:136px;display:flex;align-items:flex-end;justify-content:space-between;gap:48px}
.subheadline{flex:0 1 auto;font-weight:600;font-size:40px;line-height:1.34}`;
    const ghost = loud ? html`<div class="ghost">${iconSvg(spec.heroIcon, spec.headline, last ? 640 : 720, 1)}</div>` : "";
    const sub = spec.subheadline ? html`<div class="subheadline">${spec.subheadline}</div>` : html`<i></i>`;
    const badge = html`<div class="icon">${iconSvg(spec.heroIcon, spec.headline, 124, 1.8)}</div>`;
    const body = last
      ? html`<div class="page">${ghost}<div class="main">${badge}${words(spec)}</div>${bar}</div>`
      : html`<div class="page">${ghost}<div class="main">${loud ? "" : html`<div class="top"><div class="num">${s.index}</div>${iconSvg(spec.heroIcon, spec.headline, 180, 1.4)}</div>`}<div class="headline">${spec.headline}</div><div class="foot">${sub}${s.total === 1 ? "" : html`<div class="go">${arrow(76)}</div>`}</div></div>${bar}</div>`;
    return { css, body };
  }

  const box = { width: 936, height: 200, max: 100 };
  const head = titleHeight(spec.headline, box) + subHeight(spec.subheadline, 33, 936, 16);
  const [cols, rows] = n === 4 ? [2, 2] : [1, n];
  const room = 1080 - 66 - 118 - head - 44;
  // The number gives way before the list does.
  const big = Math.max(150, Math.min(290, room - rows * 118 - 40));
  const row = Math.min(n === 1 ? 200 : 150, Math.floor((room - big - 20) / rows));
  const ico = Math.min(68, row - 30);
  const px = labelPx(spec.nodes, (cols === 2 ? 450 : 936) - ico - 28, row - 22, cols === 2 ? 40 : 56, 22);
  const css = `${base}
.main{position:absolute;left:72px;right:72px;top:66px;height:${1080 - 66 - 118}px;display:flex;flex-direction:column;justify-content:space-between}
.top{flex:none;height:${big}px;display:flex;align-items:center;justify-content:space-between;color:${pen}}
.num{font-weight:800;font-size:${Math.round(big / 0.74)}px;line-height:${big}px;letter-spacing:-.05em}
.words{flex:none;display:flex;flex-direction:column;gap:16px}
.headline{${titleCss(spec.headline, box)}}
.subheadline{font-size:33px;line-height:1.34}
.list{flex:none;display:grid;grid-template-columns:repeat(${cols},minmax(0,1fr));column-gap:36px}
.row{height:${row}px;overflow:hidden;display:flex;align-items:center;gap:28px;border-top:4px solid ${mix(fill, ink, 0.22)};color:${pen}}
.row svg{flex:none}
.label{flex:1;min-width:0;font-weight:800;font-size:${px}px;line-height:${labelLine(spec)};letter-spacing:-.02em;text-wrap:balance;color:${ink}}`;
  const body = html`<div class="page"><div class="main"><div class="top">${loud ? "" : html`<div class="num">${s.index}</div>`}${iconSvg(spec.heroIcon, spec.headline, Math.round(big * 0.86), 1.4)}</div>${words(spec)}
<div class="list">${spec.nodes.map((x, i) => html`<div class="row">${iconSvg(spec.icons[i], x, ico)}<div class="label">${x}</div></div>`)}</div></div>${bar}</div>`;
  return { css, body };
}

// ─── 2 folders ───────────────────────────────────────────────────────────────

function folders(spec: ImageSpec, t: ImageTheme, s: DeckSlide): Slide {
  const dark = t.mode === "dark";
  const n = spec.nodes.length;
  const loud = isFirst(s) || isLast(s);
  const last = isLast(s);
  const table = mix(t.bg, t.accent, dark ? 0.16 : 0.24);
  const paper = dark ? t.surface : "#FFFFFF";
  const fill = loud ? t.accent : paper;
  const ink = loud ? t.onAccent : t.text;
  const tabW = (952 - 14 * (s.total - 1)) / s.total;
  const shut = mix(table, t.accent, 0.3);
  const base = `
.page{position:absolute;inset:0;background:${table}}
.tab{position:absolute;top:84px;width:${tabW}px;height:140px;border-radius:30px 30px 0 0;padding-top:24px;text-align:center;font-weight:800;font-size:38px;line-height:1.2;background:${shut};color:${mix(shut, t.text, 0.72)}}
.open{top:60px;padding-top:32px;font-size:46px;background:${fill};color:${loud ? t.onAccent : t.accent}}
.back{position:absolute;left:84px;right:44px;top:180px;bottom:44px;border-radius:44px;background:${mix(shut, "#000000", 0.12)}}
.body{position:absolute;left:64px;right:64px;top:162px;bottom:64px;overflow:hidden;border-radius:${isFirst(s) ? 0 : 44}px ${last || s.total === 1 ? 0 : 44}px 44px 44px;background:${fill};color:${ink};box-shadow:0 44px 70px -34px rgba(0,0,0,.55)}
.ghost{position:absolute;right:-110px;bottom:-110px;color:${away(t.accent, t.onAccent, 0.12)}}
.icon{flex:none;display:flex;align-items:center;justify-content:center;background:${loud ? t.onAccent : t.accent};color:${loud ? t.accent : t.onAccent}}
.go{position:absolute;right:52px;bottom:52px;width:124px;height:124px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:${loud ? t.onAccent : t.accent};color:${loud ? t.accent : t.onAccent}}
.headline{color:${ink}}
.subheadline{text-wrap:balance;color:${loud ? t.onAccent : mix(t.textMuted, t.text, 0.3)}}`;
  const tabs = Array.from({ length: s.total }, (_, i) => html`<div class="${i === s.index ? "tab open" : "tab"}" style="left:${64 + i * (tabW + 14)}px">${i + 1}</div>`);
  const frame = (inner: SafeHtml) => html`<div class="page"><div class="back"></div>${tabs}<div class="body">${inner}</div></div>`;
  // The body is 952 x 854.

  if (n === 0) {
    const leads = !last && s.total > 1;
    const subW = leads ? 660 : 800;
    const sub = subHeight(spec.subheadline, 38, subW, 26);
    const under = leads && sub ? Math.max(138, sub) : sub;
    // The arrow stands bottom right: beside the headline when no line sits under it.
    const box = { width: leads && !sub ? 664 : 816, height: Math.min(460, 854 - 128 - 196 - 40 - under), max: 138 };
    const css = `${base}
.main{position:absolute;inset:0;display:flex;flex-direction:column;justify-content:space-between;padding:64px 68px;${last ? "align-items:center;justify-content:space-evenly;text-align:center" : ""}}
.icon{width:${last ? 220 : 180}px;height:${last ? 220 : 180}px;border-radius:${last ? "50%" : "50px"}}
.words{flex:none;display:flex;flex-direction:column;gap:26px;${last ? "align-items:center" : ""}}
.headline{max-width:${box.width}px;${titleCss(spec.headline, box)}}
.subheadline{min-height:${leads ? 112 : 0}px;max-width:${subW}px;font-weight:600;font-size:38px;line-height:1.34}`;
    return {
      css,
      body: frame(html`${isFirst(s) ? html`<div class="ghost">${iconSvg(spec.heroIcon, spec.headline, 620, 1)}</div>` : ""}<div class="main"><div class="icon">${iconSvg(spec.heroIcon, spec.headline, last ? 124 : 102, 1.8)}</div>${words(spec)}</div>${leads ? html`<div class="go">${arrow(68)}</div>` : ""}`),
    };
  }

  const box = { width: 650, height: 200, max: 84 };
  const head = Math.max(132, titleHeight(spec.headline, box) + subHeight(spec.subheadline, 31, 650, 16));
  const [cols, rows] = n === 2 || n === 4 ? [2, n / 2] : [1, n];
  const tileH = Math.min(n === 2 ? 420 : 280, Math.floor((854 - 112 - head - 40 - 20 * (rows - 1)) / rows));
  // Icon above the label where the tile is tall enough for both, beside it otherwise.
  const tall = n === 2 || (n === 4 && tileH >= 232);
  const tileW = cols === 2 ? 406 : 832;
  const ico = tall ? Math.max(56, Math.min(n === 2 ? 150 : 104, tileH - 150)) : Math.max(56, Math.min(cols === 2 ? 64 : 104, tileH - 44));
  const [padX, gapX] = cols === 2 && !tall ? [28, 20] : [38, 28];
  const px = tall
    ? labelPx(spec.nodes, 326, tileH - ico - 76, n === 2 ? 52 : 42, 22)
    : labelPx(spec.nodes, tileW - 2 * padX - ico - gapX, tileH - 28, cols === 2 ? 40 : 54, 22);
  const css = `${base}
.main{position:absolute;inset:0;display:flex;flex-direction:column;justify-content:space-between;padding:56px 60px}
.top{flex:none;display:flex;align-items:flex-start;justify-content:space-between;gap:36px}
.icon{width:132px;height:132px;border-radius:50%}
.words{width:650px;display:flex;flex-direction:column;gap:16px}
.headline{${titleCss(spec.headline, box)}}
.subheadline{font-size:31px;line-height:1.34}
.grid{flex:none;display:grid;grid-template-columns:repeat(${cols},minmax(0,1fr));gap:20px}
.tile{height:${tileH}px;overflow:hidden;display:flex;${tall ? "flex-direction:column;justify-content:space-between;padding:32px 38px" : `align-items:center;gap:${gapX}px;padding:0 ${padX}px`};border-radius:32px;background:${mix(paper, t.accent, dark ? 0.14 : 0.1)};color:${t.accent}}
.tile svg{flex:none}
.label{${tall ? "" : "flex:1;min-width:0;"}font-weight:800;font-size:${px}px;line-height:${labelLine(spec)};letter-spacing:-.02em;text-wrap:balance;color:${t.text}}`;
  return {
    css,
    body: frame(html`<div class="main"><div class="top">${words(spec)}<div class="icon">${iconSvg(spec.heroIcon, spec.headline, 74)}</div></div>
<div class="grid">${spec.nodes.map((x, i) => html`<div class="tile">${iconSvg(spec.icons[i], x, ico, 1.7)}<div class="label">${x}</div></div>`)}</div></div>`),
  };
}

const DECKS = [trail, poster, folders];

export function deckSlide(spec: ImageSpec, theme: ImageTheme, slide: DeckSlide): Slide {
  return DECKS[slide.variant % DECKS.length](spec, theme, slide);
}
