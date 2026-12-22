import { html, raw, type SafeHtml } from "@/lib/render/html";
import { away, mix } from "@/lib/render/document";
import { fitText, lineHeightFor } from "@/lib/render/type";
import { iconSvg, labelPx } from "@/lib/render/parts";
import type { ImageSpec, SlideRole } from "@/lib/image-spec";
import type { ImageTheme } from "@/lib/image-themes";

/**
 * Carousel slides: one design for the whole deck, chosen once by the caller.
 *
 *   0 trail   - one line runs through every slide and ends at the close
 *   1 poster  - colour blocks that change from slide to slide, huge numbers
 *   2 folders - a file with a tab per slide, the open one in front
 *
 * Each design frames the same four kinds of slide (spec.slideRole):
 *
 *   cover - the promise, who it is for, what is inside ("5 lessons"), the author
 *   point - one idea: a heading, a short explanation, up to 3 things to do
 *   recap - every point again, as a checklist: the slide people save
 *   close - the takeaway, a question for the comments, one call to action, the author
 *
 * The design decides the frame, the colours and where the number sits; the
 * words are laid out by the shared builders below, so a slide says the same in
 * every design.
 */

export const DECK_VARIANTS = 3;

export interface DeckSlide {
  index: number;
  total: number;
  /** Which design the deck is drawn in, the same for every slide of it. */
  variant: number;
}

type Slide = { css: string; body: SafeHtml };

/** A slide without a role (a thin deck): placed by its position. */
export function roleOf(spec: ImageSpec, s: DeckSlide): SlideRole {
  if (spec.slideRole) return spec.slideRole;
  if (s.index === 0) return "cover";
  return s.index === s.total - 1 ? "close" : "point";
}

const GAP = 28;

const arrow = (size: number) =>
  raw(`<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h15M13 5.5 19.5 12 13 18.5"/></svg>`);

function title(text: string, o: { width: number; height: number; max: number; min?: number }): { css: string; height: number } {
  const lh = lineHeightFor(text, 1.06, 1.28);
  const { size, lines } = fitText(text, { width: o.width, height: o.height, min: o.min ?? 40, max: o.max, lineHeight: lh, letterSpacingEm: -0.03 });
  return {
    css: `font-weight:800;font-size:${size}px;line-height:${lh};letter-spacing:-.03em;text-wrap:balance`,
    height: Math.ceil(lines.length * size * lh),
  };
}

/** Height of running text at `px`, measured with the bold widths: a little generous for lighter weights. */
function textHeight(text: string, px: number, width: number, lh: number): number {
  if (!text) return 0;
  return fitText(text, { width, height: 0, min: px, max: px, lineHeight: lh }).lines.length * Math.ceil(px * lh);
}

function initials(name: string): string {
  return Array.from(name.trim().split(/\s+/).slice(0, 2), (w) => Array.from(w)[0] ?? "").join("").toUpperCase();
}

/** The colours a design gives the shared builders. */
interface Look {
  ink: string;
  muted: string;
  /** Icons drawn straight on the page. */
  pen: string;
  /** Solid shapes: the hero tile, the chip, the avatar, the recap numbers. */
  solid: string;
  onSolid: string;
  /** List rows: "card" draws a panel per row, "rule" a line between rows. */
  list: "card" | "rule";
  panel: string;
  panelInk: string;
  panelIcon: string;
  panelIconBg: string;
  rule: string;
}

interface Area {
  w: number;
  h: number;
  /** The design draws its own number for a point slide: leave room on the right of the heading for the hero icon. */
  hero: boolean;
  /** Draw the swipe arrow on the cover (designs without one of their own). */
  arrow: boolean;
}

