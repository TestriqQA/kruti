import { html, raw, type SafeHtml } from "@/lib/render/html";
import type { ImageTheme } from "@/lib/image-themes";

/**
 * The page every browser template renders into.
 *
 * Fonts are the same files satori uses (lib/fonts), requested from a made-up
 * origin that the image-renderer service answers from memory - it refuses
 * every other request, so a template cannot pull anything from the network.
 * Same order as getRenderFonts(): Inter, then Devanagari (Hindi, the rupee
 * sign), then the monochrome emoji font. Keep FONT_ORIGIN and the file names in
 * step with docker/image-renderer.mjs (which serves lib/fonts by file name) and
 * docker/chromium-check.mjs (which checks every face loads).
 */

export const FONT_ORIGIN = "https://kruti-fonts.local/";

export const FONT_STACK = `"Inter", "Noto Sans Devanagari", "Noto Emoji", sans-serif`;

/** Handwriting (sticky notes). Kalam draws Hindi as well as Latin. */
export const HAND_STACK = `"Kalam", "Noto Sans Devanagari", "Noto Emoji", sans-serif`;
/** Code. */
export const MONO_STACK = `"JetBrains Mono", "Noto Sans Devanagari", "Noto Emoji", monospace`;

/** Newspaper and article type. */
export const SERIF_STACK = `"Newsreader", "Noto Sans Devanagari", "Noto Emoji", serif`;

const FONT_FACES = [400, 600, 800]
  .flatMap((w) => [
    `@font-face{font-family:"Inter";font-weight:${w};font-style:normal;src:url("${FONT_ORIGIN}Inter-${w}.woff") format("woff")}`,
    `@font-face{font-family:"Noto Sans Devanagari";font-weight:${w};font-style:normal;src:url("${FONT_ORIGIN}NotoSansDevanagari-${w}.ttf") format("truetype")}`,
  ])
  // Kalam declares 1.6em of ascent and descent, far past its glyphs, so stacked
  // lines would measure as overlapping: the overrides give its real extent.
  .concat(
    [400, 700].map((w) => `@font-face{font-family:"Kalam";font-weight:${w};src:url("${FONT_ORIGIN}Kalam-${w}.ttf") format("truetype");ascent-override:90%;descent-override:32%;line-gap-override:0%}`),
    `@font-face{font-family:"JetBrains Mono";font-weight:100 800;src:url("${FONT_ORIGIN}JetBrainsMono-VF.ttf") format("truetype")}`,
    `@font-face{font-family:"Newsreader";font-weight:200 800;src:url("${FONT_ORIGIN}Newsreader-VF.ttf") format("truetype")}`
  )
  .concat(`@font-face{font-family:"Noto Emoji";font-weight:100 900;src:url("${FONT_ORIGIN}NotoEmoji-500.ttf") format("truetype")}`)
  .join("\n");

export interface DocumentInput {
  width: number;
  height: number;
  theme: ImageTheme;
  /** Trusted CSS written in a template. */
  css: string;
  body: SafeHtml;
}

export function renderDocument({ width, height, theme, css, body }: DocumentInput): string {
  return html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>
${raw(FONT_FACES)}
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:${width}px;height:${height}px;overflow:hidden}
body{background:${theme.bg};color:${theme.text};font-family:${raw(FONT_STACK)};-webkit-font-smoothing:antialiased;text-rendering:geometricPrecision}
${raw(css)}
</style>
</head>
<body>${body}</body>
</html>`.value;
}

/** `#RRGGBB` plus an alpha, as rgba(). Theme colours are always 6-digit hex. */
export function rgba(hex: string, alpha: number): string {
  const h = hex.replace("#", "");
  const n = parseInt(h.length === 3 ? h.split("").map((c) => c + c).join("") : h.slice(0, 6), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/** Up to two initials for an avatar, "YN" when there is no name. */
export function initialsOf(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0])
      .join("")
      .toUpperCase() || "YN"
  );
}

/** `fill` moved `amount` (0-1) away from the colour of the text on it, so contrast only ever grows. */
export function away(fill: string, ink: string, amount: number): string {
  const sum = [1, 3, 5].reduce((n, at) => n + parseInt(ink.slice(at, at + 2), 16), 0);
  return mix(fill, sum > 382 ? "#000000" : "#FFFFFF", amount);
}

/** `a` moved `amount` (0-1) of the way to `b`, as opaque hex: a tint the verifier can measure text against. */
export function mix(a: string, b: string, amount: number): string {
  const ch = (hex: string, at: number) => parseInt(hex.replace("#", "").slice(at, at + 2), 16);
  return `#${[0, 2, 4].map((at) => Math.round(ch(a, at) + (ch(b, at) - ch(a, at)) * amount).toString(16).padStart(2, "0")).join("")}`;
}
