import { html, raw, type SafeHtml } from "@/lib/render/html";
import { mix, rgba } from "@/lib/render/document";
import { head, headCss, iconSvg, labelPx } from "@/lib/render/parts";
import type { ImageSpec } from "@/lib/image-spec";
import type { ImageTheme } from "@/lib/image-themes";
import type { BrowserTemplate } from "@/lib/render/templates/types";

/**
 * notification-mockup: 2 to 4 notifications (nodes = titles, notes = messages).
 *
 *   0 phone   - a lock screen running off the bottom of the page
 *   1 desktop - pop-ups stacked beside the headline
 *   2 panel   - an opened notification list with a counted bell
 *
 * Generic on purpose: no real app, logo or name, and a "Mockup" tag so nobody
 * takes it for a screenshot. Clock and times are set dressing, not content.
 */

/** Newest last, as they arrived. */
const AGO = ["1h", "24m", "5m", "now"];

const tagCss = (color: string, at: string) =>
  `.tag{position:absolute;${at};font-size:17px;font-weight:600;letter-spacing:.14em;text-transform:uppercase;color:${color};opacity:.8}`;
const TAG = html`<div class="tag">Mockup</div>`;

function ago(spec: ImageSpec, i: number): string {
  return AGO[AGO.length - spec.nodes.length + i] ?? "";
}

function toast(spec: ImageSpec, i: number, icon: number): SafeHtml {
  return html`<div class="toast"><div class="app">${iconSvg(spec.icons[i] || "alert", spec.nodes[i], icon, 2.2)}</div><div class="txt"><div class="label">${spec.nodes[i]}</div>${
    spec.notes[i] ? html`<div class="why">${spec.notes[i]}</div>` : ""
  }</div><div class="ago">${ago(spec, i)}</div></div>`;
}

function phone(spec: ImageSpec, t: ImageTheme) {
  const n = spec.nodes.length;
  const deep = mix(t.accent, "#05070D", 0.74);
  const css = `
.page{position:absolute;left:70px;right:70px;top:62px}
${headCss(spec, t, { width: 940, height: 128, max: 66, center: true })}
.phone{position:absolute;left:150px;top:290px;width:780px;height:900px;border-radius:86px;padding:16px;background:#0B0D12;box-shadow:0 40px 90px ${rgba("#000000", t.mode === "dark" ? 0.6 : 0.34)},0 0 0 2px ${rgba("#FFFFFF", 0.16)}}
.screen{position:relative;width:100%;height:100%;border-radius:70px;overflow:hidden;background:${deep}}
.glow{position:absolute;width:760px;height:760px;left:160px;top:-330px;border-radius:50%;background:${mix(t.accent, "#05070D", 0.42)};filter:blur(70px)}
.isle{position:absolute;left:50%;top:22px;width:190px;height:46px;margin-left:-95px;border-radius:23px;background:#05070D}
.clock{position:absolute;left:0;right:0;top:${n === 4 ? 78 : 92}px;text-align:center;font-weight:600;font-size:${n === 4 ? 92 : 124}px;line-height:1;letter-spacing:-.03em;color:#FFFFFF}
.list{position:absolute;left:26px;right:26px;top:${n === 4 ? 188 : 244}px;height:${n === 4 ? 580 : 524}px;display:flex;flex-direction:column;gap:14px}
.toast{flex:0 1 ${n === 4 ? 134 : n === 3 ? 160 : 190}px;min-height:0;overflow:hidden;display:flex;align-items:center;gap:22px;padding:0 24px;border-radius:34px;background:#F4F5F8}
.app{flex:none;width:72px;height:72px;border-radius:19px;display:flex;align-items:center;justify-content:center;background:${t.accent};color:${t.onAccent}}
.txt{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px}
.label{font-weight:800;font-size:${labelPx(spec.nodes, 490, 40, n === 4 ? 29 : 33, 25)}px;line-height:1.22;color:#14161C}
.why{font-size:${n === 4 ? 25 : 28}px;line-height:1.28;color:#454A57}
.ago{flex:none;align-self:flex-start;margin-top:22px;font-size:20px;color:#6B7080}
${tagCss("#FFFFFF", "right:64px;top:36px")}`;
  const body = html`<div class="page">${head(spec)}</div><div class="phone"><div class="screen"><div class="glow"></div><div class="isle"></div>${TAG}<div class="clock">9:41</div><div class="list">${spec.nodes.map((_, i) => toast(spec, i, 40))}</div></div></div>`;
  return { css, body };
}

