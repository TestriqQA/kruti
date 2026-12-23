import sharp from "sharp";
import { IMAGE_SIZE, type RenderedNode } from "@/lib/render-card";
import type { ImageTheme } from "@/lib/image-themes";
import type { ImageSpec } from "@/lib/image-spec";
import { recognizeText, type OcrWord } from "@/lib/ocr";
import { readImageTexts } from "@/lib/gemini";
import type { BrowserTextBox } from "@/lib/render/browser-client";

/**
 * Image verification - checks a finished image against the SAME ImageSpec it
 * was rendered from, before anything is uploaded (server-only).
 *
 * Two very different checkers, because the two renderers fail differently:
 *
 *   Code route (satori). The renderer is exact about spelling, so what can go
 *   wrong is LAYOUT: a string cut or dropped, a box pushed out of the frame,
 *   two labels drawn on top of each other, type too small, or a colour pair
 *   that does not read. Satori already knows where every element landed and
 *   what it says (render-card's `onNode`), so this reads that layout instead of
 *   the pixels - pure, no I/O, well under 10ms, and no OCR.
 *
 *   Model route (Gemini image). The layout is the model's, but spelling is the
 *   known weakness, so this reads the pixels: basic sharp checks (square, big
 *   enough, not blank), then OCR for the required words with a fuzzy recall
 *   threshold - OCR on stylised art is itself imperfect, and a strict match
 *   would reject good images.
 *
 * A verifier that could not RUN (OCR unavailable or out of time) returns
 * "skipped", never "fail": the caller delivers and logs it. Failing an image
 * because our own checker was slow would turn an infrastructure hiccup into a
 * paid regeneration.
 */

export type VerifyStatus = "pass" | "fail" | "skipped";

export interface CodeVerifyResult {
  status: "pass" | "fail";
  /** Human-readable, one per problem. Also the failure notes a retry reads. */
  issues: string[];
  /**
   * The spec strings behind the failures, by field ("headline", "nodes[2]",
   * "chart.points[0].label", ...), so a tightened retry knows exactly what to
   * shorten or drop. Deduplicated; empty when only frame-level checks failed.
   */
  failing: { field: string; text: string }[];
}

export interface ModelVerifyResult {
  status: VerifyStatus;
  issues: string[];
}

// ─── Thresholds ──────────────────────────────────────────────────────────────

/** Sub-pixel layout rounding and antialiasing; anything beyond this is real. */
const FRAME_TOLERANCE_PX = 2;
/**
 * Smallest type allowed for required text. ~20px on a 1080 frame is ~11px on a
 * phone feed, the floor for reading without zooming. The decorative step tags
 * (17px) are not required text, so they are not held to it.
 */
const MIN_FONT_PX = 20;
/** WCAG AA for body text - the bar every palette is built to (image-themes.ts). */
const MIN_CONTRAST = 4.5;
/** Two text boxes may touch (tight line-height); sharing more than this is a collision. */
const OVERLAP_MIN_PX = 4;

/** 1K is the smallest size resolveImageSize() ever asks the model for. */
const MIN_MODEL_IMAGE_PX = 1000;
/** Width/height may differ by this fraction and still count as 1:1. */
const SQUARE_TOLERANCE = 0.02;
/**
 * Below this per-channel standard deviation the image is a flat field - a
 * blank or failed generation. A real graphic sits well above 20.
 */
const BLANK_STDEV = 6;
/** The headline is the point of the image: most of its words must read. */
const HEADLINE_RECALL = 0.8;
/** Smaller lettering (chips, labels) OCRs worse on stylised art. */
const OTHER_RECALL = 0.6;
/** ...and a share of the secondary strings may still be missed entirely. */
const OTHER_PRESENT_SHARE = 0.7;
/** Default OCR budget, all passes together; past it recognizeText() returns null. */
const OCR_TIMEOUT_MS = 8000;
/**
 * Size of the first read. Measured on eight real 4K images: at 1024px the pills
 * and small captions of two good images did not read, and one "6 hours" drawn
 * twice was read once, so the repeat passed. At 1400px all three read, for
 * about 0.3s more.
 */
const OCR_FIRST_MAX_SIDE = 1400;
/** Longest the scene-label read may take; past it the image is delivered on the OCR verdict. */
export const LABEL_CHECK_MS = 6000;
/** Below this there is no point starting the call (it takes 1-2s). */
const LABEL_CHECK_MIN_MS = 2500;
/** The picture sent for the scene-label read: enough for small hand-lettering, ~1.2k tokens. */
const LABEL_CHECK_MAX_SIDE = 1280;
/**
 * Further reads, in order, and ONLY while the words read so far would fail the
 * image - a clean image is read once. White-only covers white type over a photo
 * ("App speed" read as "pp speed" across a sunlit window); the smaller read
 * sometimes splits the page differently and finds a line the larger one skipped.
 */
const OCR_RETRY_PASSES: { maxSide: number; whiteTextOnly?: boolean }[] = [
  { maxSide: 1400, whiteTextOnly: true },
  { maxSide: 1024 },
];
/** With less than this left another read would only be cut off. */
const OCR_MIN_PASS_MS = 500;

// ─── Text normalisation (shared by both checkers) ───────────────────────────

// Unicode-aware classes, built with the RegExp constructor because the
// tsconfig target (ES5) rejects the `u` flag in regex literals. Node runs them
// natively either way.
const WORD_CHAR = new RegExp("[\\p{L}\\p{N}]", "u");
const LATIN_CHAR = new RegExp("[\\p{Script=Latin}\\p{N}]", "u");
const COMBINING_MARKS = new RegExp("\\p{M}", "gu");
const ALL_LETTERS = new RegExp("^\\p{L}+$", "u");
const TOKEN_SPLIT = new RegExp("[^\\p{L}\\p{N}%]+", "u");

