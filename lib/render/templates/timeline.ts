import { html, raw } from "@/lib/render/html";
import { mix, rgba } from "@/lib/render/document";
import { headlinePx } from "@/lib/render/type";
import type { ImageTheme } from "@/lib/image-themes";
import type { ImageSpec } from "@/lib/image-spec";
import type { BrowserTemplate } from "@/lib/render/templates/types";

/**
 * timeline-road: milestones in order, dated when the post dates them.
 *
 *   0 road   - a winding road down the left, one pin per milestone
 *   1 spine  - cards either side of a centre line
 *   2 ledger - big dates in a column on a solid accent field
 *
 * With no dates (spec.markers is []) the milestones are numbered instead.
 *
 * Every milestone has a height it may not pass, and clips there: one that ran
 * into the next would hide its text, which the verifier cannot see, while
 * clipped text it reports.
 */

function road(spec: ImageSpec, t: ImageTheme) {
  const n = spec.nodes.length;
  const tight = n >= 4;
  const top = 318;
  const pitch = (1040 - top) / n;
  const pts = spec.nodes.map((_, i) => ({ x: i % 2 === 0 ? 150 : 292, y: Math.round(top + pitch * (i + 0.5)) }));
  let d = `M 292 ${top - 60} C 292 ${top}, 150 ${top}, ${pts[0].x} ${pts[0].y}`;
  for (let i = 1; i < n; i++) {
    const mid = (pts[i - 1].y + pts[i].y) / 2;
    d += ` C ${pts[i - 1].x} ${mid}, ${pts[i].x} ${mid}, ${pts[i].x} ${pts[i].y}`;
  }
  d += ` C ${pts[n - 1].x} ${pts[n - 1].y + 60}, 220 1080, 220 1140`;
  const asphalt = t.mode === "dark" ? mix(t.surface, "#FFFFFF", 0.14) : mix(t.text, "#FFFFFF", 0.12);
  const dated = (spec.markers?.length ?? 0) > 0;
  const css = `
.map{position:absolute;inset:0}
.land{position:absolute;left:0;top:0;bottom:0;width:404px;background:${t.bgAlt}}
.head{position:absolute;left:0;right:0;top:0;height:272px;display:flex;flex-direction:column;justify-content:center;gap:14px;padding:0 70px;background:${t.bg}}
.headline{font-weight:800;font-size:${headlinePx(spec.headline, 930, 150)}px;line-height:1.06;letter-spacing:-.025em;color:${t.text}}
.subheadline{font-size:29px;line-height:1.35;color:${t.textMuted}}
.pin{position:absolute;width:76px;height:76px;margin:-38px 0 0 -38px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:${t.accent};color:${t.onAccent};border:6px solid ${t.surface};font-weight:800;font-size:30px;box-shadow:0 10px 20px rgba(0,0,0,.28)}
.stop{position:absolute;left:452px;width:572px;max-height:${Math.floor(pitch) - 2}px;overflow:hidden;transform:translateY(-50%);display:flex;flex-direction:column;gap:${tight ? 3 : 5}px}
.stop>div{flex:none}
.when{font-weight:800;font-size:${tight ? 23 : 26}px;letter-spacing:.02em;color:${t.accent}}
.label{font-weight:800;font-size:${tight ? 35 : 40}px;line-height:1.14;letter-spacing:-.015em;color:${t.text}}
.why{font-size:${tight ? 24 : 28}px;line-height:1.3;color:${t.textMuted}}
`;
  const body = html`
<div class="land"></div>
<div class="map">${raw(
    `<svg width="1080" height="1080" viewBox="0 0 1080 1080" fill="none"><path d="${d}" stroke="${rgba("#000000", 0.14)}" stroke-width="82" transform="translate(6 10)"/><path d="${d}" stroke="${asphalt}" stroke-width="74"/><path d="${d}" stroke="#FFFFFF" stroke-opacity=".85" stroke-width="5" stroke-dasharray="24 20"/></svg>`
  )}</div>
<div class="head">
  <div class="headline">${spec.headline}</div>
  ${spec.subheadline ? html`<div class="subheadline">${spec.subheadline}</div>` : ""}
</div>
${spec.nodes.map(
  (label, i) => html`<div class="pin" style="left:${pts[i].x}px;top:${pts[i].y}px">${i + 1}</div>
<div class="stop" style="top:${pts[i].y}px">
  ${dated ? html`<div class="when">${spec.markers![i]}</div>` : ""}
  <div class="label">${label}</div>
  ${spec.notes[i] ? html`<div class="why">${spec.notes[i]}</div>` : ""}
</div>`
)}`;
  return { css, body };
}

function spine(spec: ImageSpec, t: ImageTheme) {
  const n = spec.nodes.length;
  const top = 296;
  const bottom = 1024;
  // Cards alternate sides, so each may be nearly two rows tall.
  const pitch = (bottom - top) / (n + 1);
  const dated = (spec.markers?.length ?? 0) > 0;
  const css = `
