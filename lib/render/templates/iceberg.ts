import { html, raw } from "@/lib/render/html";
import { mix, rgba } from "@/lib/render/document";
import { headlinePx } from "@/lib/render/type";
import type { ImageTheme } from "@/lib/image-themes";
import type { ImageSpec } from "@/lib/image-spec";
import type { BrowserTemplate } from "@/lib/render/templates/types";

/**
 * iceberg: what everyone sees over what carries it.
 *
 *   0 berg   - one centred iceberg, the hidden items on its underwater face
 *   1 chart  - the berg on the right, both lists read down the left
 *   2 blocks - the berg as stacked slabs that widen with depth
 *
 * Text never sits straight on the drawing: every string has a solid background
 * of its own (sky, water, a pill or a slab), so its contrast can be checked.
 */

/** Ink on ice, whatever the palette. */
const DEEP_INK = "#0F1B2A";

function sea(t: ImageTheme) {
  // Always sea-blue, leaning towards the palette: water in a rust or pink accent does not read as water.
  const tone = mix(t.accent, "#1F6FA8", 0.65);
  const water = mix(tone, "#07131F", 0.6);
  return {
    water,
    deep: mix(water, "#000000", 0.4),
    ice: "#FFFFFF",
    iceShade: mix(tone, "#FFFFFF", 0.72),
    iceDeep: mix(tone, "#FFFFFF", 0.4),
  };
}

const sides = (spec: ImageSpec): [string, string] => spec.sideLabels ?? ["Visible", "Hidden"];

const WAVE = "M0 14 Q 45 0 90 14 T 180 14 T 270 14 T 360 14 T 450 14 T 540 14 T 630 14 T 720 14 T 810 14 T 900 14 T 990 14 T 1080 14";

function berg(spec: ImageSpec, t: ImageTheme) {
  const c = sea(t);
  const [seen, hidden] = sides(spec);
  const line = 452;
  const css = `
.water{position:absolute;left:0;right:0;top:${line}px;bottom:0;background:${c.water}}
.art{position:absolute;inset:0}
.head{position:absolute;left:70px;top:62px;width:940px;display:flex;flex-direction:column;gap:12px}
.headline{font-weight:800;font-size:${headlinePx(spec.headline, 920, 132, 74, 38)}px;line-height:1.06;letter-spacing:-.025em;color:${t.text}}
.subheadline{width:560px;font-size:27px;line-height:1.32;color:${t.textMuted}}
.tag{position:absolute;left:70px;font-weight:800;font-size:25px;letter-spacing:.1em;text-transform:uppercase}
.up{top:${line - 58}px;color:${t.accent}}
.down{top:${line + 26}px;left:58px;padding:4px 12px;background:${c.water};color:#FFFFFF}
.tips{position:absolute;left:660px;top:${line - 28}px;width:360px;transform:translateY(-100%);display:flex;flex-direction:column;align-items:flex-start;gap:9px}
.tip{padding:7px 20px;border-radius:12px;background:${t.surface};border:2px solid ${t.accent};font-weight:600;font-size:26px;line-height:1.25;color:${t.text}}
.mass{position:absolute;left:210px;width:660px;top:${line + 72}px;height:470px;display:flex;flex-direction:column;align-items:center;justify-content:space-evenly}
.item{padding:12px 28px;border-radius:14px;background:#FFFFFF;font-weight:800;font-size:${spec.nodes.length >= 5 ? 33 : 36}px;line-height:1.2;letter-spacing:-.01em;color:${DEEP_INK};box-shadow:0 8px 18px rgba(0,0,0,.2)}
`;
  const art = `<svg width="1080" height="1080" viewBox="0 0 1080 1080" fill="none">
<path d="M0 ${line} H1080 V1080 H0Z" fill="url(#w)"/>
<path d="M400 ${line} L452 352 L516 290 L574 344 L642 ${line}Z" fill="${c.ice}" stroke="${rgba(t.text, 0.16)}" stroke-width="2"/>
<path d="M516 290 L574 344 L642 ${line} L530 ${line} L546 374Z" fill="${c.iceShade}"/>
<path d="M352 ${line} L176 566 L104 700 L196 872 L372 1012 L560 1052 L742 988 L900 836 L968 672 L872 548 L690 ${line}Z" fill="${c.iceDeep}" fill-opacity=".92"/>
<path d="M560 1052 L742 988 L900 836 L968 672 L872 548 L690 ${line} L600 ${line} L640 760Z" fill="${mix(c.iceDeep, c.water, 0.35)}" fill-opacity=".9"/>
<path d="M352 ${line} L176 566 L104 700 L330 624 L430 ${line}Z" fill="${c.iceShade}" fill-opacity=".75"/>
<g transform="translate(0 ${line - 14})"><path d="${WAVE}" stroke="#FFFFFF" stroke-opacity=".9" stroke-width="6"/></g>
<defs><linearGradient id="w" x1="0" y1="${line}" x2="0" y2="1080" gradientUnits="userSpaceOnUse"><stop stop-color="${c.water}"/><stop offset="1" stop-color="${c.deep}"/></linearGradient></defs></svg>`;
  const body = html`
<div class="water"></div>
<div class="art">${raw(art)}</div>
<div class="head">
  <div class="headline">${spec.headline}</div>
  ${spec.subheadline ? html`<div class="subheadline">${spec.subheadline}</div>` : ""}
</div>
<div class="tag up">${seen}</div>
<div class="tips">${(spec.tip ?? []).map((x) => html`<div class="tip">${x}</div>`)}</div>
<div class="tag down">${hidden}</div>
<div class="mass">${spec.nodes.map((x) => html`<div class="item">${x}</div>`)}</div>`;
  return { css, body };
}