/**
 * Comparable form of a string: NFKC, curly quotes and dashes folded, case and
 * whitespace collapsed. The layouts upper-case some labels (comparison sides)
 * and the spec's strings come from a model that likes typographic quotes, so a
 * byte compare would fail on text that is visibly correct.
 */
export function normalizeText(s: string): string {
  return (s ?? "")
    .normalize("NFKC")
    .replace(/[‘’‚‛′]/g, "'")
    .replace(/[“”„‟″]/g, '"')
    .replace(/[‐-―−]/g, "-")
    .replace(/…/g, "...")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** True when `needle` occurs in `hay` on word boundaries (not mid-word). */
function containsPhrase(hay: string, needle: string): boolean {
  if (!needle) return true;
  let from = 0;
  for (;;) {
    const i = hay.indexOf(needle, from);
    if (i < 0) return false;
    const before = i === 0 ? "" : hay[i - 1];
    const after = hay[i + needle.length] ?? "";
    if (!isWordChar(before) && !isWordChar(after)) return true;
    from = i + 1;
  }
}

function isWordChar(c: string): boolean {
  return !!c && WORD_CHAR.test(c);
}

// ─── Spec field map ──────────────────────────────────────────────────────────

/**
 * Every string the spec carries, labelled with the field it came from, in the
 * order a tightened retry would care about. requiredText is computed from these
 * same fields (lib/image-spec.ts), so a required string always resolves to a
 * field; anything that does not is reported under its requiredText index.
 */
function specFieldEntries(spec: ImageSpec): Array<{ field: string; text: string }> {
  const out: Array<{ field: string; text: string }> = [];
  const add = (field: string, text: string | undefined) => {
    if (text && text.trim()) out.push({ field, text });
  };
  add("headline", spec.headline);
  add("subheadline", spec.subheadline);
  add("bodyText", spec.bodyText);
  add("statLine", spec.statLine);
  (spec.nodes ?? []).forEach((t, i) => add(`nodes[${i}]`, t));
  (spec.notes ?? []).forEach((t, i) => add(`notes[${i}]`, t));
  (spec.cards ?? []).forEach((t, i) => add(`cards[${i}]`, t));
  (spec.sideLabels ?? []).forEach((t, i) => add(`sideLabels[${i}]`, t));
  (spec.markers ?? []).forEach((t, i) => add(`markers[${i}]`, t));
  (spec.tip ?? []).forEach((t, i) => add(`tip[${i}]`, t));
  add("core", spec.core);
  (spec.axes ?? []).forEach((t, i) => add(`axes[${i}]`, t));
  (spec.passage ?? []).forEach((p, i) => {
    add(`passage[${i}].text`, p.text);
    add(`passage[${i}].note`, p.note);
  });
  add("code.file", spec.code?.file);
  (spec.code?.lines ?? []).forEach((t, i) => add(`code.lines[${i}]`, t));
  add("chatWith", spec.chatWith);
  (spec.messages ?? []).forEach((m, i) => add(`messages[${i}]`, m.text));
  (spec.chips ?? []).forEach((t, i) => add(`chips[${i}]`, t));
  (spec.labels ?? []).forEach((t, i) => add(`labels[${i}]`, t));
  if (spec.chart) {
    spec.chart.points.forEach((p, i) => {
      add(`chart.points[${i}].label`, p.label);
      add(`chart.points[${i}].display`, p.display);
    });
    add("chart.note", spec.chart.note);
  }
  return out;
}

function fieldResolver(spec: ImageSpec): (text: string, index: number) => string {
  const byText = new Map<string, string>();
  for (const e of specFieldEntries(spec)) {
    const k = normalizeText(e.text);
    if (!byText.has(k)) byText.set(k, e.field);
  }
  return (text, index) => byText.get(normalizeText(text)) ?? `requiredText[${index}]`;
}

// ─── Code route ──────────────────────────────────────────────────────────────

interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

/** One laid-out text element, whichever renderer drew it. */
interface TextBox {
  /** Position in the renderer's own list, for the satori ancestor walk. */
  i: number;
  /** As drawn, for the "was cut to" message. */
  raw: string;
  norm: string;
  left: number;
  top: number;
  width: number;
  height: number;
  /** Lazy: only the elements carrying required text are measured. */
  fontSize: () => number | null;
  /** Lazy contrast ratio against what is behind it; null = cannot be known. */
  contrast: () => number | null;
  /** Renderer-specific failures (browser: overflows its box, clipped, hidden). */
  problems: string[];
}

/**
 * Verify a satori render against its spec from the layout alone.
 *
 * `nodes` is everything render-card's `onNode` reported for ONE render, in the
 * order Satori emitted it: pre-order, absolute frame coordinates, which is what
 * lets the ancestor chain (inherited colour, font size, background) be rebuilt
 * from box containment without a second pass over the JSX.
 *
 * Pure and synchronous; a few hundred nodes take well under a millisecond.
 */
export function verifyCodeRender(nodes: RenderedNode[], spec: ImageSpec, theme: ImageTheme): CodeVerifyResult {
  if (nodes.length === 0) {
    return { status: "fail", issues: ["render reported no layout (no nodes)"], failing: [] };
  }
  const parent = buildParents(nodes);
  const texts: TextBox[] = [];
  nodes.forEach((node, i) => {
    const raw = typeof node.textContent === "string" ? node.textContent : "";
    const norm = normalizeText(raw);
    if (!norm) return;
    texts.push({
      i,
      raw,
      norm,
      left: node.left,
      top: node.top,
      width: node.width,
      height: node.height,
      fontSize: () => inheritedNumber(nodes, parent, i, "fontSize"),
      contrast: () => contrastAt(nodes, parent, i, theme),
      problems: [],
    });
  });
  return checkLaidOutText(texts, spec, { width: IMAGE_SIZE, height: IMAGE_SIZE });
}

/**
 * Verify a browser render (the image-renderer service's text boxes) with the
 * same rules as satori, plus what only a real browser can report: text wider
 * or taller than its own box, text cut off by a clipping ancestor, and
 * required text that is not visible at all.
 *
 * The service gives computed colours and the background chain, so contrast is
 * worked out here with the same maths; a gradient or picture behind the text
 * makes it unknown, never a failure.
 */
export function verifyBrowserRender(
  boxes: BrowserTextBox[],
  spec: ImageSpec,
  frame: { width: number; height: number }
): CodeVerifyResult {
  if (boxes.length === 0) {
    return { status: "fail", issues: ["render reported no text"], failing: [] };
  }
  const texts: TextBox[] = [];
  boxes.forEach((b, i) => {
    const raw = typeof b.text === "string" ? b.text : "";
    const norm = normalizeText(raw);
    if (!norm) return;
    const problems: string[] = [];
    if (b.hidden) problems.push("is not visible");
    else {
      if (b.overflows) problems.push("overflows its box");
      if (b.clipped) problems.push("is cut off");
    }
    texts.push({
      i,
      raw,
      norm,
      left: b.left,
      top: b.top,
      width: b.width,
      height: b.height,
      fontSize: () => (typeof b.fontSize === "number" && Number.isFinite(b.fontSize) ? b.fontSize : null),
      contrast: () => browserContrast(b),
      problems,
    });
  });
  return checkLaidOutText(texts, spec, frame);
}

function browserContrast(b: BrowserTextBox): number | null {
  if (b.backgroundImage) return null;
  const fg = parseColor(b.color);
  if (!fg) return null;
  fg.a *= Math.max(0, Math.min(1, b.opacity ?? 1));
  const layers: Rgba[] = [];
  for (const raw of b.backgrounds ?? []) {
    const c = parseColor(raw);
    if (!c) return null;
    if (c.a <= 0) continue;
    layers.push(c);
    if (c.a >= 1) break;
  }
  // Nothing opaque up to <html>: the browser paints the canvas white.
  let bg: Rgba = { r: 255, g: 255, b: 255, a: 1 };
  for (let l = layers.length - 1; l >= 0; l--) bg = blend(layers[l], bg);
  return contrastRatio(blend(fg, bg), bg);
}

/** The checks both renderers share, over their laid-out text. */
function checkLaidOutText(texts: TextBox[], spec: ImageSpec, frame: { width: number; height: number }): CodeVerifyResult {
  const issues: string[] = [];
  const failing = new Map<string, { field: string; text: string }>();
  const fieldOf = fieldResolver(spec);
  const flag = (text: string, index: number, issue: string) => {
    issues.push(issue);
    const field = fieldOf(text, index);
    if (!failing.has(field)) failing.set(field, { field, text });
  };

  // ── 1. Every required string is set, in full ──
  // A string can land in one element (the usual case), inside a longer one
  // (a chart note with a prefix), or across consecutive elements (a label the
  // layout splits). Anything else was dropped or cut by the layout.
  // Pieces of a string the layout splits: a marked phrase can read exactly like
  // the headline ("Saying No" / "saying no") without being a second copy of it.
  const pieces = new Set<number>();
  for (const req of spec.requiredText) {
    const r = normalizeText(req);
    if (r && !texts.some((t) => t.norm === r)) findSplitRun(texts, r)?.forEach((t) => pieces.add(t.i));
  }
  const carriersByReq: TextBox[][] = spec.requiredText.map((req, idx) => {
    const r = normalizeText(req);
    if (!r) return [];
    // Exact elements first, so a short chip ("AI") is matched to its own chip
    // and not to the headline that happens to contain the same word.
    const exact = texts.filter((t) => t.norm === r);
    const own = exact.filter((t) => !pieces.has(t.i));
    if (own.length > 0) return own;
    if (exact.length > 0) return exact;
    const whole = texts.filter((t) => containsPhrase(t.norm, r));
    if (whole.length > 0) return whole;
    const run = findSplitRun(texts, r);
    if (run) return run;

    const cut = texts.find((t) => t.norm.length >= 3 && r.startsWith(t.norm) && t.norm.length < r.length);
    flag(req, idx, cut ? `"${req}" was cut to "${cut.raw.trim()}"` : `"${req}" is missing from the image`);
    return [];
  });

  // The checks below apply to the elements that carry required text. Decorative
  // type (step numbers at 45% alpha, the 17px step tag, the quote glyph) is
  // deliberately faint or small and is not part of the contract.
  const carrierOwner = new Map<number, number>();
  carriersByReq.forEach((list, idx) => list.forEach((t) => carrierOwner.has(t.i) || carrierOwner.set(t.i, idx)));
  const carriers = texts.filter((t) => carrierOwner.has(t.i));
  const reqFor = (t: TextBox) => carrierOwner.get(t.i)!;

  for (const t of carriers) {
    const idx = reqFor(t);
    const req = spec.requiredText[idx];

    // ── 2. Drawn whole, where the renderer can tell (browser only) ──
    if (t.problems.length > 0) {
      flag(req, idx, `"${req}" ${t.problems.join(" and ")}`);
      continue;
    }

    // ── 3. Inside the frame ──
    if (
      t.left < -FRAME_TOLERANCE_PX ||
      t.top < -FRAME_TOLERANCE_PX ||
      t.left + t.width > frame.width + FRAME_TOLERANCE_PX ||
      t.top + t.height > frame.height + FRAME_TOLERANCE_PX
    ) {
      flag(req, idx, `"${req}" runs outside the frame`);
      continue;
    }

    // ── 4. Readable size, and not squeezed below one line ──
    const fontSize = t.fontSize();
    if (fontSize !== null) {
      if (fontSize < MIN_FONT_PX) flag(req, idx, `"${req}" is set at ${Math.round(fontSize)}px (min ${MIN_FONT_PX}px)`);
      // A flex child shrunk below a single line paints its text over whatever
      // follows - the boxes do not overlap, the glyphs do.
      if (t.height > 0 && t.height < fontSize * 0.9) {
        flag(req, idx, `"${req}" is squeezed (${Math.round(t.height)}px box for ${Math.round(fontSize)}px type)`);
      }
    }

    // ── 5. Contrast against what is actually behind it ──
    const ratio = t.contrast();
    if (ratio !== null && ratio < MIN_CONTRAST) {
      flag(req, idx, `"${req}" has low contrast (${ratio.toFixed(2)}:1, min ${MIN_CONTRAST}:1)`);
    }
  }

  // ── 6. No two required-text boxes collide ──
  // Only matters where layouts position absolutely (mind map, banner); flex
  // siblings cannot overlap, so this is cheap in practice.
  for (let a = 0; a < carriers.length; a++) {
    for (let b = a + 1; b < carriers.length; b++) {
      const A = carriers[a];
      const B = carriers[b];
      const w = Math.min(A.left + A.width, B.left + B.width) - Math.max(A.left, B.left);
      const h = Math.min(A.top + A.height, B.top + B.height) - Math.max(A.top, B.top);
      if (w > OVERLAP_MIN_PX && h > OVERLAP_MIN_PX) {
        const ia = reqFor(carriers[a]);
        const ib = reqFor(carriers[b]);
        // The same string split across two touching elements is not a collision.
        if (ia === ib) continue;
        const ra = spec.requiredText[ia];
        const rb = spec.requiredText[ib];
        flag(ra, ia, `"${ra}" overlaps "${rb}"`);
        flag(rb, ib, `"${rb}" overlaps "${ra}"`);
      }
    }
  }

  return { status: issues.length === 0 ? "pass" : "fail", issues: dedupeIssues(issues), failing: Array.from(failing.values()) };
}

/**
 * A run of consecutive text elements whose joined text equals `r`. Spaces are
 * ignored: a coloured line of code is one element per token, and where the
 * tokens touch ("db.query(") there is no space to join them with.
 */
function findSplitRun(texts: TextBox[], r: string): TextBox[] | null {
  const want = r.replace(/ /g, "");
  for (let s = 0; s < texts.length; s++) {
    let joined = texts[s].norm.replace(/ /g, "");
    if (!want.startsWith(joined)) continue;
    for (let e = s + 1; e < texts.length && joined.length < want.length; e++) {
      joined += texts[e].norm.replace(/ /g, "");
      if (joined === want) return texts.slice(s, e + 1);
      if (!want.startsWith(joined)) break;
    }
  }
  return null;
}

/**
 * Parent index per node, from pre-order emission + box containment. A child
 * that overflows its parent attaches to the nearest ancestor that does contain
 * it - inherited styles then come from one level up, which for these layouts
 * (every text element sets its own colour and size) changes nothing.
 */
function buildParents(nodes: RenderedNode[]): number[] {
  const parent = new Array<number>(nodes.length).fill(-1);
  const stack: number[] = [];
  for (let i = 0; i < nodes.length; i++) {
    while (stack.length > 0 && !contains(nodes[stack[stack.length - 1]], nodes[i])) stack.pop();
    parent[i] = stack.length > 0 ? stack[stack.length - 1] : -1;
    stack.push(i);
  }
  return parent;
}

function contains(outer: RenderedNode, inner: RenderedNode): boolean {
  const tol = 1;
  return (
    inner.left >= outer.left - tol &&
    inner.top >= outer.top - tol &&
    inner.left + inner.width <= outer.left + outer.width + tol &&
    inner.top + inner.height <= outer.top + outer.height + tol
  );
}

function styleOf(n: RenderedNode): Record<string, unknown> {
  const s = n.props?.style;
  return s && typeof s === "object" ? (s as Record<string, unknown>) : {};
}

function inheritedNumber(nodes: RenderedNode[], parent: number[], i: number, key: string): number | null {
  for (let k = i; k >= 0; k = parent[k]) {
    const v = styleOf(nodes[k])[key];
    if (typeof v === "number" && Number.isFinite(v)) return v;
    if (typeof v === "string" && /^\d+(\.\d+)?(px)?$/.test(v.trim())) return parseFloat(v);
  }
  return null;
}

/**
 * Contrast ratio of a text element against the colour actually painted behind
 * it: its own or the nearest ancestor's background, alpha-blended down to the
 * page (theme.bg, which the root paints). Null when it cannot be known - a
 * gradient or picture behind the text, or a colour format we do not parse - so
 * an unknown is never reported as a failure.
 */
function contrastAt(nodes: RenderedNode[], parent: number[], i: number, theme: ImageTheme): number | null {
  let fgRaw: unknown;
  for (let k = i; k >= 0 && fgRaw === undefined; k = parent[k]) fgRaw = styleOf(nodes[k]).color;
  const fg = parseColor(typeof fgRaw === "string" ? fgRaw : theme.text);
  if (!fg) return null;

  // Collect background layers from the element outwards until one is opaque.
  const layers: Rgba[] = [];
  for (let k = i; k >= 0; k = parent[k]) {
    const st = styleOf(nodes[k]);
    if (typeof st.backgroundImage === "string" && st.backgroundImage !== "none") return null;
    const bgRaw = st.backgroundColor;
    if (typeof bgRaw !== "string") continue;
    const c = parseColor(bgRaw);
    if (!c) return null;
    if (c.a <= 0) continue;
    layers.push(c);
    if (c.a >= 1) break;
  }
  let bg = parseColor(theme.bg) ?? { r: 255, g: 255, b: 255, a: 1 };
  for (let l = layers.length - 1; l >= 0; l--) bg = blend(layers[l], bg);

  return contrastRatio(blend(fg, bg), bg);
}

function blend(top: Rgba, under: Rgba): Rgba {
  const a = Math.max(0, Math.min(1, top.a));
  return {
    r: top.r * a + under.r * (1 - a),
    g: top.g * a + under.g * (1 - a),
    b: top.b * a + under.b * (1 - a),
    a: 1,
  };
}

/** #rgb, #rgba, #rrggbb, #rrggbbaa, rgb(), rgba(), transparent/white/black. */
function parseColor(raw: string): Rgba | null {
  const s = raw.trim().toLowerCase();
  if (s === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
  if (s === "white") return { r: 255, g: 255, b: 255, a: 1 };
  if (s === "black") return { r: 0, g: 0, b: 0, a: 1 };
  if (s.startsWith("#")) {
    let h = s.slice(1);
    if (h.length === 3 || h.length === 4) h = h.split("").map((c) => c + c).join("");
    if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/.test(h)) return null;
    return {
      r: parseInt(h.slice(0, 2), 16),
      g: parseInt(h.slice(2, 4), 16),
      b: parseInt(h.slice(4, 6), 16),
      a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1,
    };
  }
  const m = s.match(/^rgba?\(([^)]+)\)$/);
  if (m) {
    const p = m[1].split(/[\s,/]+/).filter(Boolean);
    if (p.length < 3) return null;
    const ch = (v: string) => (v.endsWith("%") ? (parseFloat(v) * 255) / 100 : parseFloat(v));
    const alpha = p[3] === undefined ? 1 : p[3].endsWith("%") ? parseFloat(p[3]) / 100 : parseFloat(p[3]);
    const c = { r: ch(p[0]), g: ch(p[1]), b: ch(p[2]), a: alpha };
    return [c.r, c.g, c.b, c.a].every(Number.isFinite) ? c : null;
  }
  return null;
}

