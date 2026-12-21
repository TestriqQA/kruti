import { html, type SafeHtml } from "@/lib/render/html";
import { away, mix } from "@/lib/render/document";
import { fitText, lineHeightFor, widthEm } from "@/lib/render/type";
import { iconSvg, labelPx, noise } from "@/lib/render/parts";
import type { ImageSpec } from "@/lib/image-spec";
import type { ImageTheme } from "@/lib/image-themes";
import type { BrowserTemplate } from "@/lib/render/templates/types";

/**
 * event-banner: an announcement (headline), its details (nodes: when, where,
 * for whom) and one call to action (the first card).
 *
 *   0 rays   - a poster with light behind the title
 *   1 ticket - an admission ticket, the details on its stub
 *   2 badge  - a pass on a lanyard
 *
 * Nothing is added that the post did not say: no date, seat or price.
 */

function title(spec: ImageSpec, o: { width: number; height: number; max: number; min?: number }) {
  const lh = lineHeightFor(spec.headline, 1.02, 1.24);
  const { size } = fitText(spec.headline, { width: o.width, height: o.height, min: o.min ?? 44, max: o.max, lineHeight: lh, letterSpacingEm: -0.035 });
  return `font-weight:800;font-size:${size}px;line-height:${lh};letter-spacing:-.035em;text-wrap:balance`;
}

/** Height the supporting line takes at this size and width, its gap included. */
const subH = (spec: ImageSpec, px: number, width: number) =>
  spec.subheadline ? Math.ceil((spec.subheadline.length * px * 0.56) / width) * Math.ceil(px * 1.34) + 22 : 0;

/** The largest picture that leaves the title at least `want` of the room, and what the title then gets. */
function share(room: number, icons: number[], want: number): { icon: number; titleH: number } {
  const icon = icons.find((x) => room - x >= want) ?? icons[icons.length - 1];
  return { icon, titleH: Math.max(90, room - icon) };
}

const headOf = (spec: ImageSpec) => html`<div class="head"><div class="headline">${spec.headline}</div>${spec.subheadline ? html`<div class="subheadline">${spec.subheadline}</div>` : ""}</div>`;

const ctaPx = (text: string, width: number, max: number) => Math.min(max, Math.floor(width / Math.max(1, widthEm(text))));

const details = (spec: ImageSpec, icon: number): SafeHtml | "" =>
  spec.nodes.length > 0 ? html`<div class="details">${spec.nodes.map((x, i) => html`<div class="detail">${iconSvg(spec.icons[i], x, icon)}<div class="label">${x}</div></div>`)}</div>` : "";

function rays(spec: ImageSpec, t: ImageTheme) {
  const n = spec.nodes.length;
  const cta = spec.cards[0] ?? "";
  // Rows the details wrap to, from their widths.
  const px = n > 3 ? 27 : 31;
  let [rows, x] = [n > 0 ? 1 : 0, 0];
  for (const label of spec.nodes) {
    const w = widthEm(label) * px + 114;
    if (x > 0 && x + w > 936) [rows, x] = [rows + 1, 0];
    x += w;
  }
  const { icon, titleH } = share(1080 - 136 - 110 - rows * 86 - (cta ? 112 : 0) - subH(spec, 34, 860), [184, 130, 96], 260);
  const beam = away(t.accent, t.onAccent, 0.12);
  const css = `
.page{position:absolute;inset:0;overflow:hidden;display:flex;flex-direction:column;align-items:center;justify-content:space-between;padding:66px 72px 70px;background:${t.accent};color:${t.onAccent};text-align:center}
.beams{position:absolute;left:-460px;top:-740px;width:2000px;height:2000px;border-radius:50%;background:repeating-conic-gradient(${beam} 0 9deg,transparent 9deg 18deg)}
.page>div:not(.beams){position:relative}
.badge{flex:none;width:${icon}px;height:${icon}px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:${t.onAccent};color:${t.accent};box-shadow:0 0 0 ${Math.round(icon / 10)}px ${mix(t.accent, t.onAccent, 0.24)}}
.head{flex:none;display:flex;flex-direction:column;align-items:center;gap:22px}
.headline{${title(spec, { width: 936, height: Math.min(360, titleH), max: 148 })};color:${t.onAccent}}
.subheadline{max-width:860px;font-weight:600;font-size:34px;line-height:1.34;text-wrap:balance;color:${t.onAccent}}
.details{flex:none;display:flex;flex-wrap:wrap;justify-content:center;gap:16px}
.detail{display:flex;align-items:center;gap:14px;padding:14px 28px 14px 22px;border-radius:18px;background:${away(t.accent, t.onAccent, 0.26)}}
.label{font-weight:600;font-size:${px}px;line-height:1.24;white-space:nowrap;color:${t.onAccent}}
.cta{flex:none;padding:28px 64px;border-radius:999px;background:${t.onAccent};color:${t.accent};font-weight:800;font-size:${ctaPx(cta, 700, 48)}px;line-height:1.16;letter-spacing:-.02em;white-space:nowrap;box-shadow:0 26px 44px -18px rgba(0,0,0,.5)}`;
  const body = html`<div class="page"><div class="beams"></div><div class="badge">${iconSvg(spec.heroIcon, spec.headline, Math.round(icon * 0.53), 1.8)}</div>${headOf(spec)}${details(spec, 34)}${cta ? html`<div class="cta">${cta}</div>` : ""}</div>`;
  return { css, body };
}

