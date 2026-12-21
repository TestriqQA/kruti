import { html, raw, type SafeHtml } from "@/lib/render/html";
import { FONT_STACK, MONO_STACK, mix, rgba } from "@/lib/render/document";
import { fitText } from "@/lib/render/type";
import { head, headCss, labelPx, noise } from "@/lib/render/parts";
import type { ImageSpec } from "@/lib/image-spec";
import type { ImageTheme } from "@/lib/image-themes";
import type { BrowserTemplate } from "@/lib/render/templates/types";

/**
 * receipt-mockup: line items (nodes), what each one cost (markers) and the
 * total (core).
 *
 *   0 till    - a till receipt with torn edges and a bar code
 *   1 invoice - an office invoice, the total in a solid block
 *   2 split   - the total set huge, the items on a slip beside it
 *
 * No shop, address, date or tax line, and a "Mockup" tag: it must never pass
 * for a real document. The bar code is noise, not a code.
 */

const INK = "#1C1917";
const GREY = "#57534E";

/** JetBrains Mono sets every character 0.6em wide. */
function monoPx(text: string, width: number, max: number, min: number): number {
  return Math.max(min, Math.min(max, Math.floor(width / (Math.max(1, Array.from(text).length) * 0.6))));
}

function barcode(seed: string, width: number, height: number, color: string): SafeHtml {
  let x = 0;
  const bars: string[] = [];
  for (const v of noise(seed, 200)) {
    const w = 3 + Math.floor(v * 4) * 2;
    if (x + w > width) break;
    bars.push(`M${x} 0h${w}v${height}h-${w}z`);
    x += w + 4 + Math.floor((v * 100) % 3) * 3;
  }
  return html`<svg viewBox="0 0 ${x} ${height}" width="${width}" height="${height}" preserveAspectRatio="none"><path d="${bars.join("")}" fill="${color}"/></svg>`;
}

/** The torn edge of a paper strip, `teeth` points across. */
function torn(width: number, teeth: number, up: boolean): SafeHtml {
  const w = width / teeth;
  const tips = Array.from({ length: teeth }, (_, i) => `L${((i + 0.5) * w).toFixed(1)} ${up ? 0 : 22}L${((i + 1) * w).toFixed(1)} ${up ? 22 : 0}`);
  return raw(`<svg viewBox="0 0 ${width} 22" width="${width}" height="22" style="display:block;flex:none"><path d="M0 ${up ? 22 : 0}${tips.join("")}z" fill="#FFFFFF"/></svg>`);
}

function rows(spec: ImageSpec): SafeHtml[] {
  return spec.nodes.map((label, i) => html`<div class="row"><div class="label">${label}</div><div class="amount">${spec.markers?.[i] ?? ""}</div></div>`);
}

function till(spec: ImageSpec, t: ImageTheme) {
  const n = spec.nodes.length;
  const tight = n >= 5 || (n === 4 && spec.nodes.some((x) => x.length > 20));
  const css = `
.desk{position:absolute;inset:0;background:${t.mode === "dark" ? t.bg : mix(t.accent, t.bg, 0.35)}}
.slip{position:absolute;left:170px;width:740px;top:40px;bottom:40px;display:flex;flex-direction:column;filter:drop-shadow(0 26px 40px rgba(0,0,0,.32))}
.paper{flex:1;min-height:0;overflow:hidden;display:flex;flex-direction:column;gap:${tight ? 20 : 26}px;padding:24px 50px 22px;background:#FFFFFF;color:${INK};font-family:${MONO_STACK}}
.kind{flex:none;display:flex;justify-content:space-between;font-weight:600;font-size:22px;letter-spacing:.18em;color:${GREY}}
${headCss(spec, t, { width: 610, height: 124, max: 54, color: INK, muted: GREY, center: true })}
.head{font-family:${FONT_STACK}}
.subheadline{font-size:25px}
.cut{flex:none;height:0;border-top:4px dashed #A8A29E}
.list{flex:1;min-height:0;overflow:hidden;display:flex;flex-direction:column;justify-content:space-evenly}
.row{flex:none;display:flex;align-items:baseline;justify-content:space-between;gap:26px}
.label{flex:1;min-width:0;font-weight:500;font-size:${tight ? 28 : 34}px;line-height:1.24;color:${INK}}
.amount{flex:none;font-weight:700;font-size:${tight ? 28 : 34}px;line-height:1.24;white-space:nowrap;color:${INK}}
.sum{flex:none;display:flex;align-items:center;justify-content:space-between;gap:30px;font-weight:800}
.sum b{font-size:44px;letter-spacing:.04em}
.core{font-size:${monoPx(spec.core ?? "", 430, 66, 36)}px;line-height:1.1;white-space:nowrap;color:${INK}}
.code{flex:none;display:flex;justify-content:center}`;
  const body = html`<div class="desk"></div><div class="slip">${torn(740, 26, true)}<div class="paper"><div class="kind"><span>RECEIPT</span><span>MOCKUP</span></div>${head(spec)}<div class="cut"></div><div class="list">${rows(
    spec
  )}</div><div class="cut"></div><div class="sum"><b>TOTAL</b><div class="core">${spec.core}</div></div><div class="cut"></div><div class="code">${barcode(spec.headline, 520, tight ? 60 : 84, INK)}</div></div>${torn(740, 26, false)}</div>`;
  return { css, body };
}

