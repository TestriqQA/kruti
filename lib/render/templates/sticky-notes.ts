import { html, raw, type SafeHtml } from "@/lib/render/html";
import { HAND_STACK, mix, rgba } from "@/lib/render/document";
import { headlinePx } from "@/lib/render/type";
import type { ImageTheme } from "@/lib/image-themes";
import type { ImageSpec } from "@/lib/image-spec";
import type { BrowserTemplate } from "@/lib/render/templates/types";

/**
 * sticky-notes: the post's points in handwriting on paper.
 *
 *   0 wall   - taped notes on a dotted board
 *   1 cards  - a loose stack of ruled index cards
 *   2 sheet  - one big note on a coloured desk, points as a ticked list
 *
 * Paper is always light and its ink always dark, whatever the palette: that is
 * what makes it read as paper. Tape, rules and pins are separate elements, so
 * the verifier measures text against the paper's own solid colour. Text sits in
 * a box that clips at the paper's edge, so words that would run off a note are
 * reported instead of hanging over the next one.
 */

const INK = "#1F1B16";
const INK_SOFT = "#4A443C";

function papers(t: ImageTheme): string[] {
  return ["#FFE58A", mix(t.accent, "#FFFFFF", 0.76), "#FFFDF7", mix(t.accent, "#FFFFFF", 0.86)];
}

function wall(spec: ImageSpec, t: ImageTheme) {
  const n = spec.nodes.length;
  const small = n >= 5;
  const tilt = [-2.2, 1.6, 1.2, -1.8, 2];
  const paper = papers(t);
  const longest = Math.max(...spec.nodes.map((x) => x.length));
  const label = small ? (longest > 18 ? 34 : 40) : longest > 20 ? 42 : 52;
  const css = `
.dots{position:absolute;inset:0;background-image:radial-gradient(${rgba(t.textMuted, 0.28)} 2.2px,transparent 2.6px);background-size:36px 36px}
.page{position:absolute;inset:0;display:flex;flex-direction:column;gap:46px;padding:72px 70px 66px}
.top{display:flex;flex-direction:column;gap:14px}
.headline{font-weight:800;font-size:${headlinePx(spec.headline, 920, 170)}px;line-height:1.06;letter-spacing:-.025em;color:${t.text}}
.subheadline{font-size:29px;line-height:1.35;color:${t.textMuted}}
.board{flex:1;min-height:0;display:flex;flex-wrap:wrap;justify-content:center;align-content:center;gap:${small ? "44px 28px" : "46px 44px"}}
.note{position:relative;width:${small ? 292 : 436}px;height:${n === 2 ? 440 : small ? 318 : 320}px;padding:${small ? "26px 24px 16px" : "30px 36px 22px"};border-radius:3px 3px 26px 3px;
  box-shadow:0 2px 3px rgba(0,0,0,.14),0 24px 34px -10px rgba(0,0,0,.34)}
.in{height:100%;overflow:hidden;display:flex;flex-direction:column;justify-content:center;gap:${small ? 12 : 18}px}
.in>div{flex:none}
.tape{position:absolute;top:-19px;left:50%;width:128px;height:38px;margin-left:-64px;background:${rgba(mix(t.accent, "#FFFFFF", 0.35), 0.72)};transform:rotate(-2deg)}
.label{font-family:${HAND_STACK};font-weight:700;font-size:${label}px;line-height:1.12;color:${INK}}
.why{font-family:${HAND_STACK};font-weight:400;font-size:${small ? 25 : 31}px;line-height:1.28;color:${INK_SOFT}}
`;
  const body = html`
<div class="dots"></div>
<div class="page">
  <div class="top">
    <div class="headline">${spec.headline}</div>
    ${spec.subheadline ? html`<div class="subheadline">${spec.subheadline}</div>` : ""}
  </div>
  <div class="board">
    ${spec.nodes.map(
      (label, i) => html`<div class="note" style="background:${paper[i % paper.length]};transform:rotate(${tilt[i % tilt.length]}deg)">
      <div class="tape"></div>
      <div class="in"><div class="label">${label}</div>${spec.notes[i] ? html`<div class="why">${spec.notes[i]}</div>` : ""}</div>
    </div>`
    )}
  </div>
</div>`;
  return { css, body };
}

