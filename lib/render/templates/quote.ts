import { html, raw } from "@/lib/render/html";
import { SERIF_STACK, away, mix } from "@/lib/render/document";
import { fitText, lineHeightFor } from "@/lib/render/type";
import { iconSvg, marked } from "@/lib/render/parts";
import type { ImageSpec } from "@/lib/image-spec";
import type { ImageTheme } from "@/lib/image-themes";
import type { BrowserTemplate } from "@/lib/render/templates/types";

/**
 * quote-card: one line (bodyText, or the headline when there is none) set as
 * large as it goes, the words that matter (emphasis) marked in it.
 *
 *   0 marker - heavy type on the page, the key words under a marker stroke
 *   1 plate  - serif type on the accent colour inside a fine frame
 *   2 bubble - a speech bubble that fills the page
 *
 * The supporting line is never set as a signature: it is rarely a name.
 */

/** Newsreader against the Inter widths lib/render/type.ts knows (see editorial.ts). */
const SERIF = 1.07;

const quoteMark = (size: number) =>
  raw(`<svg viewBox="0 0 100 76" width="${size}" height="${Math.round(size * 0.76)}" fill="currentColor"><path d="M0 76V44C0 18 14 3 40 0v16C28 19 22 26 22 36h18v40zM58 76V44C58 18 72 3 98 0v16C86 19 80 26 80 36h18v40z"/></svg>`);

function partsOf(spec: ImageSpec) {
  const quote = spec.bodyText || spec.headline;
  // A fallback spec can carry one line in both fields; it is set once.
  const same = spec.headline.trim().toLowerCase() === quote.trim().toLowerCase();
  return { quote, topic: same ? "" : spec.headline, under: spec.subheadline };
}

const underPx = (text: string) => (text.length > 60 ? 29 : 33);

function marker(spec: ImageSpec, t: ImageTheme) {
  const { quote, topic, under } = partsOf(spec);
  // The stroke is a box taller than its letters: lines closer than this would paint over each other.
  const lh = lineHeightFor(quote, 1.24, 1.46);
  const fit = fitText(quote, { width: 916, height: 590, min: 44, max: quote.length <= 14 ? 220 : 132, lineHeight: lh, letterSpacingEm: -0.03 });
  const css = `
.page{position:absolute;inset:0;display:flex;flex-direction:column;justify-content:space-between;padding:66px 76px 62px}
.top{flex:none;display:flex;align-items:center;justify-content:space-between;gap:40px;color:${t.accent}}
.headline{flex:1;min-width:0;text-align:right;font-weight:800;font-size:30px;line-height:1.24;text-wrap:balance;color:${t.text}}
.quote{flex:none;text-wrap:pretty;font-weight:800;font-size:${fit.size}px;line-height:${lh};letter-spacing:-.03em;color:${t.text}}
.mark{padding:0 .1em ${lh > 1.3 ? ".16em" : "0"};margin:0 -.1em;border-radius:.1em;background:${t.accent};color:${t.onAccent};box-decoration-break:clone;-webkit-box-decoration-break:clone}
.foot{flex:none;min-height:60px;display:flex;align-items:center;gap:26px}
.foot i{flex:none;width:76px;height:8px;border-radius:4px;background:${t.accent}}
.subheadline{font-weight:600;font-size:${underPx(under)}px;line-height:1.32;text-wrap:balance;color:${t.textMuted}}`;
  const body = html`<div class="page"><div class="top">${quoteMark(150)}${topic ? html`<div class="headline">${topic}</div>` : ""}</div>
<div class="quote">${marked(quote, spec.emphasis)}</div>
<div class="foot"><i></i>${under ? html`<div class="subheadline">${under}</div>` : ""}</div></div>`;
  return { css, body };
}

