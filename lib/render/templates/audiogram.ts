import { html, raw, type SafeHtml } from "@/lib/render/html";
import { initialsOf, mix } from "@/lib/render/document";
import { fitText, lineHeightFor } from "@/lib/render/type";
import { marked, noise } from "@/lib/render/parts";
import type { ImageSpec } from "@/lib/image-spec";
import type { ImageTheme } from "@/lib/image-themes";
import type { BrowserTemplate, BrowserTemplateInput } from "@/lib/render/templates/types";

/**
 * audiogram: one spoken line (bodyText) over a sound wave, its topic
 * (headline) as the title.
 *
 *   0 wave    - the line on the page, a wide wave along the foot
 *   1 ring    - a wave bent round a microphone, the line below it
 *   2 caption - the line as video captions beside a tall wave
 *
 * The wave is decoration, drawn from the words, not from a recording. So there
 * is no play button, time or progress: a still image must not look playable.
 */

const MIC = '<rect x="9" y="2.5" width="6" height="11.5" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21.5M8.5 21.5h7"/>';

function mic(size: number): SafeHtml {
  return raw(`<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${MIC}</svg>`);
}

/** Bar heights, 0..1: slow swells with quick detail, as speech looks. */
function levels(seed: string, count: number): number[] {
  const r = noise(seed, count + 2);
  return Array.from({ length: count }, (_, i) => {
    const swell = 0.5 + 0.5 * Math.sin(i * 0.31 + r[count] * 6) * Math.cos(i * 0.115 + r[count + 1] * 6);
    return Math.min(1, Math.max(0.08, (0.22 + 0.78 * swell) * (0.35 + 0.65 * r[i])));
  });
}

function speaker(author: BrowserTemplateInput["author"]): SafeHtml | string {
  const name = (author?.name ?? "").trim();
  return name ? html`<div class="who"><div class="avatar">${initialsOf(name)}</div><div class="name">${name}</div></div>` : "";
}

function whoCss(fg: string, bg: string, text: string): string {
  return `
.who{display:flex;align-items:center;gap:18px;min-width:0}
.avatar{flex:none;width:64px;height:64px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:${fg};color:${bg};font-weight:800;font-size:25px}
.name{font-weight:600;font-size:29px;color:${text};white-space:nowrap;overflow:hidden;text-overflow:ellipsis}`;
}

function wave(spec: ImageSpec, t: ImageTheme, author: BrowserTemplateInput["author"]) {
  const lh = lineHeightFor(spec.bodyText, 1.14);
  const quote = fitText(spec.bodyText, { width: 936, height: 470, min: 40, max: 92, lineHeight: lh, letterSpacingEm: -0.03 });
  const bars = levels(spec.bodyText, 54);
  const css = `
.page{position:absolute;left:72px;right:72px;top:66px;height:706px;display:flex;flex-direction:column;gap:34px}
.top{flex:none;display:flex;align-items:center;gap:24px}
.mic{flex:none;width:84px;height:84px;border-radius:24px;display:flex;align-items:center;justify-content:center;background:${t.accent};color:${t.onAccent}}
.titles{min-width:0;display:flex;flex-direction:column;gap:5px}
.headline{font-weight:800;font-size:35px;line-height:1.2;letter-spacing:-.01em;color:${t.text}}
.subheadline{font-size:25px;line-height:1.3;color:${t.textMuted}}
.hold{flex:1;min-height:0;display:flex;align-items:center}
.quote{font-weight:800;font-size:${quote.size}px;line-height:${lh};letter-spacing:-.03em;text-wrap:balance;color:${t.text}}
.mark{color:${t.accent}}
.foot{position:absolute;left:0;right:0;bottom:0;height:290px;background:${t.accent}}
.bars{position:absolute;left:72px;right:72px;top:36px;height:${author?.name ? 132 : 218}px;display:flex;align-items:center;justify-content:space-between}
.bars i{width:9px;border-radius:5px;background:${t.onAccent}}
.by{position:absolute;left:72px;right:72px;bottom:32px}
${whoCss(t.onAccent, t.accent, t.onAccent)}`;
  const body = html`<div class="page"><div class="top"><div class="mic">${mic(48)}</div><div class="titles"><div class="headline">${spec.headline}</div>${
    spec.subheadline ? html`<div class="subheadline">${spec.subheadline}</div>` : ""
  }</div></div><div class="hold"><div class="quote">${marked(spec.bodyText, spec.emphasis)}</div></div></div>
<div class="foot"><div class="bars">${bars.map((v) => html`<i style="height:${Math.round(v * 100)}%"></i>`)}</div><div class="by">${speaker(author)}</div></div>`;
  return { css, body };
}