/** WCAG 2.x relative luminance contrast. */
function contrastRatio(a: Rgba, b: Rgba): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function luminance(c: Rgba): number {
  const lin = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
}

function dedupeIssues(list: string[]): string[] {
  return Array.from(new Set(list));
}

// ─── Model route ─────────────────────────────────────────────────────────────

/**
 * Verify a model-drawn image: shape, not blank, then OCR recall of the
 * required words. "skipped" only when OCR could not run - the sharp checks
 * always run, and a failure there is a real failure.
 */
export async function verifyModelImage(
  buffer: Buffer,
  spec: ImageSpec,
  opts: { timeoutMs?: number; labelCheckMs?: number } = {}
): Promise<ModelVerifyResult> {
  const issues: string[] = [];

  // ── 1. Shape and content: cheap, and catches the outright broken outputs ──
  let width = 0;
  let height = 0;
  try {
    const img = sharp(buffer);
    const meta = await img.metadata();
    width = meta.width ?? 0;
    height = meta.height ?? 0;
    const stats = await img.stats();
    // Colour channels only: an alpha channel is often flat by design.
    const colour = stats.channels.slice(0, Math.min(3, stats.channels.length));
    const spread = Math.max(...colour.map((c) => c.stdev));
    if (spread < BLANK_STDEV) issues.push(`image is blank (pixel spread ${spread.toFixed(1)})`);
  } catch {
    return { status: "fail", issues: ["image could not be decoded"] };
  }
  if (width === 0 || height === 0) issues.push("image has no size");
  else {
    if (Math.abs(width - height) / Math.max(width, height) > SQUARE_TOLERANCE) {
      issues.push(`image is ${width}x${height}, not square`);
    }
    if (Math.min(width, height) < MIN_MODEL_IMAGE_PX) {
      issues.push(`image is ${width}x${height}, below ${MIN_MODEL_IMAGE_PX}px`);
    }
  }
  if (issues.length > 0) return { status: "fail", issues };

  // ── 2. The words. Only Latin-script strings are OCR'd (eng traineddata); a
  // Devanagari or emoji-only string cannot be read back, so it is skipped
  // rather than failed - its length was already capped by the spec clamps. ──
  const required = spec.requiredText.filter((s) => s.trim());
  const checkable = required.filter((s) => isLatinCheckable(s));
  if (checkable.length === 0) return { status: "pass", issues: [] };

  // Scene labels are lettered ON objects in the artwork - tilted, hand-drawn,
  // on a sticky note - and Tesseract reads none of them in a sketch that is
  // visibly correct, at any size. Unread therefore says nothing about a label,
  // so it is not held against the image. Repeats are still caught below.
  const labelKeys = new Set((spec.labels ?? []).map(normalizeText));
  const headlineKey = normalizeText(spec.headline);
  const mustRead = checkable.filter((s) => {
    const key = normalizeText(s);
    return key === headlineKey || !labelKeys.has(key);
  });

  const deadline = Date.now() + (opts.timeoutMs ?? OCR_TIMEOUT_MS);
  const first = await recognizeText(buffer, {
    maxSide: OCR_FIRST_MAX_SIDE,
    timeoutMs: deadline - Date.now(),
  });
  if (first === null) return { status: "skipped", issues: ["text check skipped: OCR unavailable or timed out"] };

  // ── 3. Nothing EXTRA. The spec is the whole text of the image, so recall
  // alone is not enough: a model that prints a line twice ("UI automation" /
  // "UI automation often leads...") or invents its own caption passes recall
  // and still breaks the contract. Only confident, word-shaped reads count -
  // tiny screen/notebook texture OCRs as low-confidence fragments. Judged on
  // the first pass only, so a word read in two passes is not counted twice, and
  // before the further reads: they cannot rescue an image that fails here. ──
  // All of `required`, not just the checkable strings: a Hindi headline can name
  // a brand in Latin letters, and that reading is not a second logo.
  const extraIssues = extraTextIssues(required, first.words, spec.brands ?? []);
  for (const line of [spec.headline, spec.subheadline]) {
    if (line && isLatinCheckable(line) && lineDrawnAgain(line, [...required, ...(spec.brands ?? [])], first.words)) {
      extraIssues.push(`the line "${line}" is drawn more than once - letter it once, in one place`);
    }
  }
  if (extraIssues.length > 0) return { status: "fail", issues: extraIssues };

  // ── 4. Nothing MISSING, judged on the union of every pass. ──
  let read = tokenize(first.text);
  let missing = missingWords(mustRead, headlineKey, read);
  for (const pass of OCR_RETRY_PASSES) {
    if (missing.length === 0) break;
    const left = deadline - Date.now();
    const more = left > OCR_MIN_PASS_MS ? await recognizeText(buffer, { ...pass, timeoutMs: left }) : null;
    if (more === null) {
      // The read that could have found these words never ran. Same rule as no
      // OCR at all: a slow checker must not cost a paid redraw.
      return { status: "skipped", issues: [`text check ran out of time: ${missing.join("; ")}`] };
    }
    read = read.concat(tokenize(more.text));
    missing = missingWords(mustRead, headlineKey, read);
  }
  if (missing.length > 0) return { status: "fail", issues: missing };

  // ── 5. Labels and pills written more than once. Tesseract reads none of the
  // hand-lettering inside a sketch, so "Three bets" in three boxes passed
  // everything above (live image, 22 Dec 2026). ──
  const repeats = await repeatedSceneText(buffer, spec, opts.labelCheckMs ?? LABEL_CHECK_MS);
  return repeats.length > 0 ? { status: "fail", issues: repeats } : { status: "pass", issues: [] };
}