const css = (k: Look) => `
.c{position:absolute;display:flex;flex-direction:column}
.headline{color:${k.ink}}
.subheadline,.expl{color:${k.muted}}
.chip{flex:none;align-self:flex-start;height:76px;display:flex;align-items:center;gap:16px;padding:0 30px;border-radius:38px;background:${k.solid};color:${k.onSolid}}
.chip .t{font-weight:800;font-size:32px;line-height:1.2;white-space:nowrap}
.by{flex:none;display:flex;align-items:center;gap:20px;min-width:0}
.av{flex:none;width:72px;height:72px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:28px;line-height:1;background:${k.solid};color:${k.onSolid}}
.name{min-width:0;font-weight:800;font-size:32px;line-height:1.24;white-space:nowrap;overflow:hidden;color:${k.ink}}
.go{flex:none;width:110px;height:110px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:${k.solid};color:${k.onSolid}}
.hero{flex:none;display:flex;align-items:center;justify-content:center;border-radius:36px;background:${k.solid};color:${k.onSolid}}
.rows{flex:none;display:flex;flex-direction:column}
.row{flex:none;overflow:hidden;display:flex;align-items:center;gap:24px;${k.list === "card" ? `padding:0 30px;border-radius:28px;background:${k.panel}` : `border-top:4px solid ${k.rule}`}}
.ico{flex:none;display:flex;align-items:center;justify-content:center;border-radius:22px;background:${k.panelIconBg};color:${k.panelIcon}}
.num{flex:none;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:800;line-height:1;background:${k.solid};color:${k.onSolid}}
.label{flex:1;min-width:0;font-weight:800;letter-spacing:-.02em;text-wrap:balance;color:${k.list === "card" ? k.panelInk : k.ink}}`;

function byline(spec: ImageSpec): SafeHtml | "" {
  return spec.core ? html`<div class="by"><div class="av">${initials(spec.core)}</div><div class="name">${spec.core}</div></div>` : "";
}

function rows(items: string[], icons: (string | undefined)[], w: number, h: number, numbered: boolean, k: Look, cls: string): { css: string; body: SafeHtml } {
  const n = items.length;
  const gap = k.list === "card" ? (numbered ? 20 : 16) : 0;
  // The recap is the slide people save: its rows take the room they have.
  const rowH = Math.min(numbered ? 160 : n <= 2 ? 132 : 118, Math.floor((h - gap * (n - 1)) / n));
  const mark = Math.max(44, Math.min(72, rowH - 34));
  const pad = k.list === "card" ? 60 : 0;
  const px = labelPx(items, w - pad - mark - 24, rowH - 20, numbered ? 46 : 40, 24);
  const lh = lineHeightFor(items.join(""), 1.16, 1.34);
  return {
    css: `
.${cls}{gap:${gap}px}
.${cls} .row{height:${rowH}px}
.${cls} .ico,.${cls} .num{width:${mark}px;height:${mark}px}
.${cls} .num{font-size:${Math.round(mark * 0.46)}px}
.${cls} .label{font-size:${px}px;line-height:${lh}}`,
    body: html`<div class="rows ${cls}">${items.map((x, i) =>
      numbered
        ? html`<div class="row"><div class="num">${i + 1}</div><div class="label">${x}</div></div>`
        : html`<div class="row"><div class="ico">${iconSvg(icons[i], x, Math.round(mark * 0.56))}</div><div class="label">${x}</div></div>`
    )}</div>`,
  };
}