function invoice(spec: ImageSpec, t: ImageTheme) {
  const n = spec.nodes.length;
  const size = labelPx(spec.nodes, 540, n >= 5 ? 42 : 90, n >= 5 ? 32 : 37, 27);
  const css = `
.desk{position:absolute;inset:0;background:${t.accent}}
.sheet{position:absolute;left:78px;right:78px;top:64px;bottom:0;display:flex;flex-direction:column;background:#FFFFFF;border-radius:10px 10px 0 0;overflow:hidden;box-shadow:0 30px 70px rgba(0,0,0,.3)}
.top{flex:none;display:flex;flex-direction:column;gap:26px;padding:50px 60px 34px}
.kind{display:flex;justify-content:space-between;align-items:center;font-weight:800;font-size:25px;letter-spacing:.16em;color:${GREY}}
.kind span:last-child{font-size:17px}
${headCss(spec, t, { width: 780, height: 144, max: 66, color: INK, muted: GREY })}
.cols{flex:none;display:flex;justify-content:space-between;margin:0 60px;padding:14px 0;border-top:4px solid ${INK};border-bottom:2px solid #D6D3D1;font-weight:600;font-size:22px;color:${GREY}}
.list{flex:1;min-height:0;overflow:hidden;margin:0 60px;display:flex;flex-direction:column}
.row{flex:1 1 0;min-height:0;display:flex;align-items:center;justify-content:space-between;gap:30px;border-bottom:2px solid #E7E5E4}
.row:last-child{border-bottom:0}
.label{flex:1;min-width:0;font-weight:600;font-size:${size}px;line-height:1.2;color:${INK}}
.amount{flex:none;font-weight:800;font-size:${n >= 5 ? 32 : 37}px;white-space:nowrap;font-variant-numeric:tabular-nums;color:${INK}}
.sum{flex:none;height:206px;display:flex;align-items:center;justify-content:space-between;gap:40px;padding:0 60px;background:${INK};color:#FFFFFF}
.sum b{font-weight:600;font-size:38px}
.core{font-weight:800;font-size:${fitText(spec.core ?? "", { width: 560, height: 120, min: 44, max: 100, lineHeight: 1.1 }).size}px;line-height:1.1;letter-spacing:-.03em;white-space:nowrap;color:#FFFFFF}`;
  const body = html`<div class="desk"></div><div class="sheet"><div class="top"><div class="kind"><span>INVOICE</span><span>MOCKUP</span></div>${head(spec)}</div><div class="cols"><span>Item</span><span>Amount</span></div><div class="list">${rows(
    spec
  )}</div><div class="sum"><b>Total</b><div class="core">${spec.core}</div></div></div>`;
  return { css, body };
}

function split(spec: ImageSpec, t: ImageTheme) {
  const n = spec.nodes.length;
  const dark = t.mode === "dark";
  const paper = dark ? t.surface : "#FFFFFF";
  const css = `
.left{position:absolute;left:0;top:0;bottom:0;width:480px;display:flex;flex-direction:column;justify-content:space-between;padding:74px 44px 70px 60px;background:${t.accent}}
${headCss(spec, t, { width: 376, height: 400, max: 62, color: t.onAccent, muted: t.onAccent })}
.big{display:flex;flex-direction:column;gap:10px;color:${t.onAccent}}
.big b{font-weight:600;font-size:32px}
.core{font-weight:800;font-size:${fitText(spec.core ?? "", { width: 376, height: 260, min: 34, max: 124, lineHeight: 1.02, letterSpacingEm: -0.04 }).size}px;line-height:1.02;letter-spacing:-.04em;color:${t.onAccent}}
.slip{position:absolute;left:528px;right:48px;top:74px;bottom:70px;display:flex;flex-direction:column;border-radius:18px;background:${paper};border:1.5px solid ${t.border};box-shadow:0 24px 50px -14px ${rgba("#000000", dark ? 0.6 : 0.25)}}
.kind{flex:none;display:flex;justify-content:space-between;padding:28px 38px;border-bottom:4px dashed ${mix(paper, t.text, 0.25)};font-family:${MONO_STACK};font-weight:600;font-size:19px;letter-spacing:.14em;color:${t.textMuted}}
.list{flex:1;min-height:0;overflow:hidden;display:flex;flex-direction:column;padding:0 38px}
.row{flex:1 1 0;min-height:0;display:flex;flex-direction:column;justify-content:center;gap:${n >= 5 ? 4 : 8}px;border-bottom:2px solid ${t.border}}
.row:last-child{border-bottom:0}
.label{font-size:${n >= 5 ? 27 : 30}px;line-height:1.24;color:${t.textMuted}}
.amount{font-weight:800;font-size:${n >= 5 ? 42 : n === 4 ? 50 : 58}px;line-height:1.1;letter-spacing:-.02em;white-space:nowrap;color:${t.text}}`;
  const body = html`<div class="left">${head(spec)}<div class="big"><b>Total</b><div class="core">${spec.core}</div></div></div><div class="slip"><div class="kind"><span>RECEIPT</span><span>MOCKUP</span></div><div class="list">${rows(spec)}</div></div>`;
  return { css, body };
}

const LAYOUTS = [till, invoice, split];

export const receipt: BrowserTemplate = ({ spec, theme }) => LAYOUTS[(spec.variant ?? 0) % LAYOUTS.length](spec, theme);