/**
 * Labels and chips the image carries in more places than once, read by the
 * text model (readImageTexts). Only an exact repeat of a string the spec asked
 * for fails: the reading is not used to judge spelling or extra words, which
 * stay with OCR. No reading (off, no time, API error) is no finding - this
 * check never blocks an image on its own failure.
 * IMAGE_LABEL_CHECK=off|0|false turns it off.
 */
async function repeatedSceneText(buffer: Buffer, spec: ImageSpec, budgetMs: number): Promise<string[]> {
  const flag = (process.env.IMAGE_LABEL_CHECK ?? "").trim().toLowerCase();
  if (flag === "off" || flag === "0" || flag === "false") return [];
  const targets = Array.from(new Set([...(spec.labels ?? []), ...(spec.chips ?? [])].map((s) => s.trim()).filter(Boolean)));
  if (targets.length === 0 || budgetMs < LABEL_CHECK_MIN_MS) return [];
  const started = Date.now();
  try {
    const jpeg = await sharp(buffer).resize(LABEL_CHECK_MAX_SIDE, LABEL_CHECK_MAX_SIDE, { fit: "inside" }).jpeg({ quality: 85 }).toBuffer();
    const readings = await readImageTexts(jpeg, { timeoutMs: Math.min(LABEL_CHECK_MS, budgetMs) });
    const seen = new Map<string, number>();
    for (const r of readings) {
      const key = normalizeText(r.text);
      seen.set(key, (seen.get(key) ?? 0) + r.count);
    }
    // A named brand is drawn once as its mark and may be the label too, the
    // same allowance extraTextIssues() gives it.
    const brandKeys = new Set((spec.brands ?? []).map(normalizeText));
    const allowed = (t: string) => (brandKeys.has(normalizeText(t)) ? 2 : 1);
    const issues = targets
      .filter((t) => (seen.get(normalizeText(t)) ?? 0) > allowed(t))
      // No count in the note: the reading is sure of "more than once", not of how many.
      .map((t) => `"${t}" is written more than once - it names ONE element: draw that element once and letter it once`);
    console.log(`[ImageVerify] label read: ${Date.now() - started}ms, ${readings.length} strings, ${issues.length} repeated`);
    // The reading that cost a redraw, so a wrong count can be audited.
    if (issues.length > 0) console.warn(`[ImageVerify] label read saw: ${readings.map((r) => `${r.text} x${r.count}`).join(" | ").slice(0, 600)}`);
    return issues;
  } catch (err) {
    console.warn(`[ImageVerify] label read skipped after ${Date.now() - started}ms: ${(err as Error).message}`);
    return [];
  }
}

