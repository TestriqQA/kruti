// Keep in step with lib/render/document.ts: FONT_ORIGIN and the lib/fonts file
// names its @font-face rules ask for.
//
// The image-renderer service: headless Chromium behind a tiny HTTP API, run as
// its own compose service (compose.yaml "image-renderer") from the app's image.
//
//   POST /render  {html, width, height, timeoutMs}
//              -> {png (base64), texts: [...laid-out text boxes], ms}
//   GET  /health  -> {ok, browser: "up" | "idle", queued}
//   node docker/image-renderer.mjs --healthcheck   (the compose probe)
//
// The service is deliberately dumb. The app builds the HTML from its own
// templates (lib/render/templates), escaping every string, and verifies the
// result (lib/image-verify.ts verifyBrowserRender). Nothing here knows about
// posts, specs or users, and the container gets no secrets.
//
// Safety and memory, in the order they matter:
//   - Every request the page makes is refused except our own fonts, served
//     from memory. JavaScript is off in the page. The container also sits on an
//     internal network with no way out (compose.yaml).
//   - One render at a time; a short queue; anything past it is refused at once
//     so the app falls back to satori instead of waiting.
//   - One browser for the process, a fresh context per render, always closed.
//     A crashed browser is relaunched on the next request; an idle one is closed
//     after IDLE_MS so the box gets its memory back between generations.

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

const PORT = Number(process.env.IMAGE_RENDERER_PORT || 3100);
const IDLE_MS = Number(process.env.IMAGE_RENDERER_IDLE_MS || 5 * 60_000);
const MAX_QUEUE = 6;
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const MAX_TIMEOUT_MS = 20_000;
const MAX_SIDE_PX = 2160;
/** Fonts are requested from this made-up origin and answered from memory. */
const FONT_ORIGIN = "https://kruti-fonts.local/";

if (process.argv.includes("--healthcheck")) {
  const req = http.get({ host: "127.0.0.1", port: PORT, path: "/health", timeout: 4_000 }, (res) => {
    process.exit(res.statusCode === 200 ? 0 : 1);
  });
  req.on("timeout", () => req.destroy());
  req.on("error", () => process.exit(1));
} else {
  start();
}

// ─── Fonts ───────────────────────────────────────────────────────────────────

function loadFonts() {
  const dir = path.join(process.cwd(), "lib", "fonts");
  const fonts = new Map();
  for (const name of fs.readdirSync(dir)) {
    const ext = path.extname(name).toLowerCase();
    const type = ext === ".woff" ? "font/woff" : ext === ".woff2" ? "font/woff2" : ext === ".ttf" ? "font/ttf" : null;
    if (type) fonts.set(name, { body: fs.readFileSync(path.join(dir, name)), type });
  }
  if (fonts.size === 0) throw new Error(`no fonts in ${dir}`);
  return fonts;
}

// ─── Browser ─────────────────────────────────────────────────────────────────

let browser = null;
let launching = null;
let idleTimer = null;

/** A launch is bounded by the request's time like every other step. */
async function getBrowser(timeoutMs) {
  if (browser?.isConnected()) return browser;
  if (!launching) {
    launching = chromium
      .launch({
        headless: true,
        timeout: Math.max(1_000, timeoutMs),
        // --disable-dev-shm-usage: page memory goes to /tmp, not /dev/shm,
        // which is only 64 MB inside `docker build` (the chromium-check) and
        // crashes tabs there; compose's shm_size covers run time either way.
        // --js-flags=--jitless: pages run no JavaScript anyway (javaScriptEnabled
        // false below), so V8's JIT is dead weight and attack surface.
        args: [
          "--disable-gpu",
          "--disable-dev-shm-usage",
          "--js-flags=--jitless",
          "--disable-extensions",
          "--mute-audio",
          "--no-first-run",
          "--hide-scrollbars",
        ],
        // The nextjs user has no home: give fontconfig a writable cache.
        env: { ...process.env, XDG_CACHE_HOME: "/tmp/.cache" },
      })
      .then((b) => {
        b.on("disconnected", () => {
          if (browser === b) browser = null;
        });
        browser = b;
        return b;
      })
      .finally(() => {
        launching = null;
      });
  }
  return launching;
}

function stopIdle() {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = null;
}

/** Re-armed after every render, passed or failed; cleared while one runs. */
function touchIdle() {
  stopIdle();
  idleTimer = setTimeout(() => {
    const b = browser;
    browser = null;
    if (b) b.close().catch(() => {});
  }, IDLE_MS);
  idleTimer.unref();
}

/**
 * Every element that holds text directly, with what the verifier needs: the
 * tight box of its glyphs, font size, colour, the backgrounds behind it, and
 * whether the text spills out of its box or is cut off by a clipping ancestor.
 * Runs inside the page.
 */