.head{position:absolute;left:0;right:0;top:0;height:264px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:0 80px;text-align:center}
.headline{font-weight:800;font-size:${headlinePx(spec.headline, 900, 150)}px;line-height:1.06;letter-spacing:-.025em;color:${t.text}}
.subheadline{font-size:29px;line-height:1.35;color:${t.textMuted}}
.rail{position:absolute;left:536px;top:${top}px;width:8px;height:${bottom - top}px;border-radius:4px;background:${mix(t.accent, t.bg, 0.6)}}
.dot{position:absolute;left:540px;width:34px;height:34px;margin:-17px 0 0 -17px;border-radius:50%;background:${t.accent};border:7px solid ${t.bg};box-shadow:0 0 0 4px ${t.accent}}
.arm{position:absolute;width:44px;height:4px;margin-top:-2px;background:${t.accent}}
.card{position:absolute;width:416px;max-height:${Math.floor(pitch * 2) - 12}px;overflow:hidden;transform:translateY(-50%);display:flex;flex-direction:column;gap:${n >= 5 ? 5 : 8}px;padding:${n >= 5 ? "15px 22px" : "24px 28px"};background:${t.surface};border:1.5px solid ${t.border};border-radius:22px;box-shadow:0 18px 34px -14px rgba(0,0,0,.26)}
.card>div{flex:none}
.when{align-self:flex-start;padding:${n >= 5 ? 3 : 5}px 16px;border-radius:99px;background:${t.accent};color:${t.onAccent};font-weight:800;font-size:${n >= 5 ? 21 : 23}px;line-height:1.3}
.label{font-weight:800;font-size:${n >= 5 ? 28 : 33}px;line-height:1.16;letter-spacing:-.015em;color:${t.text}}
.why{font-size:${n >= 5 ? 23 : 25}px;line-height:1.32;color:${t.textMuted}}
`;
  const body = html`
<div class="head">
  <div class="headline">${spec.headline}</div>
  ${spec.subheadline ? html`<div class="subheadline">${spec.subheadline}</div>` : ""}
</div>
<div class="rail"></div>
${spec.nodes.map((label, i) => {
  const y = Math.round(top + pitch * (i + 1));
  const left = i % 2 === 0;
  return html`<div class="arm" style="top:${y}px;left:${left ? 480 : 556}px"></div>
<div class="dot" style="top:${y}px"></div>
<div class="card" style="top:${y}px;left:${left ? 64 : 600}px">
  <div class="when">${dated ? spec.markers![i] : `Step ${i + 1}`}</div>
  <div class="label">${label}</div>
  ${spec.notes[i] ? html`<div class="why">${spec.notes[i]}</div>` : ""}
</div>`;
})}`;
  return { css, body };
}

function ledger(spec: ImageSpec, t: ImageTheme) {
  const n = spec.nodes.length;
  const marks = spec.markers?.length ? spec.markers : spec.nodes.map((_, i) => `0${i + 1}`);
  const longest = Math.max(...marks.map((m) => m.length));
  const when = longest <= 4 ? 78 : longest <= 7 ? 54 : longest <= 9 ? 44 : 36;
  const css = `
.field{position:absolute;inset:0;background:${t.accent}}
.page{position:absolute;inset:0;display:flex;flex-direction:column;gap:34px;padding:70px 70px 56px}
.headline{font-weight:800;font-size:${headlinePx(spec.headline, 920, 170, 84)}px;line-height:1.04;letter-spacing:-.03em;color:${t.onAccent}}
.subheadline{margin-top:-16px;font-size:30px;line-height:1.35;color:${t.onAccent}}
.rows{flex:1;min-height:0;display:flex;flex-direction:column}
.row{flex:1;min-height:0;display:flex;align-items:center;gap:36px;border-top:3px solid ${t.onAccent}}
.when{flex:none;width:290px;font-weight:800;font-size:${when}px;line-height:1;letter-spacing:-.03em;color:${t.onAccent};white-space:nowrap}
.txt{flex:1;min-width:0;max-height:100%;overflow:hidden;display:flex;flex-direction:column;gap:5px}
.txt>div{flex:none}
.label{font-weight:800;font-size:${n >= 5 ? 36 : 42}px;line-height:1.12;letter-spacing:-.015em;color:${t.onAccent}}
.why{font-size:${n >= 5 ? 25 : 28}px;line-height:1.3;color:${t.onAccent}}
`;
  const body = html`
<div class="field"><div class="page">
  <div class="headline">${spec.headline}</div>
  ${spec.subheadline ? html`<div class="subheadline">${spec.subheadline}</div>` : ""}
  <div class="rows">
    ${spec.nodes.map(
      (label, i) => html`<div class="row"><div class="when">${marks[i]}</div><div class="txt"><div class="label">${label}</div>${
        spec.notes[i] ? html`<div class="why">${spec.notes[i]}</div>` : ""
      }</div></div>`
    )}
  </div>
</div></div>`;
  return { css, body };
}

const LAYOUTS = [road, spine, ledger];

export const timeline: BrowserTemplate = ({ spec, theme }) => LAYOUTS[(spec.variant ?? 0) % LAYOUTS.length](spec, theme);