/**
 * The problems with the words read so far, or [] when enough of them read.
 *
 * The headline must read on its own. Secondary strings fail as a group, not one
 * by one: small lettering on art OCRs unevenly, and one unread chip should not
 * cost a regeneration. Counted in misses rather than as a share: with two or
 * three strings a 70% share allowed NO miss at all (2/3 = 67%), so one unread
 * chip still paid for a redraw. With two or more, at least one may be missed; a
 * lone secondary string is the only one there is and must be read.
 */
function missingWords(strings: string[], headlineKey: string, read: string[]): string[] {
  const headline: string[] = [];
  const others: string[] = [];
  let othersTotal = 0;
  for (const s of strings) {
    const recall = tokenRecall(tokenize(s), read);
    if (recall === null) continue; // nothing tokenisable (punctuation only)
    const pct = `${Math.round(recall * 100)}% of words read`;
    if (normalizeText(s) === headlineKey) {
      if (recall < HEADLINE_RECALL) headline.push(`headline "${s}" is misspelled or missing (${pct})`);
      continue;
    }
    othersTotal++;
    if (recall < OTHER_RECALL) others.push(`"${s}" is misspelled or missing (${pct})`);
  }
  const allowed = othersTotal <= 1 ? 0 : Math.max(1, Math.floor(othersTotal * (1 - OTHER_PRESENT_SHARE)));
  if (headline.length === 0 && others.length <= allowed) return [];
  return [...headline, ...others];
}

