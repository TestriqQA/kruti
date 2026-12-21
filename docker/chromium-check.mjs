// Build-time check for the image-renderer service, run by the Dockerfile the
// way ocr-check.mjs is: start the real service from the files this image
// ships, render one page with a bundled font, and fail the build unless a PNG
// and its text boxes come back. A missing system library, browser or font
// would otherwise only show at run time - as every browser image quietly
// falling back to satori.

import { spawn } from "node:child_process";

const PORT = 3199;
const child = spawn(process.execPath, ["docker/image-renderer.mjs"], {
  env: { ...process.env, IMAGE_RENDERER_PORT: String(PORT) },
  stdio: ["ignore", "inherit", "inherit"],
});

function fail(message) {
  console.error(`chromium-check: FAILED - ${message}`);
  child.kill("SIGKILL");
  process.exit(1);
}

const timer = setTimeout(() => fail("no answer within 60s"), 60_000);

async function waitForHealth() {
  for (let i = 0; i < 100; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/health`);
      if (res.ok) return;
    } catch {
      /* not listening yet */
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  fail("the service did not start");
}

// Every face lib/render/document.ts declares, each used once, so a font file
// that is missing or renamed fails the build here.
const O = "https://kruti-fonts.local/";
const faces = [400, 600, 800]
  .flatMap((w) => [
    `@font-face{font-family:"Inter";font-weight:${w};src:url("${O}Inter-${w}.woff") format("woff")}`,
    `@font-face{font-family:"Noto Sans Devanagari";font-weight:${w};src:url("${O}NotoSansDevanagari-${w}.ttf") format("truetype")}`,
  ])
  .concat(
    [400, 700].map((w) => `@font-face{font-family:"Kalam";font-weight:${w};src:url("${O}Kalam-${w}.ttf") format("truetype")}`),
    `@font-face{font-family:"JetBrains Mono";font-weight:100 800;src:url("${O}JetBrainsMono-VF.ttf") format("truetype")}`,
    `@font-face{font-family:"Newsreader";font-weight:200 800;src:url("${O}Newsreader-VF.ttf") format("truetype")}`
  )
  .concat(`@font-face{font-family:"Noto Emoji";font-weight:100 900;src:url("${O}NotoEmoji-500.ttf") format("truetype")}`)
  .join("\n");
const html = `<!doctype html><html><head><style>
${faces}
body{margin:0;background:#0f172a;color:#fff;font-family:"Inter","Noto Sans Devanagari","Noto Emoji"}
h1{font-weight:800;font-size:48px;padding:40px 40px 0}
p{font-size:24px;padding:0 40px}
</style></head><body><h1>Renderer check</h1>
<p style="font-weight:400">काम ₹ 🚀</p><p style="font-weight:600">काम छोटा</p><p style="font-weight:800">असर बड़ा</p>
<p style="font:400 24px Kalam">Note</p><p style="font:700 24px Kalam">Note</p><p style="font-family:JetBrains Mono">code</p><p style="font-family:Newsreader">news</p>
<img src="https://example.com/blocked.png"></body></html>`;
const EXPECTED = [400, 600, 800].flatMap((w) => [`Inter ${w} loaded`, `Noto Sans Devanagari ${w} loaded`]).concat("Kalam 400 loaded", "Kalam 700 loaded", "JetBrains Mono 100 800 loaded", "Newsreader 200 800 loaded", "Noto Emoji 100 900 loaded");

try {
  await waitForHealth();
  const res = await fetch(`http://127.0.0.1:${PORT}/render`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ html, width: 400, height: 320, timeoutMs: 20_000 }),
  });
  const body = await res.json();
  if (!res.ok) fail(`render answered ${res.status}: ${body.error}`);
  const png = Buffer.from(body.png ?? "", "base64");
  if (png.length < 100 || png.readUInt32BE(0) !== 0x89504e47) fail("no PNG came back");
  const heading = (body.texts ?? []).find((t) => t.text === "Renderer check");
  if (!heading || heading.fontSize !== 48 || !(heading.width > 100)) fail(`text boxes look wrong: ${JSON.stringify(body.texts)}`);
  const missing = EXPECTED.filter((f) => !(body.fonts ?? []).includes(f));
  if (missing.length > 0) fail(`bundled fonts did not load: ${missing.join(", ")} (got ${JSON.stringify(body.fonts)})`);
  console.log(`chromium-check: OK (${png.length} byte PNG in ${body.ms}ms, heading ${Math.round(heading.width)}px wide)`);
  clearTimeout(timer);
  child.kill("SIGTERM");
  process.exit(0);
} catch (err) {
  fail(err?.message || String(err));
}