function ticket(spec: ImageSpec, t: ImageTheme) {
  const n = spec.nodes.length;
  const cta = spec.cards[0] ?? "";
  const dark = t.mode === "dark";
  const page = dark ? mix(t.bg, t.accent, 0.1) : mix(t.bg, t.accent, 0.2);
  const cols = n === 1 ? 1 : 2;
  const rows = Math.ceil(n / cols);
  const stubH = Math.max(300, rows * 88 + (cta ? 112 : 0) + 68);
  const cut = 1080 - 70 - stubH;
  const px = labelPx(spec.nodes, cols === 1 ? 638 : 277, 76, 36, 25);
  const { icon, titleH } = share(cut - 70 - 114 - 30 - subH(spec, 33, 800), [124, 84, 0], 150);
  const paper = dark ? t.surface : "#FFFFFF";
  const css = `
.page{position:absolute;inset:0;background:${page}}
.ticket{position:absolute;left:70px;right:70px;top:70px;bottom:70px;overflow:hidden;border-radius:44px;background:${paper};box-shadow:0 54px 90px -40px rgba(0,0,0,.55)}
.main{position:absolute;left:0;right:0;top:0;height:${cut - 70}px;overflow:hidden;display:flex;flex-direction:column;justify-content:space-between;padding:56px 60px 58px;background:${t.accent};color:${t.onAccent}}
.ghost{position:absolute;right:-60px;top:-50px;color:${away(t.accent, t.onAccent, 0.12)}}
.icon{position:relative;flex:none;width:${icon}px;height:${icon}px;border-radius:32px;display:flex;align-items:center;justify-content:center;background:${t.onAccent};color:${t.accent}}
.head{position:relative;display:flex;flex-direction:column;gap:20px}
.headline{${title(spec, { width: 820, height: titleH, max: 136 })};color:${t.onAccent}}
.subheadline{font-weight:600;font-size:33px;line-height:1.34;text-wrap:balance;color:${t.onAccent}}
.stub{position:absolute;left:0;right:0;bottom:0;height:${stubH}px;display:flex;align-items:center;justify-content:space-between;gap:36px;padding:26px 56px 26px 60px}
.left{flex:1;min-width:0;display:flex;flex-direction:column;gap:28px}
.details{display:grid;grid-template-columns:repeat(${cols},1fr);gap:18px 26px}
.detail{min-width:0;display:flex;align-items:center;gap:16px;color:${t.accent}}
.detail svg{flex:none}
.label{min-width:0;font-weight:800;font-size:${px}px;line-height:1.16;letter-spacing:-.015em;color:${t.text}}
.cta{align-self:flex-start;padding:19px 40px;border-radius:18px;background:${t.accent};color:${t.onAccent};font-weight:800;font-size:${ctaPx(cta, 560, 38)}px;line-height:1.18;white-space:nowrap}
.code{flex:none;width:92px;height:${stubH - 92}px;display:flex;flex-direction:column;justify-content:space-between}
.code i{background:${t.text}}
.perf{position:absolute;left:112px;right:112px;top:${cut - 4}px;height:8px;background:radial-gradient(circle,${page} 0 4px,transparent 4.5px) 0 0/24px 8px}
.hole{position:absolute;top:${cut - 32}px;width:64px;height:64px;border-radius:50%;background:${page}}`;
  const body = html`<div class="page"><div class="ticket"><div class="main"><div class="ghost">${iconSvg(spec.heroIcon, spec.headline, 520, 1)}</div>${icon ? html`<div class="icon">${iconSvg(spec.heroIcon, spec.headline, Math.round(icon * 0.56), 2)}</div>` : html`<i></i>`}${headOf(spec)}</div>
<div class="stub"><div class="left">${details(spec, 42)}${cta ? html`<div class="cta">${cta}</div>` : ""}</div><div class="code">${noise(spec.headline, 26).map((v) => html`<i style="height:${2 + Math.round(v * 7)}px"></i>`)}</div></div></div>
<div class="perf"></div><div class="hole" style="left:38px"></div><div class="hole" style="right:38px"></div></div>`;
  return { css, body };
}