function ring(spec: ImageSpec, t: ImageTheme, author: BrowserTemplateInput["author"]) {
  const lh = lineHeightFor(spec.bodyText, 1.2);
  // Three long texts and the full ring do not share one square: the ring gives way.
  const crowded = spec.bodyText.length > 100 || spec.headline.length + spec.subheadline.length > 100;
  const size = crowded ? 316 : 420;
  const quote = fitText(spec.bodyText, { width: 900, height: crowded ? 390 : 330, min: 38, max: 72, lineHeight: lh, letterSpacingEm: -0.025 });
  const bars = levels(spec.bodyText, 72);
  const spokes = bars.map((_, i) => {
    // Two halves mirrored, so the ring has no seam where the wave would restart.
    const v = bars[i < 36 ? i : 71 - i];
    const a = (i / 72) * Math.PI * 2;
    const at = (r: number) => `${(210 + Math.cos(a) * r).toFixed(1)} ${(210 + Math.sin(a) * r).toFixed(1)}`;
    return `M${at(112)}L${at(126 + v * 78)}`;
  });
  const css = `
.field{position:absolute;inset:0;background:${t.accent};display:flex;flex-direction:column;align-items:center;padding:52px 72px 54px;color:${t.onAccent}}
.ring{flex:none;position:relative;width:${size}px;height:${size}px}
.wave{position:absolute;left:0;top:0}
.core{position:absolute;left:${size * 0.281}px;top:${size * 0.281}px;width:${size * 0.438}px;height:${size * 0.438}px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:${t.onAccent};color:${t.accent}}
.headline{flex:none;margin-top:10px;font-weight:600;font-size:33px;line-height:1.25;text-align:center;color:${t.onAccent}}
.hold{flex:1;min-height:0;display:flex;align-items:center}
.quote{font-weight:800;font-size:${quote.size}px;line-height:${lh};letter-spacing:-.025em;text-align:center;text-wrap:balance;color:${t.onAccent}}
.mark{padding:0 .14em .04em;margin:0 -.04em;border-radius:.16em;background:${t.onAccent};color:${t.accent};box-decoration-break:clone;-webkit-box-decoration-break:clone}
.subheadline{flex:none;font-size:27px;line-height:1.3;text-align:center;color:${t.onAccent}}
.by{flex:none;margin-top:18px}
${whoCss(t.onAccent, t.accent, t.onAccent)}
.avatar{width:54px;height:54px;font-size:21px}`;
  const body = html`<div class="field"><div class="ring"><svg class="wave" viewBox="0 0 420 420" width="${size}" height="${size}"><path d="${spokes.join("")}" stroke="currentColor" stroke-width="8" stroke-linecap="round" fill="none"/></svg><div class="core">${mic(crowded ? 74 : 96)}</div></div>
<div class="headline">${spec.headline}</div><div class="hold"><div class="quote">${marked(spec.bodyText, spec.emphasis)}</div></div>${
    spec.subheadline ? html`<div class="subheadline">${spec.subheadline}</div>` : ""
  }${author?.name ? html`<div class="by">${speaker(author)}</div>` : ""}</div>`;
  return { css, body };
}

function caption(spec: ImageSpec, t: ImageTheme, author: BrowserTemplateInput["author"]) {
  const lh = lineHeightFor(spec.bodyText, 1.42);
  const quote = fitText(spec.bodyText, { width: 664, height: 640, min: 36, max: 76, lineHeight: lh, letterSpacingEm: -0.02 });
  const bars = levels(spec.bodyText, 46);
  const dark = t.mode === "dark";
  const base = dark ? t.bg : mix(t.accent, "#0B0F18", 0.82);
  const tone = dark ? t.accent : mix(t.accent, "#FFFFFF", 0.45);
  const css = `
.field{position:absolute;inset:0;background:${base}}
.tall{position:absolute;left:0;top:0;bottom:0;width:236px;background:${t.accent};display:flex;flex-direction:column;align-items:center;justify-content:space-between;padding:52px 0}
.tall i{height:9px;border-radius:5px;background:${t.onAccent}}
.page{position:absolute;left:304px;right:64px;top:68px;bottom:62px;display:flex;flex-direction:column;gap:30px}
.top{flex:none;display:flex;align-items:center;gap:20px;color:${tone}}
.top svg{flex:none}
.headline{font-weight:800;font-size:33px;line-height:1.22;color:#FFFFFF}
.hold{flex:1;min-height:0;display:flex;align-items:center}
.quote{font-weight:800;font-size:${quote.size}px;line-height:${lh};letter-spacing:-.02em;color:#12151C}
.quote span{padding:.06em .18em .1em;background:#FFFFFF;color:#12151C;box-decoration-break:clone;-webkit-box-decoration-break:clone}
.quote .mark{background:${t.accent};color:${t.onAccent}}
.subheadline{flex:none;font-size:27px;line-height:1.35;color:#FFFFFF}
.by{flex:none}
${whoCss("#FFFFFF", "#12151C", "#FFFFFF")}`;
  const body = html`<div class="field"><div class="tall">${bars.map((v) => html`<i style="width:${Math.round(v * 78)}%"></i>`)}</div>
<div class="page"><div class="top">${mic(54)}<div class="headline">${spec.headline}</div></div><div class="hold"><div class="quote">${marked(spec.bodyText, spec.emphasis)}</div></div>${
    spec.subheadline ? html`<div class="subheadline">${spec.subheadline}</div>` : ""
  }${author?.name ? html`<div class="by">${speaker(author)}</div>` : ""}</div></div>`;
  return { css, body };
}

const LAYOUTS = [wave, ring, caption];

export const audiogram: BrowserTemplate = ({ spec, theme, author }) => LAYOUTS[(spec.variant ?? 0) % LAYOUTS.length](spec, theme, author);