/** The words of one slide in a w x h box, top left at 0,0 of `.c`. */
function content(spec: ImageSpec, role: SlideRole, a: Area, k: Look): Slide {
  const base = css(k);
  const author = byline(spec);

  if (role === "cover") {
    const chip = spec.cards[0] ? html`<div class="chip"><span class="t">${spec.cards[0]}</span>${arrow(34)}</div>` : html`<i></i>`;
    const footH = author || a.arrow ? 110 : 0;
    const sub = textHeight(spec.subheadline, 36, a.w, 1.34);
    const t = title(spec.headline, { width: a.w, height: a.h - (spec.cards[0] ? 76 + GAP : 0) - (sub ? sub + 22 : 0) - (footH ? footH + GAP : 0) - GAP, max: 128, min: 48 });
    return {
      css: `${base}
.c{width:${a.w}px;height:${a.h}px;justify-content:space-between}
.words{flex:none;display:flex;flex-direction:column;gap:22px}
.headline{${t.css}}
.subheadline{font-weight:600;font-size:36px;line-height:1.34;text-wrap:balance}
.foot{flex:none;height:${footH}px;display:flex;align-items:center;justify-content:space-between;gap:32px}`,
      body: html`<div class="c">${chip}<div class="words"><div class="headline">${spec.headline}</div>${spec.subheadline ? html`<div class="subheadline">${spec.subheadline}</div>` : ""}</div>${footH ? html`<div class="foot">${author || html`<i></i>`}${a.arrow ? html`<div class="go">${arrow(58)}</div>` : ""}</div>` : ""}</div>`,
    };
  }

  if (role === "close") {
    const badge = 132;
    const q = textHeight(spec.bodyText, 36, a.w - 60, 1.34);
    const cta = spec.cards[0] ? 76 + GAP : 0;
    const t = title(spec.headline, { width: a.w - 40, height: a.h - badge - GAP - (q ? q + 20 : 0) - cta - (author ? 72 + GAP : 0) - GAP, max: 104, min: 44 });
    return {
      css: `${base}
.c{width:${a.w}px;height:${a.h}px;align-items:center;justify-content:center;gap:${GAP}px;text-align:center}
.hero{width:${badge}px;height:${badge}px;border-radius:50%}
.words{flex:none;display:flex;flex-direction:column;align-items:center;gap:20px}
.headline{max-width:${a.w - 40}px;${t.css}}
.expl{max-width:${a.w - 60}px;font-weight:600;font-size:36px;line-height:1.34;text-wrap:balance}
.chip{align-self:center}`,
      body: html`<div class="c"><div class="hero">${iconSvg(spec.heroIcon, spec.headline, 76, 1.8)}</div><div class="words"><div class="headline">${spec.headline}</div>${spec.bodyText ? html`<div class="expl">${spec.bodyText}</div>` : ""}</div>${spec.cards[0] ? html`<div class="chip"><span class="t">${spec.cards[0]}</span></div>` : ""}${author}</div>`,
    };
  }

  if (role === "recap") {
    const t = title(spec.headline, { width: a.w - 150, height: 180, max: 76, min: 44 });
    const list = rows(spec.nodes, [], a.w, a.h - Math.max(120, t.height) - GAP - 16, true, k, "recap");
    return {
      css: `${base}${list.css}
.c{width:${a.w}px;height:${a.h}px;gap:${GAP + 16}px}
.top{flex:none;display:flex;align-items:flex-start;justify-content:space-between;gap:30px}
.hero{width:120px;height:120px}
.headline{${t.css}}`,
      body: html`<div class="c"><div class="top"><div class="headline">${spec.headline}</div><div class="hero">${iconSvg(spec.heroIcon, spec.headline, 66)}</div></div>${list.body}</div>`,
    };
  }

  // A point. With at most one item and little to explain (or a thin deck) it is a statement:
  // a large heading with the line under it, so a short point does not leave an empty page.
  const n = spec.nodes.length;
  if (n <= 1 && spec.bodyText.length <= 90) {
    const line = spec.bodyText || spec.subheadline;
    const lineCls = spec.bodyText ? "expl" : "subheadline";
    const sub = textHeight(line, 36, a.w, 1.34);
    const one = n ? rows(spec.nodes, spec.icons, a.w, 118, false, k, "list") : null;
    const t = title(spec.headline, { width: a.w, height: a.h - 150 - GAP - (sub ? sub + 22 : 0) - (one ? 118 + GAP : 0), max: 120, min: 44 });
    return {
      css: `${base}${one?.css ?? ""}
.c{width:${a.w}px;height:${a.h}px;justify-content:space-between}
.hero{width:150px;height:150px;border-radius:44px}
.words{flex:none;display:flex;flex-direction:column;gap:22px}
.headline{${t.css}}
.${lineCls}{font-weight:600;font-size:36px;line-height:1.34}
.end{flex:none;display:flex;flex-direction:column;gap:${GAP}px}`,
      body: html`<div class="c">${a.hero ? html`<div class="hero">${iconSvg(spec.heroIcon, spec.headline, 84, 1.8)}</div>` : html`<i></i>`}<div class="end"><div class="words"><div class="headline">${spec.headline}</div>${line ? html`<div class="${lineCls}">${line}</div>` : ""}</div>${one?.body ?? ""}</div></div>`,
    };
  }

  const headW = a.w - (a.hero ? 150 : 0);
  const t = title(spec.headline, { width: headW, height: 190, max: 80, min: 44 });
  const head = Math.max(a.hero ? 120 : 0, t.height);
  const sub = textHeight(spec.subheadline, 30, headW, 1.34);
  // The explanation reads large when there is room and gives way to the list when there is not:
  // smaller type first (never under 28px), then, in the verifier's hands, a shorter list.
  const SPACE = GAP + 8;
  let px = 42;
  let body = textHeight(spec.bodyText, px, a.w, 1.4);
  const room = () => a.h - head - (sub ? sub + 14 : 0) - (body ? body + SPACE : 0) - (n ? SPACE : 0);
  while (px > 28 && (room() < n * 110 || (!n && room() < 0))) {
    px -= 2;
    body = textHeight(spec.bodyText, px, a.w, 1.4);
  }
  const list = n ? rows(spec.nodes, spec.icons, a.w, Math.max(n * 60, room()), false, k, "list") : null;
  return {
    css: `${base}${list?.css ?? ""}
.c{width:${a.w}px;height:${a.h}px;gap:${SPACE}px}
.top{flex:none;display:flex;align-items:flex-start;justify-content:space-between;gap:30px}
.words{flex:1;min-width:0;display:flex;flex-direction:column;gap:14px}
.hero{width:120px;height:120px}
.headline{${t.css}}
.subheadline{font-weight:600;font-size:30px;line-height:1.34}
.expl{flex:none;font-size:${px}px;line-height:1.4}`,
    body: html`<div class="c"><div class="top"><div class="words"><div class="headline">${spec.headline}</div>${spec.subheadline ? html`<div class="subheadline">${spec.subheadline}</div>` : ""}</div>${a.hero ? html`<div class="hero">${iconSvg(spec.heroIcon, spec.headline, 66)}</div>` : ""}</div>${spec.bodyText ? html`<div class="expl">${spec.bodyText}</div>` : ""}${list?.body ?? ""}</div>`,
  };
}