function badge(spec: ImageSpec, t: ImageTheme) {
  const n = spec.nodes.length;
  const cta = spec.cards[0] ?? "";
  const dark = t.mode === "dark";
  const page = dark ? mix(t.bg, t.accent, 0.12) : mix(t.bg, t.accent, 0.24);
  const card = dark ? t.surface : "#FFFFFF";
  const strap = dark ? mix(t.accent, "#000000", 0.25) : t.accent;
  const px = labelPx(spec.nodes, 520, 46, 36, 26);
  const listH = n * (Math.ceil(px * 1.24) + 16);
  const { icon, titleH } = share(1080 - 292 - 88 - (cta ? 110 : 0) - listH - subH(spec, 29, 640) - 60, [116, 84, 0], 150);
  const css = `
.page{position:absolute;inset:0;overflow:hidden;background:${page}}
.strap{position:absolute;left:540px;top:-60px;width:64px;height:300px;background:${strap}}
.s1{transform-origin:50% 100%;transform:translateX(-32px) rotate(-24deg)}
.s2{transform-origin:50% 100%;transform:translateX(-32px) rotate(24deg);background:${mix(strap, "#000000", 0.2)}}
.hook{position:absolute;left:506px;top:196px;width:68px;height:86px;border-radius:18px;background:linear-gradient(#E5E7EB,#8B93A1);box-shadow:0 8px 14px -6px rgba(0,0,0,.5)}
.card{position:absolute;left:150px;right:150px;top:236px;bottom:56px;overflow:hidden;display:flex;flex-direction:column;border-radius:44px;background:${card};box-shadow:0 54px 90px -36px rgba(0,0,0,.6)}
.slot{position:absolute;left:50%;top:24px;width:130px;height:24px;margin-left:-65px;border-radius:12px;background:${page}}
.in{flex:1;min-height:0;display:flex;flex-direction:column;align-items:center;justify-content:space-evenly;padding:66px 56px 22px;text-align:center}
.icon{flex:none;width:${icon}px;height:${icon}px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:${t.accent};color:${t.onAccent}}
.head{flex:none;display:flex;flex-direction:column;align-items:center;gap:14px}
.headline{${title(spec, { width: 660, height: titleH, max: 104, min: 36 })};color:${t.text}}
.subheadline{font-size:29px;line-height:1.34;text-wrap:balance;color:${mix(t.textMuted, t.text, 0.3)}}
.details{flex:none;display:flex;flex-direction:column;align-items:flex-start;gap:16px}
.detail{display:flex;align-items:center;gap:18px;color:${t.accent}}
.label{font-weight:600;font-size:${px}px;line-height:1.24;white-space:nowrap;color:${t.text}}
.cta{flex:none;height:110px;display:flex;align-items:center;justify-content:center;background:${t.accent};color:${t.onAccent};font-weight:800;font-size:${ctaPx(cta, 640, 44)}px;line-height:1.16;letter-spacing:-.01em;white-space:nowrap}`;
  const body = html`<div class="page"><div class="strap s1"></div><div class="strap s2"></div><div class="card"><div class="slot"></div><div class="in">${icon ? html`<div class="icon">${iconSvg(spec.heroIcon, spec.headline, Math.round(icon * 0.55), 2)}</div>` : ""}${headOf(spec)}${details(spec, 38)}</div>${cta ? html`<div class="cta">${cta}</div>` : ""}</div><div class="hook"></div></div>`;
  return { css, body };
}

const LAYOUTS = [rays, ticket, badge];

export const eventBanner: BrowserTemplate = ({ spec, theme }) => {
  // A ticket with nothing on its stub is half empty: the poster needs only a title.
  const bare = spec.nodes.length === 0 && spec.cards.length === 0;
  return (bare ? rays : LAYOUTS[(spec.variant ?? 0) % LAYOUTS.length])(spec, theme);
};