/** A read word only counts as lettering when Tesseract is this sure of it. */
const EXTRA_MIN_CONFIDENCE = 85;
/** Short tokens ("ui", "of", "a") are too ambiguous to call duplicates or extras. */
const EXTRA_MIN_LEN = 4;
/** Confident words outside the spec tolerated before failing (logos, a stray read). */
const EXTRA_WORD_ALLOWANCE = 3;

/**
 * Duplicated or invented lettering. A required word read more often than the
 * spec uses it is a duplicate; a confident word the spec never uses is extra.
 *
 * Brand wordmarks are neither. The spec asks for real products as genuine
 * logos (spec.brands), and a logo usually IS its name in letters - read once
 * as extra text, or, when the headline names the same product, as a repeat.
 * So each brand gets ONE reading beyond what the required text holds. More
 * than that is the same logo drawn twice, which the image prompt forbids.
 */
function extraTextIssues(required: string[], words: OcrWord[], brands: string[]): string[] {
  const expected = new Map<string, number>();
  // Each token back to the word the spec wrote: these issues become the
  // retry's fix notes, and a folded token ("goai" for "goal") handed to the
  // image model is itself a new word for it to letter.
  const original = new Map<string, string>();
  for (const s of required) {
    for (const tok of tokenize(s)) expected.set(tok, (expected.get(tok) ?? 0) + 1);
    for (const w of s.split(/\s+/)) for (const tok of tokenize(w)) if (!original.has(tok)) original.set(tok, w.replace(/^[^A-Za-z0-9\u00C0-\u024F\u0900-\u097F]+|[^A-Za-z0-9\u00C0-\u024F\u0900-\u097F]+$/g, ""));
  }
  // Token -> how many of the brands carry it ("Google Ads", "Google Analytics").
  const brandKeys = new Map<string, number>();
  for (const b of brands) {
    for (const tok of Array.from(new Set(tokenize(b)))) brandKeys.set(tok, (brandKeys.get(tok) ?? 0) + 1);
  }
  const brandSeen = new Map<string, number>();

  const seen = new Map<string, number>();
  const extras: string[] = [];
  for (const w of words) {
    if (w.confidence < EXTRA_MIN_CONFIDENCE) continue;
    for (const tok of tokenize(w.text)) {
      if (tok.length < EXTRA_MIN_LEN || !ALL_LETTERS.test(tok)) continue;
      if (brandKeys.has(tok)) {
        brandSeen.set(tok, (brandSeen.get(tok) ?? 0) + 1);
        continue;
      }
      // Near-misses are let through but never counted: "Code" is one letter
      // from "Node", and counting it failed a good image as a repeated logo.
      if (fuzzyKey(tok, brandKeys)) continue;
      const match = expected.has(tok) ? tok : fuzzyKey(tok, expected);
      if (match) seen.set(match, (seen.get(match) ?? 0) + 1);
      else extras.push(tok);
    }
  }

  const issues: string[] = [];
  const logoDupes = Array.from(brandSeen.entries())
    .filter(([tok, n]) => n > (expected.get(tok) ?? 0) + (brandKeys.get(tok) ?? 1))
    .map(([tok]) => brands.find((b) => tokenize(b).includes(tok)) ?? tok);
  if (logoDupes.length > 0) {
    issues.push(`the ${Array.from(new Set(logoDupes)).join(", ")} logo or name is drawn more than once - show it once`);
  }
  const dupes = Array.from(seen.entries())
    .filter(([tok, n]) => n > (expected.get(tok) ?? 0))
    .map(([tok]) => tok);
  if (dupes.length > 0) {
    const shown = dupes.slice(0, 4).map((tok) => original.get(tok) || tok);
    issues.push(`text is repeated: "${shown.join('", "')}" appears more often than the spec says - letter each listed string once`);
  }
  if (extras.length > EXTRA_WORD_ALLOWANCE) {
    // The words themselves are logged, never sent back: they are OCR reads of
    // invented text (often of prompt wording), and quoting them in the retry
    // prompt put them in front of the model again (live run, 22 Dec 2026).
    console.warn(`[ImageVerify] ${extras.length} word(s) not in the spec were read: ${extras.slice(0, 12).join(" ")}`);
    issues.push(
      `${extras.length} words that are not in the list were lettered onto the image - letter ONLY the quoted strings; any other sign, screen, board or paper in the scene carries no wording at all`
    );
  }
  return issues;
}