function cards(spec: ImageSpec, t: ImageTheme) {
  const n = spec.nodes.length;
  const h = n <= 3 ? 208 : n === 4 ? 166 : 134;
  const shift = [0, 34, 12, 44, 20];
  // Slight on purpose: the renderer reports upright boxes, and a long line
  // tilted by a degree measures as running into the one above it.
  const tilt = [-0.45, 0.35, -0.25, 0.45, -0.35];
  const css = `
.page{position:absolute;inset:0;display:flex;flex-direction:column;gap:40px;padding:72px 70px 64px}
.band{position:absolute;left:0;right:0;bottom:0;height:56%;background:${mix(t.accent, t.bg, t.mode === "dark" ? 0.62 : 0.5)}}
.top{display:flex;flex-direction:column;gap:14px}
.headline{font-weight:800;font-size:${headlinePx(spec.headline, 920, 170)}px;line-height:1.06;letter-spacing:-.025em;color:${t.text}}
.subheadline{font-size:29px;line-height:1.35;color:${t.textMuted}}
.stack{flex:1;min-height:0;display:flex;flex-direction:column;justify-content:center;gap:${n >= 5 ? 12 : 22}px}
.card{position:relative;width:896px;height:${h}px;display:flex;align-items:center;gap:32px;padding:0 40px 0 36px;background:#FFFEFA;border-radius:10px;
  box-shadow:0 1px 2px rgba(0,0,0,.16),0 18px 30px -12px rgba(0,0,0,.36)}
.rules{position:absolute;inset:0;border-radius:10px;overflow:hidden}
.rules i{position:absolute;left:0;right:0;height:1.5px;background:#DCE6EE}
.rules b{position:absolute;top:0;bottom:0;left:128px;width:2px;background:#F2A7A0}
.num{position:relative;flex:none;width:72px;text-align:center;font-family:${HAND_STACK};font-weight:700;font-size:58px;line-height:1;color:${mix(t.accent, "#000000", 0.25)}}
.txt{position:relative;flex:1;min-width:0;max-height:100%;overflow:hidden;display:flex;flex-direction:column;gap:${n >= 5 ? 6 : 10}px;padding-left:8px}
.txt>div{flex:none}
.label{font-family:${HAND_STACK};font-weight:700;font-size:${n >= 5 ? 40 : 46}px;line-height:1.14;color:${INK}}
.why{font-family:${HAND_STACK};font-weight:400;font-size:${n >= 5 ? 26 : 30}px;line-height:1.25;color:${INK_SOFT}}
`;
  const lines: SafeHtml[] = [];
  for (let y = 40; y < h - 12; y += 40) lines.push(html`<i style="top:${y}px"></i>`);
  const body = html`
<div class="band"></div>
<div class="page">
  <div class="top">
    <div class="headline">${spec.headline}</div>
    ${spec.subheadline ? html`<div class="subheadline">${spec.subheadline}</div>` : ""}
  </div>
  <div class="stack">
    ${spec.nodes.map(
      (label, i) => html`<div class="card" style="margin-left:${shift[i % shift.length]}px;transform:rotate(${tilt[i % tilt.length]}deg)">
      <div class="rules">${lines}<b></b></div>
      <div class="num">${i + 1}</div>
      <div class="txt"><div class="label">${label}</div>${spec.notes[i] ? html`<div class="why">${spec.notes[i]}</div>` : ""}</div>
    </div>`
    )}
  </div>
</div>`;
  return { css, body };
}

