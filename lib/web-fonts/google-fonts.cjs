/**
 * Local copies of the Google Fonts that app/layout.tsx loads.
 *
 * next/font/google downloads its CSS and font files on every build. On
 * 24 Dec 2026 Google answered one request with links the loader could not read,
 * and a production build failed for a reason that was not in our code.
 *
 * next.config.mjs points NEXT_FONT_GOOGLE_MOCKED_RESPONSES at this file. The
 * loader then takes the CSS from here, and the font files from disk, instead of
 * the network. Everything after that is the normal loader, so the built CSS,
 * file names, preloads and fallback metrics are the same as with the download.
 *
 * Keys are the exact URLs the loader asks for. Change a font, weight or display
 * value in app/layout.tsx and the build stops with "Missing mocked response for
 * URL: ...". Put that URL here and run: node scripts/update-web-fonts.mjs
 * (next dev only logs that message and shows a fallback font; restart it after
 * running the script.)
 */
const fs = require("fs");
const path = require("path");

const FAMILIES = {
  "https://fonts.googleapis.com/css2?family=Inter:wght@100..900&display=swap": "inter",
  "https://fonts.googleapis.com/css2?family=Inter+Tight:wght@500;600;700&display=swap": "inter-tight",
  "https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@500;600;700;800&display=swap": "plus-jakarta-sans",
};

// The loader reads a font from disk only when its path starts with "/", so the
// drive letter comes off on Windows.
const dir = __dirname.replace(/^[A-Za-z]:/, "").replace(/\\/g, "/");

const responses = {};
for (const [url, name] of Object.entries(FAMILIES)) {
  const file = path.join(__dirname, `${name}.css`);
  // Missing only while scripts/update-web-fonts.mjs is adding a new family.
  if (!fs.existsSync(file)) continue;
  responses[url] = fs
    .readFileSync(file, "utf8")
    .replace(/\r\n/g, "\n")
    .replace(/url\(\.\//g, `url(${dir}/`);
}

module.exports = responses;
// Not enumerable: the loader only looks responses up by URL.
Object.defineProperty(module.exports, "FAMILIES", { value: FAMILIES });