function chart(spec: ImageSpec, t: ImageTheme) {
  const c = sea(t);
  const [seen, hidden] = sides(spec);
  const line = 500;
  const css = `
.sky{position:absolute;left:0;right:0;top:0;height:${line}px;background:${t.bg};padding:62px 70px 0}
.water{position:absolute;left:0;right:0;top:${line}px;bottom:0;background:${c.water};padding:44px 70px 44px;display:flex;flex-direction:column;gap:18px}
.art{position:absolute;inset:0}
.headline{width:940px;font-weight:800;font-size:${headlinePx(spec.headline, 920, 140, 74)}px;line-height:1.05;letter-spacing:-.025em;color:${t.text}}
.subheadline{margin-top:12px;width:620px;font-size:27px;line-height:1.32;color:${t.textMuted}}
.tag{font-weight:800;font-size:24px;letter-spacing:.12em;text-transform:uppercase}
.above{position:absolute;left:70px;bottom:34px;width:520px;display:flex;flex-direction:column;gap:6px}
.tip{font-weight:600;font-size:31px;line-height:1.22;color:${t.text}}
.list{flex:1;min-height:0;width:540px;display:flex;flex-direction:column}
.item{flex:1;min-height:0;display:flex;align-items:center;border-top:2px solid ${rgba("#FFFFFF", 0.28)};font-weight:800;font-size:${spec.nodes.length >= 5 ? 34 : 41}px;line-height:1.12;letter-spacing:-.015em;color:#FFFFFF}
`;
  const art = `<svg width="1080" height="1080" viewBox="0 0 1080 1080" fill="none">
<path d="M738 ${line} L782 392 L836 316 L892 374 L946 ${line}Z" fill="${c.ice}" stroke="${rgba(t.text, 0.18)}" stroke-width="2"/>
<path d="M836 316 L892 374 L946 ${line} L850 ${line} L862 402Z" fill="${c.iceShade}"/>
<path d="M712 ${line} L636 640 L690 806 L770 940 L846 1034 L934 916 L1016 760 L1040 610 L974 ${line}Z" fill="${c.iceDeep}"/>
<path d="M846 1034 L934 916 L1016 760 L1040 610 L974 ${line} L880 ${line} L852 748Z" fill="${mix(c.iceDeep, c.water, 0.42)}"/>
<path d="M712 ${line} L636 640 L772 612 L806 ${line}Z" fill="${c.iceShade}"/>
<g transform="translate(0 ${line - 14})"><path d="${WAVE}" stroke="${c.water}" stroke-width="16"/><path d="${WAVE}" stroke="#FFFFFF" stroke-opacity=".85" stroke-width="5"/></g></svg>`;
  const body = html`
<div class="sky">
  <div class="headline">${spec.headline}</div>
  ${spec.subheadline ? html`<div class="subheadline">${spec.subheadline}</div>` : ""}
  <div class="above">
    <div class="tag" style="color:${t.accent}">${seen}</div>
    ${(spec.tip ?? []).map((x) => html`<div class="tip">${x}</div>`)}
  </div>
</div>
<div class="water">
  <div class="tag" style="color:#FFFFFF">${hidden}</div>
  <div class="list">${spec.nodes.map((x) => html`<div class="item"><div>${x}</div></div>`)}</div>
</div>
<div class="art">${raw(art)}</div>`;
  return { css, body };
}

