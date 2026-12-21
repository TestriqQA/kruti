import { html, type SafeHtml } from "@/lib/render/html";
import { SERIF_STACK, mix } from "@/lib/render/document";
import { fitText, lineHeightFor, widthEm } from "@/lib/render/type";
import { iconSvg, noise } from "@/lib/render/parts";
import type { ImageSpec } from "@/lib/image-spec";
import type { ImageTheme } from "@/lib/image-themes";
import type { BrowserTemplate } from "@/lib/render/templates/types";

/**
 * editorial-cover: a cover story (headline), a masthead (core) and the smaller
 * cover lines (nodes).
 *
 *   0 magazine  - full colour cover, the masthead across the top
 *   1 newspaper - a front page in serif type, on newsprint
 *   2 journal   - a quiet cover: one block of colour, the story under it
 *
 * The publication is imaginary: no real title, date, price or issue number,
 * and a "Mockup" tag. Body copy is drawn as grey bars, never as invented text.
 */

const PAPER = "#F7F2E8";
const INK = "#1A1714";
const FADED = "#57504A";

/** Newsreader ExtraBold against the Inter widths lib/render/type.ts knows, measured: up to 6% wider, 18% in capitals. */
const SERIF = 1.07;
const SERIF_CAPS = 1.2;

/** The largest size at which the masthead stays on one line. */
function masthead(text: string, width: number, max: number, wider: number): number {
  return Math.min(max, Math.floor((width * 0.98) / (widthEm(text) * wider)));
}

const isLight = (hex: string) => parseInt(hex.slice(1, 3), 16) + parseInt(hex.slice(3, 5), 16) + parseInt(hex.slice(5, 7), 16) > 382;

/** Copy too small to read on a real page, as bars. */
function copyBars(seed: string, lines: number): SafeHtml {
  return html`<div class="bars">${noise(seed, lines).map((v, i) => html`<i style="width:${i === lines - 1 ? 45 + Math.round(v * 25) : 90 + Math.round(v * 10)}%"></i>`)}</div>`;
}

function magazine(spec: ImageSpec, t: ImageTheme) {
  const n = spec.nodes.length;
  const lh = lineHeightFor(spec.headline, 1);
  const title = fitText(spec.headline, { width: 960 / SERIF, height: 250, min: 52, max: 128, lineHeight: lh, letterSpacingEm: -0.03 });
  // The headline runs over the disc, so it moves away from the text colour, never towards it.
  const disc = mix(t.accent, isLight(t.onAccent) ? "#000000" : "#FFFFFF", isLight(t.onAccent) ? 0.14 : 0.3);
  const css = `
.cover{position:absolute;inset:0;overflow:hidden;background:${t.accent};color:${t.onAccent}}
.disc{position:absolute;right:-70px;top:210px;width:640px;height:640px;border-radius:50%;background:${disc}}
.art{position:absolute;right:58px;top:300px}
.mast{position:absolute;left:60px;right:60px;top:44px;display:flex;flex-direction:column;gap:14px}
.core{font-family:${SERIF_STACK};font-weight:800;font-size:${masthead((spec.core ?? "").toUpperCase(), 960, 150, SERIF_CAPS)}px;line-height:${lineHeightFor(spec.core ?? "", 1)};letter-spacing:-.02em;white-space:nowrap;text-align:center;text-transform:uppercase;color:${t.onAccent}}
.strap{display:flex;justify-content:space-between;padding-top:14px;border-top:4px solid ${t.onAccent};font-weight:600;font-size:21px;letter-spacing:.12em}
.lines{position:absolute;left:60px;width:400px;top:290px;height:350px;display:flex;flex-direction:column;justify-content:space-between}
.line{padding-left:20px;border-left:6px solid ${t.onAccent}}
.label{font-weight:600;font-size:${n >= 4 ? 28 : 33}px;line-height:1.2;color:${t.onAccent}}
.story{position:absolute;left:60px;right:60px;bottom:52px;display:flex;flex-direction:column;gap:18px}
.headline{font-family:${SERIF_STACK};font-weight:800;font-size:${title.size}px;line-height:${lh};letter-spacing:-.03em;text-wrap:balance;color:${t.onAccent}}
.subheadline{font-size:29px;line-height:1.35;color:${t.onAccent}}`;
  const body = html`<div class="cover"><div class="disc"></div><div class="art">${iconSvg(spec.heroIcon, spec.headline, 420, 1.1)}</div>
<div class="mast"><div class="core">${spec.core}</div><div class="strap"><span>SPECIAL ISSUE</span><span>MOCKUP</span></div></div>
<div class="lines">${spec.nodes.map((x) => html`<div class="line"><div class="label">${x}</div></div>`)}</div>
<div class="story"><div class="headline">${spec.headline}</div>${spec.subheadline ? html`<div class="subheadline">${spec.subheadline}</div>` : ""}</div></div>`;
  return { css, body };
}