function plate(spec: ImageSpec, t: ImageTheme) {
  const { quote, topic, under } = partsOf(spec);
  const lh = lineHeightFor(quote, 1.12, 1.4);
  const fit = fitText(quote, { width: 800 / SERIF, height: 540, min: 44, max: quote.length <= 14 ? 200 : 136, lineHeight: lh, letterSpacingEm: -0.02 });
  const css = `
.page{position:absolute;inset:0;background:${t.accent};color:${t.onAccent}}
.ghost{position:absolute;right:84px;bottom:84px;color:${away(t.accent, t.onAccent, 0.09)}}
.frame{position:absolute;inset:44px;display:flex;flex-direction:column;align-items:center;justify-content:space-between;padding:78px 84px 62px;border:3px solid ${t.onAccent};text-align:center}
.sign{position:absolute;top:-34px;left:50%;margin-left:-88px;width:176px;height:70px;display:flex;align-items:center;justify-content:center;background:${t.accent}}
.headline{position:relative;flex:none;font-weight:600;font-size:30px;line-height:1.28;text-wrap:balance;color:${t.onAccent}}
.quote{position:relative;flex:none;width:800px;font-family:${SERIF_STACK};font-weight:600;font-size:${fit.size}px;line-height:${lh};letter-spacing:-.02em;text-wrap:balance;color:${t.onAccent}}
.mark{text-decoration:underline;text-decoration-thickness:.055em;text-underline-offset:.13em;text-decoration-skip-ink:none}
.subheadline{position:relative;flex:none;font-size:${underPx(under)}px;line-height:1.34;text-wrap:balance;color:${t.onAccent}}`;
  const body = html`<div class="page"><div class="ghost">${iconSvg(spec.heroIcon, quote, 420, 1)}</div><div class="frame"><div class="sign">${quoteMark(92)}</div>
${topic ? html`<div class="headline">${topic}</div>` : html`<i></i>`}<div class="quote">${marked(quote, spec.emphasis)}</div>${under ? html`<div class="subheadline">${under}</div>` : html`<i></i>`}</div></div>`;
  return { css, body };
}

function bubble(spec: ImageSpec, t: ImageTheme) {
  const { quote, topic, under } = partsOf(spec);
  const dark = t.mode === "dark";
  const page = mix(t.bg, t.accent, dark ? 0.3 : 0.2);
  const card = dark ? t.bg : "#FFFFFF";
  const lh = lineHeightFor(quote, 1.16, 1.4);
  const fit = fitText(quote, { width: 800, height: 530, min: 42, max: quote.length <= 14 ? 200 : 124, lineHeight: lh, letterSpacingEm: -0.03 });
  const css = `
.page{position:absolute;inset:0;background:${page} radial-gradient(${mix(page, t.accent, 0.26)} 3px,transparent 3.5px) 0 0/40px 40px}
.bubble{position:absolute;left:64px;right:64px;top:64px;height:752px;display:flex;flex-direction:column;justify-content:center;padding:64px 72px;border-radius:72px;background:${card};box-shadow:0 40px 80px -34px rgba(0,0,0,.45)}
.tail{position:absolute;left:150px;top:800px;color:${card}}
.badge{position:absolute;right:112px;top:30px;width:104px;height:104px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:${t.accent};color:${t.onAccent}}
.quote{text-wrap:pretty;font-weight:800;font-size:${fit.size}px;line-height:${lh};letter-spacing:-.03em;color:${t.text}}
.mark{color:${t.accent}}
.who{position:absolute;left:64px;right:64px;bottom:56px;height:120px;display:flex;align-items:center;gap:30px}
.face{flex:none;width:116px;height:116px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:${t.accent};color:${t.onAccent}}
.words{flex:1;min-width:0;display:flex;flex-direction:column;gap:6px}
.words>div{align-self:flex-start;padding:0 10px;background:${page}}
.headline{font-weight:800;font-size:34px;line-height:1.2;color:${t.text}}
.subheadline{font-size:${underPx(under) - 3}px;line-height:1.3;color:${mix(t.textMuted, t.text, dark ? 0.75 : 0.4)}}`;
  const body = html`<div class="page"><div class="tail"><svg viewBox="0 0 120 80" width="120" height="80" fill="currentColor"><path d="M0 0h110C104 40 66 72 6 80 28 58 30 30 0 0z"/></svg></div>
<div class="bubble"><div class="quote">${marked(quote, spec.emphasis)}</div></div><div class="badge">${quoteMark(50)}</div>
<div class="who"><div class="face">${iconSvg(spec.heroIcon, quote, 62)}</div><div class="words">${topic ? html`<div class="headline">${topic}</div>` : ""}${under ? html`<div class="subheadline">${under}</div>` : ""}</div></div></div>`;
  return { css, body };
}

const LAYOUTS = [marker, plate, bubble];

export const quoteCard: BrowserTemplate = ({ spec, theme }) => LAYOUTS[(spec.variant ?? 0) % LAYOUTS.length](spec, theme);