function collectTexts() {
  const out = [];
  const visible = (r) => r.width > 0 && r.height > 0;
  for (const el of document.body.querySelectorAll("*")) {
    if (el.closest("script, style, noscript, template")) continue;
    let direct = false;
    for (const n of el.childNodes) {
      if (n.nodeType === 3 && n.nodeValue.trim()) {
        direct = true;
        break;
      }
    }
    if (!direct) continue;
    const cs = getComputedStyle(el);
    const range = document.createRange();
    range.selectNodeContents(el);
    const rects = Array.from(range.getClientRects()).filter(visible);
    let left = 0, top = 0, right = 0, bottom = 0;
    if (rects.length > 0) {
      left = Math.min(...rects.map((r) => r.left));
      top = Math.min(...rects.map((r) => r.top));
      right = Math.max(...rects.map((r) => r.right));
      bottom = Math.max(...rects.map((r) => r.bottom));
    }

    const backgrounds = [];
    let backgroundImage = false;
    let opaque = false;
    let opacity = 1;
    let clipped = false;
    // Clipping is judged on the element's whole box, not just its glyphs: a
    // chat bubble whose text still shows but whose bottom edge is cut off by
    // the thread is a broken image too.
    const own = el.getBoundingClientRect();
    for (let a = el; a; a = a.parentElement) {
      const s = getComputedStyle(a);
      opacity *= Number(s.opacity);
      // Backgrounds from the text outwards, up to the first solid colour: a
      // gradient further out is painted over and does not matter.
      if (!backgroundImage && !opaque) {
        if (s.backgroundImage && s.backgroundImage !== "none") backgroundImage = true;
        else {
          backgrounds.push(s.backgroundColor);
          const m = s.backgroundColor.match(/rgba?\(([^)]+)\)/);
          const alpha = m ? m[1].split(/[\s,/]+/).filter(Boolean)[3] : undefined;
          if (m && (alpha === undefined || Number(alpha) >= 1)) opaque = true;
        }
      }
      if (a !== el && (s.overflowX !== "visible" || s.overflowY !== "visible")) {
        const box = a.getBoundingClientRect();
        if (own.left < box.left - 1 || own.top < box.top - 1 || own.right > box.right + 1 || own.bottom > box.bottom + 1) clipped = true;
      }
    }

    // scrollWidth only means something on a box that lays out its own content.
    // Vertically, a tight line-height (1.06 on a headline) already puts the
    // font's ascent and descent past the line box, which Chromium counts as
    // overflow; a real spill is at least a whole extra line, so allow a third
    // of the font size before calling it one.
    const fontPx = parseFloat(cs.fontSize) || 16;
    const boxy = cs.display !== "inline" && el.clientWidth > 0;
    const overflows =
      boxy && (el.scrollWidth > el.clientWidth + 2 || el.scrollHeight > el.clientHeight + Math.max(2, fontPx / 3));

    out.push({
      text: el.textContent || "",
      left,
      top,
      width: right - left,
      height: bottom - top,
      fontSize: parseFloat(cs.fontSize) || null,
      color: cs.color,
      backgrounds,
      backgroundImage,
      opacity,
      hidden: cs.visibility !== "visible" || cs.display === "none" || rects.length === 0,
      overflows,
      clipped,
    });
  }
  return out;
}

async function renderOnce(fonts, job) {
  const left = () => job.deadline - Date.now();
  if (left() < 500) throw new Error("out of time before the render started");
  const b = await getBrowser(left());
  const context = await b.newContext({
    viewport: { width: job.width, height: job.height },
    deviceScaleFactor: 1,
    javaScriptEnabled: false,
  });
  // A render past its time is stopped here, not just abandoned: closing the
  // context fails every pending step at once and frees the queue for the next.
  const kill = setTimeout(() => context.close().catch(() => {}), Math.max(0, left()));
  try {
    await context.route("**/*", async (route) => {
      try {
        const url = route.request().url();
        if (url.startsWith(FONT_ORIGIN)) {
          const font = fonts.get(decodeURIComponent(url.slice(FONT_ORIGIN.length)));
          if (font) return await route.fulfill({ status: 200, body: font.body, contentType: font.type });
        }
        await route.abort("blockedbyclient");
      } catch {
        // The context closed under the request (timeout): nothing to answer.
      }
    });
    const page = await context.newPage();
    page.setDefaultTimeout(Math.max(1, left()));
    await page.setContent(job.html, { waitUntil: "load", timeout: Math.max(1, left()) });
    // Which faces the page actually used, and whether each loaded: a face that
    // failed to load would draw in a fallback font the verifier cannot see.
    const faces = await page.evaluate(() =>
      document.fonts.ready.then(() => Array.from(document.fonts, (f) => `${f.family.replace(/"/g, "")} ${f.weight} ${f.status}`))
    );
    const texts = await page.evaluate(collectTexts);
    const png = await page.screenshot({
      type: "png",
      clip: { x: 0, y: 0, width: job.width, height: job.height },
      animations: "disabled",
      timeout: Math.max(1, left()),
    });
    const used = faces.filter((f) => !f.endsWith(" unloaded"));
    // A face that failed to load means the text was drawn in some other font
    // (or as empty boxes - the image ships no system fonts). The DOM still
    // reads correctly, so the verifier would pass it: refuse it here instead,
    // and the app draws the image with satori.
    const broken = used.filter((f) => f.endsWith(" error"));
    if (broken.length > 0) throw new Error(`fonts failed to load: ${broken.join(", ")}`);
    return { png, texts, fonts: used };
  } finally {
    clearTimeout(kill);
    await context.close().catch(() => {});
  }
}