// ─── 0 trail ─────────────────────────────────────────────────────────────────

function trail(spec: ImageSpec, t: ImageTheme, s: DeckSlide, role: SlideRole): Slide {
  const dark = t.mode === "dark";
  const page = mix(t.bg, t.accent, dark ? 0.08 : 0.12);
  const hill = mix(page, t.accent, 0.16);
  const first = s.index === 0;
  const last = s.index > 0 && s.index === s.total - 1;
  // The line leaves and enters at the same height, so it joins up across a swipe.
  const line = first ? "M150 118C290 96 350 60 540 60S880 130 1080 130" : last ? "M0 130C200 130 300 60 540 60" : "M0 130C200 130 300 60 540 60S880 130 1080 130";
  const goal = last ? 168 : 136;
  const mark = role === "point" ? html`<div class="n">${s.index}</div>` : iconSvg(role === "recap" ? "checklist" : spec.heroIcon, spec.headline, last ? 92 : 72, 1.8);
  const strip = html`<svg class="strip" viewBox="0 0 1080 250" width="1080" height="250" fill="none"><path d="M0 130C200 130 300 60 540 60S880 130 1080 130V250H0z" fill="${hill}"/><path d="${line}" stroke="${t.accent}" stroke-width="26" stroke-linecap="round"/></svg>
${first ? html`<div class="start"></div>` : html`<div class="stop">${mark}</div>`}${last || s.total === 1 ? "" : html`<div class="go2">${arrow(50)}</div>`}`;
  const panel = dark ? t.surface : "#FFFFFF";
  const k: Look = {
    ink: t.text,
    muted: mix(t.textMuted, t.text, 0.45),
    pen: t.accent,
    solid: t.accent,
    onSolid: t.onAccent,
    list: "card",
    panel,
    panelInk: t.text,
    panelIcon: t.accent,
    panelIconBg: mix(panel, t.accent, 0.16),
    rule: mix(page, t.text, 0.2),
  };
  const top = 64;
  const h = (last ? 1080 - 190 - goal / 2 - 34 : 1080 - 270) - top - 20;
  const c = content(spec, role, { w: 936, h, hero: true, arrow: false }, k);
  return {
    css: `${c.css}
.page{position:absolute;inset:0;background:${page}}
.c{left:72px;top:${top}px}
.row{border:2px solid ${dark ? mix(t.surface, t.text, 0.16) : "#FFFFFF"};box-shadow:0 18px 34px -24px rgba(0,0,0,.45)}
.strip{position:absolute;left:0;bottom:0}
.start{position:absolute;left:112px;bottom:94px;width:76px;height:76px;border-radius:50%;background:${page};border:20px solid ${t.accent}}
.stop{position:absolute;left:${540 - goal / 2}px;bottom:${190 - goal / 2}px;width:${goal}px;height:${goal}px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:${t.accent};color:${t.onAccent};box-shadow:0 0 0 ${last ? 18 : 14}px ${page},0 0 0 ${last ? 28 : 14}px ${last ? t.accent : page}}
.n{font-weight:800;font-size:72px;line-height:1}
.go2{position:absolute;right:56px;bottom:80px;width:96px;height:96px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:${t.accent};color:${t.onAccent};box-shadow:0 0 0 10px ${page}}`,
    body: html`<div class="page">${strip}${c.body}</div>`,
  };
}

