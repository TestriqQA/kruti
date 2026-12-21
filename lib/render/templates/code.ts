import { html, type SafeHtml } from "@/lib/render/html";
import { MONO_STACK, mix, rgba } from "@/lib/render/document";
import { headlinePx } from "@/lib/render/type";
import type { ImageTheme } from "@/lib/image-themes";
import type { CodeSnippet, ImageSpec } from "@/lib/image-spec";
import type { BrowserTemplate } from "@/lib/render/templates/types";

/**
 * code-snippet: a few lines of code with the one that matters lit up.
 *
 *   0 editor   - a dark editor window on the palette's page
 *   1 terminal - the whole image is the screen, the headline its closing line
 *   2 sheet    - light code on a solid accent field
 *
 * A coloured line is one span per token. The verifier joins neighbouring
 * elements back into the line (findSplitRun), so every line is still checked.
 */

interface Ink {
  bg: string;
  bar: string;
  line: string;
  no: string;
  focus: string;
  text: string;
  keyword: string;
  string: string;
  number: string;
  comment: string;
  fn: string;
}

/** Fixed, not from the palette: every colour is over 4.5:1 on its background, lit line included. */
const DARK: Ink = {
  bg: "#0E1525", bar: "#18213A", line: "#2A3553", no: "#6B7894", focus: "#25304F",
  text: "#E6EBF5", keyword: "#D8B4FE", string: "#8EE6B0", number: "#FDBA74", comment: "#A3AEC4", fn: "#8CD3FF",
};
const LIGHT: Ink = {
  bg: "#FFFFFF", bar: "#F1F3F7", line: "#DDE2EA", no: "#8791A3", focus: "#FFF3C4",
  text: "#1F2937", keyword: "#7E22CE", string: "#166534", number: "#9A3412", comment: "#4B5563", fn: "#1D4ED8",
};

const KEYWORDS = new Set(
  (
    "abstract alter and as async await break case catch class const continue create def default defer delete do drop elif else enum except export extends " +
    "false final finally fn for from func function go group by having if implements import in index inner insert interface into is join key lambda left let limit match mut new nil " +
    "none not null on or order private protected public raise return right select self set static struct super switch table then this throw true try type undefined " +
    "union unique update use using values var void where while with yield"
  ).split(" ")
);

/** Which mark starts a comment, by file name. "--force" and "https://" must not look like one. */
function commentStart(file: string): RegExp {
  const ext = /\.([a-z0-9]+)$/i.exec(file)?.[1]?.toLowerCase() ?? "";
  if (/^(sql|lua|hs)$/.test(ext)) return /^--\s.*/;
  if (/^(py|rb|sh|bash|yml|yaml|toml|conf|env|tf|r|pl)$/.test(ext) || /^(terminal|dockerfile|makefile)/i.test(file)) return /^#.*/;
  return /^(\/\/.*|\/\*.*)/;
}

