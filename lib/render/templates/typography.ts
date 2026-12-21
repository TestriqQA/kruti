import { html, type SafeHtml } from "@/lib/render/html";
import { mix } from "@/lib/render/document";
import { fitText } from "@/lib/render/type";
import type { ImageTheme } from "@/lib/image-themes";
import type { ImageSpec } from "@/lib/image-spec";
import type { BrowserTemplate } from "@/lib/render/templates/types";

/**
 * typography-poster: the headline is the picture, set as large as the frame
 * allows, with its key word stressed.
 *
 *   0 page   - flush left on the palette's page, the key word in the accent
 *   1 field  - on a solid accent field, the key word on a block
 *   2 strips - each line on its own tilted strip
 */

/** Scripts with marks above and below the line (Hindi) need taller lines. */
const TALL = new RegExp("[^\\u0000-\\u024F\\u2010-\\u2027]");

/**
 * The poster's lines, split where the stressed words start and end. The phrase
 * is matched by position across the wrapped lines, so it may break over two.
 */
function splitLines(lines: string[], emphasis: string | undefined): { text: string; hot: boolean }[][] {
  const words = lines.flatMap((l, line) => l.split(" ").map((w) => ({ w, line })));
  const want = (emphasis ?? "").split(/\s+/).filter(Boolean);
  let from = -1;
  for (let i = 0; want.length > 0 && from < 0 && i + want.length <= words.length; i++) {
    if (want.every((x, j) => words[i + j].w === x)) from = i;
  }
  return lines.map((_, line) => {
    const parts: { text: string; hot: boolean }[] = [];
    words.forEach((x, i) => {
      if (x.line !== line) return;
      const hot = from >= 0 && i >= from && i < from + want.length;
      const prev = parts[parts.length - 1];
      if (prev && prev.hot === hot) prev.text += ` ${x.w}`;
      else parts.push({ text: x.w, hot });
    });
    return parts;
  });
}

function drawLines(lines: string[], emphasis: string | undefined): SafeHtml[] {
  return splitLines(lines, emphasis).map(
    (parts) =>
      html`<div class="${parts.some((p) => p.hot) ? "ln lit" : "ln"}">${parts.map(
        (p, i) => html`${i > 0 ? " " : ""}<span class="${p.hot ? "hot" : "w"}">${p.text}</span>`
      )}</div>`
  );
}

function page(spec: ImageSpec, t: ImageTheme) {
  const lh = TALL.test(spec.headline) ? 1.24 : 1;
  const fit = fitText(spec.headline, { width: 940, height: spec.subheadline ? 690 : 780, min: 64, max: 250, lineHeight: lh, letterSpacingEm: -0.045 });
  const css = `
.page{position:absolute;inset:0;display:flex;flex-direction:column;justify-content:space-between;padding:78px 70px 72px}
.mark{width:150px;height:26px;background:${t.accent}}
.big{font-weight:800;font-size:${fit.size}px;line-height:${lh};letter-spacing:-.045em;color:${t.text}}
.ln{white-space:nowrap}
.hot{color:${t.accent}}
.foot{display:flex;align-items:center;gap:26px}
.rule{flex:none;width:72px;height:5px;background:${t.text}}
.subheadline{font-size:33px;font-weight:600;line-height:1.32;color:${t.textMuted}}
`;
  const body = html`<div class="page"><div class="mark"></div><div class="big">${drawLines(fit.lines, spec.emphasis)}</div>
<div class="foot"><div class="rule"></div>${spec.subheadline ? html`<div class="subheadline">${spec.subheadline}</div>` : ""}</div></div>`;
  return { css, body };
}

function field(spec: ImageSpec, t: ImageTheme) {
  const lh = TALL.test(spec.headline) ? 1.4 : 1.22;
  const fit = fitText(spec.headline, { width: 880, height: spec.subheadline ? 740 : 840, min: 60, max: 240, lineHeight: lh, letterSpacingEm: -0.04 });
  const css = `
.field{position:absolute;inset:0;background:${t.accent};overflow:hidden}
.ring{position:absolute;right:-190px;top:-190px;width:620px;height:620px;border-radius:50%;border:86px solid ${mix(t.accent, t.onAccent, 0.12)}}
.page{position:absolute;inset:0;display:flex;flex-direction:column;justify-content:flex-end;gap:42px;padding:70px 72px 76px}
.big{font-weight:800;font-size:${fit.size}px;line-height:${lh};letter-spacing:-.04em;color:${t.onAccent}}
.ln{white-space:nowrap}
.hot{display:inline-block;line-height:${(lh - 0.22).toFixed(2)};padding:.02em .13em .15em;margin:0 -.02em;background:${t.onAccent};color:${t.accent}}
.subheadline{font-size:34px;font-weight:600;line-height:1.32;color:${t.onAccent}}
`;
  const body = html`<div class="field"><div class="ring"></div><div class="page"><div class="big">${drawLines(fit.lines, spec.emphasis)}</div>
${spec.subheadline ? html`<div class="subheadline">${spec.subheadline}</div>` : ""}</div></div>`;
  return { css, body };
}

function strips(spec: ImageSpec, t: ImageTheme) {
  // Set in capitals, so measured in capitals. The strips and the tilt need room at the sides.
  const caps = spec.headline.toUpperCase();
  const lh = TALL.test(caps) ? 1.5 : 1.3;
  const fit = fitText(caps, { width: 820, height: spec.subheadline ? 720 : 800, min: 52, max: 210, lineHeight: lh, letterSpacingEm: -0.03 });
  // The same breaks in the headline's own words, which is what the verifier reads.
  const own = spec.headline.split(/\s+/).filter(Boolean);
  let at = 0;
  const lines = fit.lines.map((l) => {
    const n = l.split(" ").length;
    at += n;
    return own.slice(at - n, at).join(" ");
  });
  const base = t.mode === "dark" ? t.bg : mix(t.accent, "#0B0F18", 0.8);
  const css = `
.field{position:absolute;inset:0;background:${base};overflow:hidden;display:flex;flex-direction:column;justify-content:center;gap:56px;padding:0 74px}
.big{transform:rotate(-4deg);display:flex;flex-direction:column;align-items:flex-start;gap:${Math.round(fit.size * 0.07)}px;font-weight:800;font-size:${fit.size}px;line-height:${(lh - 0.17).toFixed(2)};letter-spacing:-.03em;text-transform:uppercase;color:#12151C}
.ln{white-space:nowrap;padding:0 .2em;background:#FFFFFF;box-shadow:0 18px 34px rgba(0,0,0,.3)}
.ln:nth-child(even){margin-left:34px}
.lit{background:${t.accent};color:${t.onAccent}}
.subheadline{font-size:34px;font-weight:600;line-height:1.32;color:#FFFFFF}
`;
  const body = html`<div class="field"><div class="big">${drawLines(lines, spec.emphasis)}</div>
${spec.subheadline ? html`<div class="subheadline">${spec.subheadline}</div>` : ""}</div>`;
  return { css, body };
}

const LAYOUTS = [page, field, strips];

export const typographyPoster: BrowserTemplate = ({ spec, theme }) => LAYOUTS[(spec.variant ?? 0) % LAYOUTS.length](spec, theme);