// ─── 1 poster ────────────────────────────────────────────────────────────────

function poster(spec: ImageSpec, t: ImageTheme, s: DeckSlide, role: SlideRole): Slide {
  const dark = t.mode === "dark";
  const loud = role === "cover" || role === "close";
  const night = !loud && s.index % 2 === 0;
  const fill = loud ? t.accent : night ? (dark ? t.surface : t.text) : t.bg;
  const ink = loud ? t.onAccent : night && !dark ? t.bg : t.text;
  /** Large drawing colour: icons and numbers, never words. */
  const pen = loud ? t.onAccent : night && !dark ? mix(t.accent, t.bg, 0.5) : t.accent;
  const k: Look = {
    ink,
    muted: ink,
    pen,
    // On the accent the solid shapes turn over: the light colour with accent letters.
    solid: loud ? t.onAccent : t.accent,
    onSolid: loud ? t.accent : t.onAccent,
    list: "rule",
    panel: fill,
    panelInk: ink,
    panelIcon: pen,
    panelIconBg: fill,
    rule: mix(fill, ink, 0.22),
  };
  const bar = html`<div class="bar">${Array.from({ length: s.total }, (_, i) => html`<i class="${i <= s.index ? "on" : ""}"></i>`)}</div>`;
  // Points open on their number; the others leave that room to the words.
  const lead = role === "point" ? 196 : 0;
  const top = 66 + (lead ? lead + 24 : 0);
  const c = content(spec, role, { w: 936, h: 1080 - 118 - top, hero: role === "recap", arrow: role === "cover" && s.total > 1 }, k);
  const ghost = loud ? html`<div class="ghost">${iconSvg(spec.heroIcon, spec.headline, 640, 1)}</div>` : "";
  return {
    css: `${c.css}
.page{position:absolute;inset:0;overflow:hidden;background:${fill}}
.c{left:72px;top:${top}px}
.ghost{position:absolute;right:-150px;${role === "close" ? "top:-150px" : "bottom:-90px"};color:${away(fill, ink, 0.12)}}
.lead{position:absolute;left:72px;right:72px;top:66px;height:${lead}px;display:flex;align-items:center;justify-content:space-between;color:${pen}}
.big{font-weight:800;font-size:${Math.round(lead / 0.74)}px;line-height:${lead}px;letter-spacing:-.05em}
.bar{position:absolute;left:72px;right:72px;bottom:58px;display:flex;gap:14px}
.bar i{flex:1;height:12px;border-radius:6px;background:${mix(fill, ink, 0.24)}}
.bar .on{background:${pen}}`,
    body: html`<div class="page">${ghost}${lead ? html`<div class="lead"><div class="big">${s.index}</div>${iconSvg(spec.heroIcon, spec.headline, 170, 1.4)}</div>` : ""}${c.body}${bar}</div>`,
  };
}