/** String, number, word, space, or a run of marks. */
const TOKEN =
  /^("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)|^(\d[\d_.]*)|^([A-Za-z_$][\w$]*)|^(\s+)|^([^\sA-Za-z_$\d"'`]+|["'`])/;

/** One line as coloured spans. Plain string work: at most 60 characters a line, 12 lines. */
function paint(line: string, comment: RegExp, shell: boolean): SafeHtml[] {
  const out: SafeHtml[] = [];
  let rest = line;
  let before = " ";
  while (rest) {
    const c = /[\s;{(,]/.test(before) ? comment.exec(rest) : null;
    if (c) {
      out.push(html`<span class="c">${c[0]}</span>`);
      break;
    }
    const m = TOKEN.exec(rest);
    let tok = m ? m[0] : rest;
    // A run of marks ends where a comment begins inside it: ");// why".
    if (m?.[5]) {
      const at = Array.from(tok).findIndex((ch, i) => i > 0 && /[\s;{(,]/.test(tok[i - 1]) && comment.test(rest.slice(i)));
      if (at > 0) tok = tok.slice(0, at);
    }
    rest = rest.slice(tok.length);
    before = tok[tok.length - 1];
    if (!tok.trim()) {
      out.push(html`${tok}`);
      continue;
    }
    const cls = m?.[1] ? "s" : m?.[2] ? "n" : m?.[3] ? (!shell && KEYWORDS.has(tok.toLowerCase()) ? "k" : rest[0] === "(" ? "f" : "t") : "t";
    out.push(html`<span class="${cls}">${tok}</span>`);
  }
  return out;
}

/** The code block: its CSS and rows, sized so the longest line fits `width` on one row. */
function listing(code: CodeSnippet, ink: Ink, width: number, height: number, accent: string) {
  // Commands: no line numbers, and "with" in --force-with-lease is no keyword.
  const numbers = !/^terminal/i.test(code.file);
  const gutter = numbers ? 62 : 0;
  const longest = Math.max(...code.lines.map((l) => l.length), 24);
  const perLine = height / code.lines.length;
  // JetBrains Mono is 0.6em per character.
  const size = Math.max(20, Math.min(36, Math.floor((width - gutter - 44) / (longest * 0.602)), Math.floor(perLine / 1.5)));
  const row = Math.round(Math.min(size * 1.75, perLine));
  const css = `
.code{font-family:${MONO_STACK};font-size:${size}px;line-height:${row}px;font-variant-ligatures:none;color:${ink.text}}
.row{display:flex;height:${row}px;padding:0 22px 0 16px;border-left:6px solid transparent}
.lit{background:${ink.focus};border-left-color:${accent}}
.no{flex:none;width:${gutter}px;padding-right:24px;text-align:right;color:${ink.no}}
.src{white-space:pre}
.k{color:${ink.keyword}}.s{color:${ink.string}}.n{color:${ink.number}}.c{color:${ink.comment}}.f{color:${ink.fn}}
`;
  const comment = commentStart(code.file);
  const rows = code.lines.map(
    (l, i) =>
      html`<div class="${i === code.focus ? "row lit" : "row"}">${numbers ? html`<div class="no">${i + 1}</div>` : ""}<div class="src">${paint(l, comment, !numbers)}</div></div>`
  );
  return { css, rows: html`<div class="code">${rows}</div>` };
}

function editor(spec: ImageSpec, t: ImageTheme, code: CodeSnippet) {
  const list = listing(code, DARK, 928, 500, t.accent);
  const css = `
.glow{position:absolute;right:-200px;bottom:-240px;width:860px;height:860px;border-radius:50%;background:${mix(t.accent, t.bg, t.mode === "dark" ? 0.72 : 0.78)}}
.page{position:absolute;inset:0;display:flex;flex-direction:column;justify-content:center;gap:48px;padding:64px 70px}
.top{display:flex;flex-direction:column;gap:16px}
.headline{font-weight:800;font-size:${headlinePx(spec.headline, 920, 180, 84)}px;line-height:1.05;letter-spacing:-.028em;color:${t.text}}
.subheadline{font-size:30px;line-height:1.35;color:${t.textMuted}}
.win{background:${DARK.bg};border:1.5px solid ${DARK.line};border-radius:24px;overflow:hidden;box-shadow:0 40px 70px -20px rgba(0,0,0,.5)}
.bar{height:66px;display:flex;align-items:center;gap:13px;padding:0 26px;background:${DARK.bar}}
.b{width:17px;height:17px;border-radius:50%}
.file{margin-left:20px;font-family:${MONO_STACK};font-size:23px;color:${DARK.text}}
.pad{padding:28px 0 32px}
${list.css}`;
  const body = html`
<div class="glow"></div>
<div class="page">
  <div class="top">
    <div class="headline">${spec.headline}</div>
    ${spec.subheadline ? html`<div class="subheadline">${spec.subheadline}</div>` : ""}
  </div>
  <div class="win">
    <div class="bar"><div class="b" style="background:#FF6058"></div><div class="b" style="background:#FFBD2E"></div><div class="b" style="background:#28C941"></div>${
      code.file ? html`<div class="file">${code.file}</div>` : ""
    }</div>
    <div class="pad">${list.rows}</div>
  </div>
</div>`;
  return { css, body };
}

function terminal(spec: ImageSpec, t: ImageTheme, code: CodeSnippet) {
  const list = listing(code, DARK, 1000, 540, t.accent);
  const css = `
.screen{position:absolute;inset:0;background:${DARK.bg};display:flex;flex-direction:column}
.tabs{flex:none;height:84px;display:flex;align-items:flex-end;padding:0 40px;background:${DARK.bar}}
.file{height:62px;display:flex;align-items:center;padding:0 32px;border-radius:14px 14px 0 0;background:${DARK.bg};border-top:5px solid ${t.accent};font-family:${MONO_STACK};font-size:25px;color:${DARK.text}}
.mid{flex:1;min-height:0;display:flex;flex-direction:column;justify-content:center;padding:0 40px}
.foot{flex:none;display:flex;flex-direction:column;gap:14px;padding:46px 62px 56px;background:${t.accent}}
.headline{font-weight:800;font-size:${headlinePx(spec.headline, 940, 170, 82)}px;line-height:1.05;letter-spacing:-.028em;color:${t.onAccent}}
.subheadline{font-size:30px;line-height:1.35;color:${t.onAccent}}
${list.css}`;
  const body = html`
<div class="screen">
  <div class="tabs">${code.file ? html`<div class="file">${code.file}</div>` : ""}</div>
  <div class="mid">${list.rows}</div>
  <div class="foot">
    <div class="headline">${spec.headline}</div>
    ${spec.subheadline ? html`<div class="subheadline">${spec.subheadline}</div>` : ""}
  </div>
</div>`;
  return { css, body };
}

function sheet(spec: ImageSpec, t: ImageTheme, code: CodeSnippet) {
  const list = listing(code, LIGHT, 924, 500, "#E0A100");
  const css = `
.field{position:absolute;inset:0;background:${t.accent};display:flex;flex-direction:column;justify-content:center;align-items:center;gap:56px;padding:62px 70px}
.top{display:flex;flex-direction:column;gap:14px;text-align:center;align-items:center}
.headline{font-weight:800;font-size:${headlinePx(spec.headline, 920, 180, 84)}px;line-height:1.05;letter-spacing:-.028em;color:${t.onAccent}}
.subheadline{font-size:30px;line-height:1.35;color:${t.onAccent}}
.wrap{position:relative;width:940px}
.back{position:absolute;left:22px;top:22px;width:100%;height:100%;border-radius:18px;background:${rgba("#000000", 0.22)}}
.paper{position:relative;background:${LIGHT.bg};border-radius:18px;border:3px solid #111827;padding:40px 0 36px;overflow:hidden}
.file{position:absolute;right:34px;top:-24px;padding:7px 22px;border-radius:10px;background:#111827;font-family:${MONO_STACK};font-size:23px;color:#FFFFFF}
${list.css}`;
  const body = html`
<div class="field">
  <div class="top">
    <div class="headline">${spec.headline}</div>
    ${spec.subheadline ? html`<div class="subheadline">${spec.subheadline}</div>` : ""}
  </div>
  <div class="wrap"><div class="back"></div><div class="paper">${list.rows}</div>${code.file ? html`<div class="file">${code.file}</div>` : ""}</div>
</div>`;
  return { css, body };
}

const LAYOUTS = [editor, terminal, sheet];

export const codeSnippet: BrowserTemplate = ({ spec, theme }) => {
  if (!spec.code) throw new Error("code-snippet needs code");
  return LAYOUTS[(spec.variant ?? 0) % LAYOUTS.length](spec, theme, spec.code);
};