const TICK =
  '<svg viewBox="0 0 40 40" width="44" height="44" fill="none" stroke="currentColor" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 22c4 3 7 7 9 11C19 21 26 12 36 6"/></svg>';

function sheet(spec: ImageSpec, t: ImageTheme) {
  const n = spec.nodes.length;
  // The sheet has a fixed height, so five points or long explanations are set smaller.
  const dense = n >= 5 || spec.notes.join("").length > 170 || (n === 4 && spec.headline.length > 42);
  const pen = mix(t.accent, "#000000", 0.25);
  const css = `
.desk{position:absolute;inset:0;background:${t.accent}}
.shade{position:absolute;right:-240px;top:-300px;width:900px;height:900px;border-radius:50%;background:${rgba("#FFFFFF", 0.1)}}
.under{position:absolute;left:104px;top:84px;width:872px;height:904px;background:${mix("#FFE58A", "#000000", 0.14)};transform:rotate(2.6deg);box-shadow:0 26px 50px rgba(0,0,0,.28)}
.sheet{position:absolute;left:100px;top:88px;width:880px;height:904px;display:flex;flex-direction:column;gap:${dense ? 18 : 30}px;padding:${dense ? 50 : 74}px 66px ${dense ? 24 : 48}px;background:#FFE88F;border-radius:2px 2px 60px 2px;transform:rotate(${dense ? -0.4 : -0.8}deg);box-shadow:0 10px 26px rgba(0,0,0,.22)}
.pin{position:absolute;left:50%;top:-20px;width:46px;height:46px;margin-left:-23px;border-radius:50%;background:radial-gradient(circle at 34% 30%,#FF9C8F,#D83A2B 62%);box-shadow:4px 14px 10px rgba(0,0,0,.3)}
.headline{font-family:${HAND_STACK};font-weight:700;font-size:${spec.headline.length <= 26 ? 78 : spec.headline.length <= 42 ? 66 : dense ? 48 : 56}px;line-height:1.08;color:${INK}}
.subheadline{margin-top:${dense ? -8 : -14}px;font-family:${HAND_STACK};font-size:${dense ? 27 : 33}px;line-height:1.3;color:${INK_SOFT}}
.line{height:7px;width:260px;border-radius:4px 9px 5px 8px;background:${pen};transform:rotate(-1deg)}
.list{flex:1;min-height:0;overflow:hidden;display:flex;flex-direction:column;justify-content:space-evenly}
.item{flex:none;display:flex;align-items:flex-start;gap:24px}
.tick{flex:none;color:${pen}}
.txt{flex:1;min-width:0;display:flex;flex-direction:column;gap:${dense && n >= 5 ? 6 : 10}px}
.label{font-family:${HAND_STACK};font-weight:700;font-size:${dense ? 34 : 46}px;line-height:1.14;color:${INK}}
.why{font-family:${HAND_STACK};font-size:${dense ? 25 : 32}px;line-height:1.25;color:${INK_SOFT}}
`;
  const body = html`
<div class="desk"></div><div class="shade"></div><div class="under"></div>
<div class="sheet">
  <div class="pin"></div>
  <div class="headline">${spec.headline}</div>
  ${spec.subheadline ? html`<div class="subheadline">${spec.subheadline}</div>` : ""}
  ${n < 5 ? html`<div class="line"></div>` : ""}
  <div class="list">
    ${spec.nodes.map(
      (label, i) => html`<div class="item"><div class="tick">${raw(TICK)}</div>
      <div class="txt"><div class="label">${label}</div>${spec.notes[i] ? html`<div class="why">${spec.notes[i]}</div>` : ""}</div></div>`
    )}
  </div>
</div>`;
  return { css, body };
}

const LAYOUTS = [wall, cards, sheet];

export const stickyNotes: BrowserTemplate = ({ spec, theme }) => LAYOUTS[(spec.variant ?? 0) % LAYOUTS.length](spec, theme);