function desktop(spec: ImageSpec, t: ImageTheme) {
  const n = spec.nodes.length;
  const dark = t.mode === "dark";
  // Away from the text colour, so the shapes behind the headline only add contrast.
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(t.onAccent.slice(at, at + 2), 16));
  const deep = mix(t.accent, r + g + b > 382 ? "#000000" : "#FFFFFF", 0.14);
  const css = `
.wall{position:absolute;inset:0;background:${t.accent};overflow:hidden}
.wall i{position:absolute;border-radius:50%;background:${deep}}
.bar{position:absolute;left:0;right:0;top:0;height:58px;display:flex;align-items:center;gap:26px;padding:0 34px;background:${dark ? "#14161C" : "#FFFFFF"}}
.bar b{width:22px;height:22px;border-radius:7px;background:${t.accent}}
.bar u{height:12px;border-radius:6px;background:${dark ? "#3A3F4B" : "#D6D3D1"}}
.bar .tag{position:static;margin-left:auto}
${tagCss(dark ? "#C9CDD6" : "#57534E", "")}
.copy{position:absolute;left:60px;top:58px;bottom:0;width:396px;display:flex;flex-direction:column;justify-content:center}
${headCss(spec, t, { width: 392, height: 520, max: 74, color: t.onAccent, muted: t.onAccent })}
.stack{position:absolute;right:40px;top:58px;bottom:0;width:548px;display:flex;flex-direction:column;justify-content:center;gap:24px}
.toast{position:relative;flex:0 1 ${n === 4 ? 210 : 236}px;min-height:0;overflow:hidden;display:flex;gap:22px;align-items:center;padding:0 26px;border-radius:26px;background:#FFFFFF;box-shadow:0 22px 44px -12px rgba(0,0,0,.42)}
.app{flex:none;width:76px;height:76px;border-radius:20px;display:flex;align-items:center;justify-content:center;background:${mix(t.accent, "#FFFFFF", 0.84)};color:${mix(t.accent, "#000000", 0.35)}}
.txt{flex:1;min-width:0;max-height:100%;display:flex;flex-direction:column;gap:6px}
.label{padding-right:52px;font-weight:800;font-size:${labelPx(spec.nodes, 330, 80, 33, 26)}px;line-height:1.18;color:#14161C}
.why{font-size:28px;line-height:1.3;color:#454A57}
.ago{position:absolute;right:26px;top:22px;font-size:20px;color:#6B7080}`;
  const body = html`<div class="wall"><i style="width:900px;height:900px;left:-420px;bottom:-460px"></i><i style="width:520px;height:520px;right:-180px;top:-120px"></i><div class="bar"><b></b><u style="width:86px"></u><u style="width:58px"></u><u style="width:72px"></u>${TAG}</div><div class="copy">${head(spec)}</div><div class="stack">${spec.nodes.map((_, i) => toast(spec, i, 42))}</div></div>`;
  return { css, body };
}

function panel(spec: ImageSpec, t: ImageTheme) {
  const n = spec.nodes.length;
  const dark = t.mode === "dark";
  const css = `
.page{position:absolute;inset:0;display:flex;flex-direction:column;gap:34px;padding:64px 70px 64px}
.top{flex:none;display:flex;align-items:center;gap:40px}
.bell{position:relative;flex:none;width:150px;height:150px;border-radius:44px;display:flex;align-items:center;justify-content:center;background:${t.accent};color:${t.onAccent}}
.count{position:absolute;right:-16px;top:-16px;width:60px;height:60px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:#C8291C;border:5px solid ${t.bg};color:#FFFFFF;font-weight:800;font-size:28px;line-height:1}
.head{flex:1!important;min-width:0}
${headCss(spec, t, { width: 740, height: 150, max: 66 })}
.subheadline{font-size:27px}
.panel{position:relative;flex:1;min-height:0;display:flex;flex-direction:column;overflow:hidden;border-radius:34px;background:${t.surface};border:1.5px solid ${t.border};box-shadow:0 34px 70px -10px ${rgba("#000000", dark ? 0.55 : 0.2)}}
.tabs{flex:none;height:76px;display:flex;align-items:center;gap:22px;padding:0 38px;border-bottom:1.5px solid ${t.border}}
.tabs u{height:14px;border-radius:7px;background:${mix(t.textMuted, t.surface, 0.6)}}
.tabs u:first-child{background:${t.accent}}
${tagCss(t.textMuted, "right:38px;top:28px")}
.toast{flex:1 1 0;min-height:0;overflow:hidden;display:flex;align-items:center;gap:28px;padding:0 38px;background:${t.surface}}
.toast+.toast{border-top:1.5px solid ${t.border}}
.toast:last-child{background:${mix(t.accent, t.surface, 0.88)}}
.app{flex:none;width:84px;height:84px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:${mix(t.accent, t.surface, 0.8)};color:${t.accent}}
.toast:last-child .app{background:${t.accent};color:${t.onAccent}}
.txt{flex:1;min-width:0;display:flex;flex-direction:column;gap:6px}
.label{font-weight:800;font-size:${n === 4 ? 34 : 38}px;line-height:1.2;letter-spacing:-.01em;color:${t.text}}
.why{font-size:${n === 4 ? 27 : 30}px;line-height:1.32;color:${mix(t.textMuted, t.text, 0.35)}}
.ago{flex:none;font-size:22px;color:${t.textMuted}}`;
  const body = html`<div class="page"><div class="top"><div class="bell">${iconSvg("alert", "", 84, 2)}<div class="count">${n}</div></div>${head(spec)}</div><div class="panel"><div class="tabs"><u style="width:110px"></u><u style="width:84px"></u>${TAG}</div>${spec.nodes.map((_, i) => toast(spec, i, 42))}</div></div>`;
  return { css, body };
}

const LAYOUTS = [phone, desktop, panel];

export const notificationMockup: BrowserTemplate = ({ spec, theme }) => LAYOUTS[(spec.variant ?? 0) % LAYOUTS.length](spec, theme);