// ─── 2 folders ───────────────────────────────────────────────────────────────

function folders(spec: ImageSpec, t: ImageTheme, s: DeckSlide, role: SlideRole): Slide {
  const dark = t.mode === "dark";
  const loud = role === "cover" || role === "close";
  const table = mix(t.bg, t.accent, dark ? 0.16 : 0.24);
  const paper = dark ? t.surface : "#FFFFFF";
  const fill = loud ? t.accent : paper;
  const ink = loud ? t.onAccent : t.text;
  const k: Look = {
    ink,
    muted: loud ? t.onAccent : mix(t.textMuted, t.text, 0.3),
    pen: loud ? t.onAccent : t.accent,
    solid: loud ? t.onAccent : t.accent,
    onSolid: loud ? t.accent : t.onAccent,
    list: "card",
    panel: mix(paper, t.accent, dark ? 0.14 : 0.1),
    panelInk: t.text,
    panelIcon: t.accent,
    panelIconBg: paper,
    rule: mix(paper, t.text, 0.2),
  };
  const gap = s.total > 6 ? 10 : 14;
  const tabW = (952 - gap * (s.total - 1)) / s.total;
  const shut = mix(table, t.accent, 0.3);
  const tabs = Array.from({ length: s.total }, (_, i) => html`<div class="${i === s.index ? "tab open" : "tab"}" style="left:${64 + i * (tabW + gap)}px">${i + 1}</div>`);
  const last = s.index === s.total - 1;
  // The body is 952 x 854.
  const c = content(spec, role, { w: 952 - 120, h: 854 - 112, hero: true, arrow: role === "cover" && s.total > 1 }, k);
  return {
    css: `${c.css}
.page{position:absolute;inset:0;background:${table}}
.tab{position:absolute;top:84px;width:${tabW}px;height:140px;border-radius:30px 30px 0 0;padding-top:24px;text-align:center;font-weight:800;font-size:38px;line-height:1.2;background:${shut};color:${mix(shut, t.text, 0.72)}}
.open{top:60px;padding-top:32px;font-size:46px;background:${fill};color:${loud ? t.onAccent : t.accent}}
.back{position:absolute;left:84px;right:44px;top:180px;bottom:44px;border-radius:44px;background:${mix(shut, "#000000", 0.12)}}
.body{position:absolute;left:64px;right:64px;top:162px;bottom:64px;overflow:hidden;border-radius:${s.index === 0 ? 0 : 44}px ${last ? 0 : 44}px 44px 44px;background:${fill};box-shadow:0 44px 70px -34px rgba(0,0,0,.55)}
.ghost{position:absolute;right:-110px;bottom:-110px;color:${away(t.accent, t.onAccent, 0.12)}}
.c{left:60px;top:56px}`,
    body: html`<div class="page"><div class="back"></div>${tabs}<div class="body">${role === "cover" ? html`<div class="ghost">${iconSvg(spec.heroIcon, spec.headline, 620, 1)}</div>` : ""}${c.body}</div></div>`,
  };
}

const DECKS = [trail, poster, folders];

export function deckSlide(spec: ImageSpec, theme: ImageTheme, slide: DeckSlide): Slide {
  return DECKS[slide.variant % DECKS.length](spec, theme, slide, roleOf(spec, slide));
}