/** Letters a line needs before a rough second copy of it can be told from chance. */
const REPEAT_LINE_MIN_LETTERS = 14;
/** Share of a line's letters that must match, in order, to call a run of words a copy of it. */
const REPEAT_LINE_SIMILARITY = 0.75;

/**
 * Whether a whole line appears more often than the spec asks, judged on rough
 * reads as well as sure ones.
 *
 * The word count above trusts only confident words, and a second headline set
 * across a busy photo is read as "iMicro- frontnds ail: Yshared state leaks" -
 * so an image with its headline printed twice passed. No single word there is
 * evidence, but the run as a whole is 85% of the headline's letters in order,
 * which texture never is. Uses the words already read: no extra OCR.
 */
function lineDrawnAgain(line: string, allowed: string[], words: OcrWord[]): boolean {
  const lineTokens = tokenize(line);
  const target = lineTokens.join("");
  if (target.length < REPEAT_LINE_MIN_LETTERS) return false;

  // Chips, labels and logos often restate the headline ("Plan Once, Build
  // Twice" above "Plan once" and "Build twice"), and are read in any order. So
  // first: are the line's own words there more often than the whole spec,
  // logos included, uses them? Only a real second copy does that.
  const read = words.flatMap((w) => tokenize(w.text));
  const asked = allowed.flatMap((s) => tokenize(s));
  const uses = (tokens: string[], word: string) => {
    const maxEdits = word.length <= 7 ? 1 : 2;
    return tokens.filter((t) => Math.abs(t.length - word.length) <= maxEdits && editDistance(t, word, maxEdits) <= maxEdits).length;
  };
  const keys = Array.from(new Set(lineTokens)).filter((t) => t.length >= EXTRA_MIN_LEN);
  const extra = keys.filter((t) => uses(read, t) > uses(asked, t)).length;
  if (extra === 0 || extra < keys.length / 2) return false;

  return countCopies(target, read) > 1;
}