function blocks(spec: ImageSpec, t: ImageTheme) {
  const c = sea(t);
  const [seen, hidden] = sides(spec);
  const tip = spec.tip ?? [];
  const n = spec.nodes.length;
  const line = 490;
  const slab = Math.min(138, Math.floor(490 / n) - 10);
  const widths = [700, 860, 940, 800, 640];
  const css = `
.sky{position:absolute;left:0;right:0;top:0;height:${line}px;background:${t.bg};display:flex;flex-direction:column;align-items:center;padding:56px 70px 0;text-align:center}
.water{position:absolute;left:0;right:0;top:${line}px;bottom:0;background:${c.water};display:flex;flex-direction:column;align-items:center;gap:10px;padding-top:32px}
.headline{width:940px;font-weight:800;font-size:${headlinePx(spec.headline, 900, tip.length >= 3 ? 84 : 140, 72, 40)}px;line-height:1.05;letter-spacing:-.025em;color:${t.text}}
.subheadline{margin-top:10px;font-size:27px;line-height:1.3;color:${t.textMuted}}
.peak{position:absolute;left:0;right:0;bottom:16px;display:flex;flex-direction:column;align-items:center;gap:8px}
.tip{padding:0 40px;height:${tip.length >= 3 ? 52 : 68}px;display:flex;align-items:center;justify-content:center;background:${t.accent};color:${t.onAccent};font-weight:800;font-size:${tip.length >= 3 ? 27 : 33}px;clip-path:polygon(18px 0,calc(100% - 18px) 0,100% 100%,0 100%)}
.slab{height:${slab}px;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:${n >= 5 ? 35 : 40}px;letter-spacing:-.015em;color:${DEEP_INK};clip-path:polygon(0 0,100% 0,calc(100% - 14px) 100%,14px 100%)}
.tag{position:absolute;left:44px;font-weight:800;font-size:24px;letter-spacing:.12em;text-transform:uppercase}
.wave{position:absolute;left:0;top:${line - 14}px}
`;
  const body = html`
<div class="sky">
  <div class="headline">${spec.headline}</div>
  ${spec.subheadline ? html`<div class="subheadline">${spec.subheadline}</div>` : ""}
  <div class="tag" style="bottom:30px;color:${t.accent}">${seen}</div>
  <div class="peak">${tip.map((x, i) => html`<div class="tip" style="min-width:${(tip.length >= 3 ? 280 : 330) + i * 80}px">${x}</div>`)}</div>
</div>
<div class="water">
  ${spec.nodes.map(
    (x, i) => html`<div class="slab" style="width:${widths[i % widths.length]}px;background:${mix("#FFFFFF", c.iceDeep, (i * 0.8) / Math.max(1, n - 1))}">${x}</div>`
  )}
  <div class="tag" style="bottom:22px;color:#FFFFFF">${hidden}</div>
</div>
<div class="wave">${raw(`<svg width="1080" height="28" fill="none"><path d="${WAVE}" stroke="${c.water}" stroke-width="14"/><path d="${WAVE}" stroke="#FFFFFF" stroke-opacity=".8" stroke-width="4"/></svg>`)}</div>`;
  return { css, body };
}

const LAYOUTS = [berg, chart, blocks];

export const iceberg: BrowserTemplate = ({ spec, theme }) => LAYOUTS[(spec.variant ?? 0) % LAYOUTS.length](spec, theme);