async function render(fonts, job) {
  try {
    return await renderOnce(fonts, job);
  } catch (err) {
    // A browser that died mid-render is relaunched once, if time allows; any
    // other failure (bad HTML, timeout, a font) is the request's.
    if (browser?.isConnected() || job.deadline - Date.now() < 1_000) throw err;
    browser = null;
    return await renderOnce(fonts, job);
  }
}

// ─── Queue + HTTP ────────────────────────────────────────────────────────────

let running = Promise.resolve();
let queued = 0;

let lastError = null;
let failuresInARow = 0;

/**
 * One job at a time. The queue moves on only when a render has really ended -
 * every step inside it is bounded by the job's deadline - so two renders never
 * share the browser and its memory.
 */
function enqueue(task) {
  queued++;
  const next = running.then(task, task);
  running = next.then(
    () => {},
    () => {}
  );
  return next.finally(() => {
    queued--;
  });
}

function send(res, status, body) {
  const json = JSON.stringify(body);
  res.writeHead(status, { "content-type": "application/json", "content-length": Buffer.byteLength(json) });
  res.end(json);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error("body too large"), { status: 413 }));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(Object.assign(new Error("body is not JSON"), { status: 400 }));
      }
    });
    req.on("error", reject);
  });
}

function parseJob(body) {
  const width = Math.round(Number(body?.width));
  const height = Math.round(Number(body?.height));
  if (typeof body?.html !== "string" || !body.html) return null;
  if (!(width >= 16 && width <= MAX_SIDE_PX && height >= 16 && height <= MAX_SIDE_PX)) return null;
  const timeoutMs = Math.max(1_000, Math.min(MAX_TIMEOUT_MS, Number(body.timeoutMs) || 10_000));
  // The clock starts when the request ARRIVES: time spent queued behind
  // another render is time the caller has already waited.
  return { html: body.html, width, height, deadline: Date.now() + timeoutMs };
}

function start() {
  const fonts = loadFonts();
  // One bad render must not take the service down with it.
  process.on("unhandledRejection", (err) => console.error("[image-renderer] unhandled:", err?.message || err));
  const server = http.createServer(async (req, res) => {
    try {
      if (req.method === "GET" && req.url === "/health") {
        // Stays 200 while renders fail (the app falls back to satori on its
        // own); the counters make a broken browser visible from outside.
        return send(res, 200, { ok: true, browser: browser?.isConnected() ? "up" : "idle", queued, failuresInARow, lastError });
      }
      if (req.method !== "POST" || req.url !== "/render") return send(res, 404, { error: "not found" });

      const job = parseJob(await readJson(req));
      if (!job) return send(res, 400, { error: "need html, width and height" });
      if (queued >= MAX_QUEUE) return send(res, 503, { error: "busy" });

      const started = Date.now();
      let gone = false;
      res.on("close", () => {
        if (!res.writableEnded) gone = true;
      });
      const out = await enqueue(async () => {
        // A caller that gave up while this waited has already drawn its image
        // with satori; rendering it now would only delay the next one.
        if (gone) throw Object.assign(new Error("caller went away"), { status: 499 });
        stopIdle();
        try {
          return await render(fonts, job);
        } finally {
          touchIdle();
        }
      });
      const ms = Date.now() - started;
      failuresInARow = 0;
      console.log(`[image-renderer] ${job.width}x${job.height} in ${ms}ms (${out.texts.length} text boxes)`);
      return send(res, 200, { png: out.png.toString("base64"), texts: out.texts, fonts: out.fonts, ms });
    } catch (err) {
      if (err?.status !== 499 && err?.status !== 400 && err?.status !== 413) {
        failuresInARow++;
        lastError = String(err?.message || err).slice(0, 200);
      }
      console.error("[image-renderer] render failed:", err?.message || err);
      if (!res.headersSent) send(res, err?.status || 500, { error: String(err?.message || err).slice(0, 300) });
    }
  });
  server.requestTimeout = MAX_TIMEOUT_MS + 5_000;
  server.listen(PORT, "0.0.0.0", () => console.log(`[image-renderer] listening on :${PORT}`));

  const stop = () => {
    server.close();
    Promise.resolve(browser?.close())
      .catch(() => {})
      .finally(() => process.exit(0));
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}