/** Non-overlapping runs of `tokens` that spell roughly `target`. */
function countCopies(target: string, tokens: string[]): number {
  const maxEdits = Math.floor(target.length * (1 - REPEAT_LINE_SIMILARITY));
  const letters = new Map<string, number>();
  for (const c of Array.from(target)) letters.set(c, (letters.get(c) ?? 0) + 1);
  let copies = 0;
  for (let i = 0; i < tokens.length; i++) {
    let run = "";
    let best = maxEdits + 1;
    let end = i;
    const left = new Map(letters);
    let shared = 0;
    for (let j = i; j < tokens.length && run.length <= target.length + maxEdits; j++) {
      run += tokens[j];
      for (const c of Array.from(tokens[j])) {
        const n = left.get(c) ?? 0;
        if (n > 0) {
          shared++;
          left.set(c, n - 1);
        }
      }
      // Too few letters in common to be a copy in ANY order: skip the costly
      // comparison, which is what a busy photo's noise would otherwise pay for.
      if (Math.max(run.length, target.length) - shared > maxEdits) continue;
      const edits = editDistance(run, target, maxEdits);
      if (edits < best) {
        best = edits;
        end = j;
      }
    }
    if (best <= maxEdits) {
      copies++;
      i = end;
    }
  }
  return copies;
}

/** The spec token an OCR token is a near-miss of (same edit budget as recall). */
function fuzzyKey(tok: string, expected: Map<string, number>): string | null {
  const maxEdits = tok.length <= 7 ? 1 : 2;
  for (const key of Array.from(expected.keys())) {
    if (key.length > 3 && Math.abs(key.length - tok.length) <= maxEdits && editDistance(key, tok, maxEdits) <= maxEdits) return key;
  }
  return null;
}

/** Mostly Latin letters/digits - the only script the bundled OCR model reads. */
function isLatinCheckable(s: string): boolean {
  const letters = Array.from(s).filter((c) => WORD_CHAR.test(c));
  if (letters.length === 0) return false;
  const latin = letters.filter((c) => LATIN_CHAR.test(c)).length;
  return latin / letters.length >= 0.8;
}

/** Lower-case word tokens, accents folded, punctuation dropped. */
function tokenize(s: string): string[] {
  return (
    normalizeText(s)
      .normalize("NFKD")
      .replace(COMBINING_MARKS, "")
      // Tesseract's classic confusions, folded on BOTH sides so they cancel:
      // it reads "UI" as "Ul" (measured live), and short tokens get no fuzzy
      // allowance, so one swapped glyph would fail a correctly drawn chip.
      .replace(/[l1|]/g, "i")
      .replace(/0/g, "o")
      .split(TOKEN_SPLIT)
      .filter(Boolean)
  );
}

/**
 * Share of a string's tokens found in the OCR output, allowing OCR-sized
 * errors: exact for tokens of 3 chars or fewer (a 1-edit "fuzzy" match there is
 * a different word), 1 edit up to 7 chars, 2 beyond. Null when there is
 * nothing to check.
 */
function tokenRecall(want: string[], read: string[]): number | null {
  if (want.length === 0) return null;
  const readSet = new Set(read);
  let hit = 0;
  for (const w of want) {
    if (readSet.has(w)) {
      hit++;
      continue;
    }
    const maxEdits = w.length <= 3 ? 0 : w.length <= 7 ? 1 : 2;
    if (maxEdits > 0 && read.some((r) => Math.abs(r.length - w.length) <= maxEdits && editDistance(r, w, maxEdits) <= maxEdits)) {
      hit++;
    }
  }
  return hit / want.length;
}

/** Levenshtein with an early exit once every cell in a row exceeds `cap`. */
function editDistance(a: string, b: string, cap: number): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      cur.push(v);
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > cap) return cap + 1;
    prev = cur;
  }
  return prev[b.length];
}