function newspaper(spec: ImageSpec, t: ImageTheme) {
  const n = spec.nodes.length;
  const lh = lineHeightFor(spec.headline, 0.98, 1.2);
  const title = fitText(spec.headline, { width: 952 / SERIF, height: 250, min: 56, max: 120, lineHeight: lh, letterSpacingEm: -0.03 });
  const tone = t.mode === "dark" ? mix(t.accent, "#000000", 0.35) : t.accent;
  const css = `
.page{position:absolute;inset:0;overflow:hidden;display:flex;flex-direction:column;gap:20px;padding:38px 64px 0;background:${PAPER};color:${INK};font-family:${SERIF_STACK}}
.mast{flex:none;display:flex;flex-direction:column;gap:12px}
.core{font-weight:700;font-size:${masthead(spec.core ?? "", 930, 100, SERIF)}px;line-height:${lineHeightFor(spec.core ?? "", 1.06)};letter-spacing:-.01em;white-space:nowrap;text-align:center;color:${INK}}
.strap{display:flex;justify-content:space-between;padding:9px 0;border-top:5px solid ${INK};border-bottom:2px solid ${INK};font-weight:500;font-size:23px}
.headline{flex:none;font-weight:800;font-size:${title.size}px;line-height:${lh};letter-spacing:-.03em;text-align:center;text-wrap:balance;color:${INK}}
.subheadline{flex:none;font-size:32px;line-height:1.28;text-align:center;color:${FADED}}
.cols{flex:1;min-height:0;display:flex;gap:36px;padding-top:22px;border-top:2px solid ${INK}}
.main{flex:1;min-width:0;display:flex;flex-direction:column;gap:24px}
.photo{flex:none;height:236px;display:flex;align-items:center;justify-content:center;background:${mix(tone, PAPER, 0.8)};color:${tone}}
.copy{display:flex;gap:28px}
.bars{flex:1;display:flex;flex-direction:column;gap:13px}
.bars i{height:10px;background:#D3CABB}
.side{flex:none;width:368px;min-height:0;overflow:hidden;display:flex;flex-direction:column;padding-left:34px;border-left:2px solid ${INK}}
.side .bars{flex:none;padding-top:22px;border-top:2px solid #C9C0B2}
.inside{flex:none;padding-bottom:10px;font-weight:700;font-size:28px;color:${INK}}
.item{flex:none;padding:${n >= 4 ? 11 : 17}px 0;border-top:2px solid #C9C0B2}
.label{font-weight:600;font-size:${n >= 4 ? 28 : 33}px;line-height:1.14;color:${INK}}`;
  const body = html`<div class="page"><div class="mast"><div class="core">${spec.core}</div><div class="strap"><span>Special edition</span><span>Mockup</span></div></div>
<div class="headline">${spec.headline}</div>${spec.subheadline ? html`<div class="subheadline">${spec.subheadline}</div>` : ""}
<div class="cols"><div class="main"><div class="photo">${iconSvg(spec.heroIcon, spec.headline, 164, 1.5)}</div><div class="copy">${copyBars(spec.headline, 28)}${copyBars(spec.core ?? "", 28)}</div></div>
<div class="side"><div class="inside">Also inside</div>${spec.nodes.map((x) => html`<div class="item"><div class="label">${x}</div></div>`)}${copyBars(spec.nodes.join(" "), 24)}</div></div></div>`;
  return { css, body };
}

function journal(spec: ImageSpec, t: ImageTheme) {
  const wide = spec.nodes.length === 3;
  const lh = lineHeightFor(spec.headline, 1.02);
  const title = fitText(spec.headline, { width: 940, height: 238, min: 50, max: 104, lineHeight: lh, letterSpacingEm: -0.04 });
  const css = `
.page{position:absolute;inset:0;display:flex;flex-direction:column;gap:30px;padding:50px 64px 54px}
.mast{flex:none;display:flex;align-items:baseline;justify-content:space-between}
.core{font-weight:800;font-size:40px;letter-spacing:-.02em;color:${t.text}}
.tag{font-weight:600;font-size:19px;letter-spacing:.14em;color:${t.textMuted}}
.block{flex:1;min-height:0;position:relative;overflow:hidden;background:${t.accent};color:${t.onAccent}}
.disc{position:absolute;left:50%;top:50%;width:760px;height:760px;margin:-380px 0 0 -120px;border-radius:50%;background:${mix(t.accent, t.onAccent, 0.16)}}
.icon{position:absolute;right:120px;top:50%;margin-top:-150px}
.bar{position:absolute;left:0;top:0;bottom:0;width:120px;background:${mix(t.accent, "#000000", 0.16)}}
.headline{flex:none;font-weight:800;font-size:${title.size}px;line-height:${lh};letter-spacing:-.04em;text-wrap:balance;color:${t.text}}
.subheadline{flex:none;margin-top:-14px;font-size:29px;line-height:1.35;color:${t.textMuted}}
.lines{flex:none;display:grid;grid-template-columns:repeat(${wide ? 3 : 2},1fr);gap:18px 34px;padding-top:24px;border-top:4px solid ${t.text}}
.label{font-weight:600;font-size:${wide ? 26 : 28}px;line-height:1.24;color:${t.text}}`;
  const body = html`<div class="page"><div class="mast"><div class="core">${spec.core}</div><div class="tag">MOCKUP</div></div>
<div class="block"><div class="disc"></div><div class="bar"></div><div class="icon">${iconSvg(spec.heroIcon, spec.headline, 300, 1.3)}</div></div>
<div class="headline">${spec.headline}</div>${spec.subheadline ? html`<div class="subheadline">${spec.subheadline}</div>` : ""}
<div class="lines">${spec.nodes.map((x) => html`<div class="label">${x}</div>`)}</div></div>`;
  return { css, body };
}

const LAYOUTS = [magazine, newspaper, journal];

export const editorialCover: BrowserTemplate = ({ spec, theme }) => LAYOUTS[(spec.variant ?? 0) % LAYOUTS.length](spec, theme);
