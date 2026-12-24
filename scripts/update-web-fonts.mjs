/**
 * Refreshes the local Google Fonts copies in lib/web-fonts.
 * Run after changing a font in app/layout.tsx: node scripts/update-web-fonts.mjs
 *
 * Handles one file per subset (variable fonts, one style). Adding italics needs
 * the style in the file names too; until then it stops without writing.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "../lib/web-fonts");
const { FAMILIES } = createRequire(import.meta.url)(path.join(dir, "google-fonts.cjs"));

// The browser next/font itself claims to be, so Google answers with woff2.
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/104.0.0.0 Safari/537.36";

async function get(url) {
  const res = await fetch(url, { headers: { "user-agent": UA } });
  if (!res.ok) throw new Error(`${res.status} for ${url}`);
  return res;
}

// Everything is downloaded and checked before anything is written.
const files = new Map();
for (const [url, name] of Object.entries(FAMILIES)) {
  let css = await (await get(url)).text();
  const names = new Map();
  let subset = "";
  for (const line of css.split("\n")) {
    subset = /\/\* (.+?) \*\//.exec(line)?.[1] ?? subset;
    const src = /src: url\((.+?)\)/.exec(line)?.[1];
    if (!src || names.has(src)) continue;
    if (!/^https:\/\/fonts\.gstatic\.com\/.+\.woff2$/.test(src)) throw new Error(`Unexpected font link: ${src}`);
    const file = `${name}-${subset}.woff2`;
    if (files.has(file)) throw new Error(`Two files for ${file}`);
    const data = Buffer.from(await (await get(src)).arrayBuffer());
    if (data.toString("latin1", 0, 4) !== "wOF2") throw new Error(`Not a woff2 file: ${src}`);
    names.set(src, file);
    files.set(file, data);
  }
  if (!names.size) throw new Error(`No fonts in ${url}`);
  for (const [src, file] of names) css = css.replaceAll(src, `./${file}`);
  files.set(`${name}.css`, css);
}

for (const old of fs.readdirSync(dir)) if (/\.(css|woff2)$/.test(old)) fs.rmSync(path.join(dir, old));
for (const [file, data] of files) fs.writeFileSync(path.join(dir, file), data);
console.log(`${files.size} files written to lib/web-fonts`);
