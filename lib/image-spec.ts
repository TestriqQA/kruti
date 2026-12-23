import { generateStructuredJson, BRIEF_MODEL } from "@/lib/gemini";
import {
  buildImageSpecPrompt,
  buildCarouselSpecPrompt,
  type ImageSpecFieldSet,
  type UserVisualProfile,
} from "@/lib/prompts";
import {
  routeFor,
  codeFallbackFor,
  satoriStandInFor,
  getImageCategory,
  type ImageCategory,
} from "@/lib/image-categories";
import { layoutVariantFor, themeMenuFrom, type ImageTheme } from "@/lib/image-themes";
import { resolveVisualStyle, resolvePageLayout, PAGE_LAYOUT_IDS, pageLayoutMenuBlock } from "@/lib/image-styles";
import { iconForLabel, iconMenuBlock } from "@/lib/image-icons";
import {
  clampHeadline,
  fitHeadline,
  clampSentence,
  clampSubhead,
  clampBodyText,
  clampLabels,
  clampNodeSet,
  clampSideLabels,
  clampChart,
  headlineFromTitle,
} from "@/lib/image-brief";
import type { ChartSpec, DesignBrief } from "@/lib/render-card";

/**
 * ImageSpec - the ONE JSON contract behind every image (server-only).
 *
 * Flash-Lite in JSON-schema mode writes it once per image; then BOTH renderers
 * read it (the Gemini image model on the "model" route, satori on the "code"
 * route) and the verifier checks the result against the SAME spec. That is the
 * point of a single contract: the words the verifier looks for are, by
 * construction, the words the renderer was told to set - not a second guess.
 *
 * Everything the model returns is clamped here after parse with the existing
 * lib/image-brief.ts helpers. Schema length hints are not enforced by the API,
 * and a label one character over its cap is exactly the "Optimize Core Web Vita"
 * bug those helpers already fixed once.
 *
 * Server-only: pulls in the Gemini SDK through lib/gemini.ts.
 */

export type SpecRenderer = "model" | "code";

/** One chat line (chat-mockup). "me" is the author. */
export interface ChatMessage {
  from: "them" | "me";
  text: string;
}

/** The code on a code-snippet image. */
export interface CodeSnippet {
  /** Tab title: a file name or "Terminal". "" when there is none. */
  file: string;
  /** Every line as written, indentation kept. */
  lines: string[];
  /** Index of the one line to highlight, -1 for none. */
  focus: number;
}
/** annotated-page: one sentence of the page, the phrase marked in it and the note beside it. */
export interface PassageLine {
  text: string;
  /** Words of `text` as they stand there, or "". */
  mark: string;
  note: string;
}

export type AccentTarget = "headline" | "nodes" | "cards" | "chart" | "none";

export interface ColorUsage {
  /** The one element that carries the accent colour. */
  accentOn: AccentTarget;
  /** Which of the palette's two fields the page sits on. */
  background: "bg" | "bgAlt";
}

/**
 * Version of the ImageSpec shape. Bump it when a field changes meaning or a
 * required field is added, so a spec written by older code can be recognised
 * (logs, fixtures, anything that ever stores one) instead of misread.
 */
export const IMAGE_SPEC_SCHEMA_VERSION = 1;

/**
 * A superset of render-card's DesignBrief (so the code renderer accepts it as
 * is) and imagen's ArtBriefInput (so the model prompt builder does too).
 */
export interface ImageSpec extends DesignBrief {
  /** IMAGE_SPEC_SCHEMA_VERSION at the time the spec was built. Set by code. */
  schemaVersion: number;
  /** Who draws it. Set by code (routeFor), never by the model. */
  renderer: SpecRenderer;
  /**
   * The category the spec was written for. Differs from the requested one
   * when the AI route is off and a model style was moved onto its code style,
   * so callers render with getImageCategory(spec.categoryId).
   */
  categoryId: string;
  /** Always one of the menu ids (menu[0] when the model went off-menu). */
  themeId: string;
  colorUsage: ColorUsage;
  alignment: "left" | "center";
  /** PAGE_LAYOUTS id. Model route only. */
  layout?: string;

  headline: string;
  subheadline: string;
  bodyText: string;
  nodes: string[];
  icons: string[];
  notes: string[];
  cards: string[];
  heroIcon: string;
  chart?: ChartSpec;
  sideLabels?: [string, string];
  /** chat-mockup: who the author is talking to, as a role ("Recruiter"). */
  chatWith?: string;
  /** chat-mockup: the exchange, in order. */
  messages?: ChatMessage[];
  /** Which of the style's layouts to draw, 0-based. Set by code (layoutVariantFor), never by the model. */
  variant?: number;
  /** A short value per node, parallel to `nodes`, all or none: when each one happened (timeline-road), what each one costs (receipt-mockup). */
  markers?: string[];
  /** iceberg: what everyone sees above the water. `nodes` are the hidden part. */
  tip?: string[];
  /** code-snippet: the code. */
  code?: CodeSnippet;
  /** The word or short phrase to stress: of the headline (typography-poster), of the spoken line in bodyText (audiogram). */
  emphasis?: string;
  /** The one line a layout sets apart: a Venn's overlap or the name of a 2x2's key quadrant (venn-matrix), the highlighted takeaway (notes-page), the total (receipt-mockup), the masthead (editorial-cover). */
  core?: string;
  /** venn-matrix: what grows to the right and what grows upwards. Set only for a 2x2, whose four `nodes` run top left, top right, bottom left, bottom right. */
  axes?: [string, string];
  /** `bodyText` is a quote of the author: tightening may drop it, never cut it. Set by code (toSatoriSpec). */
  verbatim?: boolean;
  /** annotated-page: the page's sentences, in order. */
  passage?: PassageLine[];
  /**
   * Carousel slides only: what the slide does in the deck (lib/render/templates/deck.ts).
   * Set by code. Lets an infographic slide keep an explanation (bodyText) and
   * the author's name (core).
   */
  slideRole?: SlideRole;

  // ── Model route: art direction ──
  /** 45-80 word composition for the image model. */
  scene?: string;
  /** The single focal object or character. */
  subject?: string;
  /** The one big figure, when the post turns on a number. */
  statLine?: string;
  /** Mirror of `subheadline` under the name imagen's ArtBriefInput reads. */
  subhead?: string;
  /** Short benefit pills. */
  chips?: string[];
  /** Short words lettered on elements in the scene, already capped to the style's text load. */
  labels?: string[];
  /** Real products the post names, drawn as genuine logos (not required text). */
  brands?: string[];

  /**
   * Every string that MUST appear on the finished image, computed by code from
   * what the renderer will actually set. The verifier's checklist. Compare
   * case-insensitively after collapsing whitespace: the comparison layout
   * upper-cases its side labels, for example.
   */
  requiredText: string[];
  /** True when the model was unavailable and this spec knows only the title. */
  degraded?: boolean;
}

/**
 * Why a spec came back degraded. "time": the call never started, or the
 * deadline (not the model) cut it short - the run was simply too late, and a
 * retry would most likely work. "unavailable": the model itself failed or
 * answered with nothing usable. Callers word the two differently: telling a
 * user "AI is unavailable" when their run only ran out of time sends them
 * away instead of pressing retry.
 */
export type SpecDegradedReason = "time" | "unavailable";

export interface ImageSpecResult {
  spec: ImageSpec;
  theme: ImageTheme;
  degraded: boolean;
  /** Set only when degraded. */
  degradedReason?: SpecDegradedReason;
}

export type SlideRole = "cover" | "point" | "recap" | "close";

export interface CarouselSpecResult {
  slides: ImageSpec[];
  theme: ImageTheme;
  degraded: boolean;
  /** Set only when degraded: the planner ran out of time, or was unavailable. */
  degradedReason?: SpecDegradedReason;
}

export interface SpecCallOptions {
  /** Stable palette seed: the post id, or a shared seed for a bulk run. */
  seed: string;
  /** Palette step: regenerate = 1 + imageHistory.length, bulk = index, carousel = 0. */
  themeOffset: number;
  /**
   * Epoch ms by which the spec must be in hand. The caller reserves its own
   * render/verify time BEFORE passing this - the spec call does not guess it.
   */
  deadline?: number;
  /** The pipeline's cancel signal (user cancelled / route aborted). */
  signal?: AbortSignal;
}

// ─── Timing ──────────────────────────────────────────────────────────────────

/** Measured 7-21s; a second attempt only starts when this much time is left. */
const SPEC_EXPECTED_MS = 20_000;
/** Hard cap per attempt, so one stuck call cannot eat a whole 60s route. */
const SPEC_ATTEMPT_CAP_MS = 35_000;
/** Below this there is no point starting even the first call. */
const SPEC_MIN_START_MS = 4_000;
const SPEC_MAX_ATTEMPTS = 2;
/** JSON-schema mode keeps shape; a little heat keeps two similar posts apart. */
const SPEC_TEMPERATURE = 1.0;
const PALETTE_MENU_SIZE = 3;

// ─── Palette menu ────────────────────────────────────────────────────────────

/**
 * The three palettes this image may choose from. A window onto the category's
 * own family pool, placed by seed and strided by offset (see themeMenuFrom):
 * consecutive offsets - a regenerate, the next post in a bulk run - get
 * disjoint windows, so a "generate again" cannot be handed the palette it just
 * used. menu[0] is the fallback for an off-menu answer or a degraded spec.
 */
export function themeMenuFor(category: ImageCategory, seed: string, offset: number): ImageTheme[] {
  return themeMenuFrom(category.paletteFamilies, seed, offset, PALETTE_MENU_SIZE);
}

function paletteMenuBlock(menu: ImageTheme[]): string {
  return menu.map((t) => `- "${t.id}" (${t.name}, ${t.mode}): ${t.when}`).join("\n");
}

function pickTheme(menu: ImageTheme[], raw: unknown): ImageTheme {
  const id = String(raw ?? "").trim().toLowerCase();
  return menu.find((t) => t.id === id) ?? menu[0];
}

// ─── Per-category fields ─────────────────────────────────────────────────────

/**
 * The text fields each code layout actually draws (lib/render-card.tsx
 * Layout()). Only these go in the schema and the prompt: a field the layout
 * throws away costs thinking and output tokens and, worse, would put a string
 * on the verifier's checklist that can never appear.
 */
export function specFieldsFor(category: ImageCategory): ImageSpecFieldSet {
  const none: ImageSpecFieldSet = {
    nodes: false,
    notes: false,
    cards: false,
    bodyText: false,
    chart: false,
    sideLabels: false,
    messages: false,
    markers: false,
    tip: false,
    code: false,
    emphasis: false,
    core: false,
    axes: false,
    passage: false,
  };
  switch (category.id) {
    case "infographic":
    case "flowchart-framework":
      return { ...none, nodes: true, notes: true, cards: true };
    case "mind-map":
    case "playbook-cover":
    case "event-banner":
      return { ...none, nodes: true, cards: true };
    case "before-after":
      return { ...none, nodes: true, notes: true, cards: true, bodyText: true, sideLabels: true };
    case "data-chart":
      // No chart -> StatHero, which is built on bodyText and shows chips.
      return { ...none, chart: true, bodyText: true, cards: true };
    case "quote-card":
      return { ...none, bodyText: true, emphasis: true };
    case "social-screenshot":
      return { ...none, bodyText: true };
    case "chat-mockup":
      return { ...none, messages: true };
    case "photo-frame":
      // The facts the post gives about the photo: when, where, what.
      return { ...none, nodes: true };
    case "sticky-notes":
    case "red-flags":
    case "notification-mockup":
      return { ...none, nodes: true, notes: true };
    case "starter-pack":
      return { ...none, nodes: true };
    case "notes-page":
      return { ...none, nodes: true, notes: true, core: true };
    case "venn-matrix":
      return { ...none, nodes: true, notes: true, core: true, axes: true };
    case "timeline-road":
      return { ...none, nodes: true, notes: true, markers: true };
    case "iceberg":
      return { ...none, nodes: true, tip: true, sideLabels: true };
    case "receipt-mockup":
      return { ...none, nodes: true, markers: true, core: true };
    case "editorial-cover":
      return { ...none, nodes: true, core: true };
    case "audiogram":
      return { ...none, bodyText: true, emphasis: true };
    case "annotated-page":
      return { ...none, passage: true };
    case "code-snippet":
      return { ...none, code: true };
    case "typography-poster":
      return { ...none, emphasis: true };
    default:
      // A future code style without an entry here still gets the common
      // shape every node layout handles.
      return { ...none, nodes: true, cards: true };
  }
}

const ACCENT_TARGETS: AccentTarget[] = ["headline", "nodes", "cards", "chart", "none"];

// ─── JSON schemas ────────────────────────────────────────────────────────────
//
// Plain JSON Schema for `responseJsonSchema`. Only structural keywords the API
// honours (type, enum, items, min/maxItems, required) - lengths live in the
// prompt and in the clamps, because the API does not enforce them anyway.

const STR = { type: "string" } as const;
const STR_LIST = (maxItems: number) => ({ type: "array", items: STR, maxItems });

/**
 * The palette (both routes) and - model route only - colour usage and
 * alignment. The image model is told both in its prompt (buildModelImagePrompt);
 * the satori layouts fix accent placement and alignment themselves and read
 * neither, so the code route does not ask for them (normalizeSpecForLayout resets them).
 */
function commonProperties(menuIds: string[], route: SpecRenderer) {
  const themeId = { type: "string", enum: menuIds };
  if (route === "code") return { themeId };
  return {
    themeId,
    colorUsage: {
      type: "object",
      properties: {
        accentOn: { type: "string", enum: ACCENT_TARGETS },
        background: { type: "string", enum: ["bg", "bgAlt"] },
      },
      required: ["accentOn", "background"],
    },
    alignment: { type: "string", enum: ["left", "center"] },
  };
}

/**
 * The response schema for one image spec: only the fields this category's
 * route and layout use. Property order is the order the model writes in, so
 * the words come first and the palette is chosen after the model has read and
 * summarised the post.
 */
export function imageSpecSchema(category: ImageCategory, route: SpecRenderer, menuIds: string[]): object {
  if (route === "model") {
    const properties = {
      layout: { type: "string", enum: PAGE_LAYOUT_IDS },
      scene: STR,
      subject: STR,
      statLine: STR,
      headline: STR,
      subhead: STR,
      chips: STR_LIST(3),
      labels: STR_LIST(4),
      brands: STR_LIST(4),
      ...commonProperties(menuIds, "model"),
    };
    return { type: "object", properties, required: Object.keys(properties) };
  }

  const f = specFieldsFor(category);
  const properties: Record<string, unknown> = { headline: STR, subheadline: STR };
  if (f.emphasis && !f.bodyText) properties.emphasis = STR;
  if (f.code) {
    properties.code = {
      type: "object",
      properties: { file: STR, lines: STR_LIST(MAX_CODE_LINES), focus: { type: "integer" } },
      required: ["file", "lines", "focus"],
    };
  }
  if (f.bodyText) properties.bodyText = STR;
  // After the line it is picked from.
  if (f.bodyText && f.emphasis) properties.emphasis = STR;
  if (f.passage) {
    properties.passage = {
      type: "array",
      minItems: 2,
      maxItems: MAX_PASSAGE_LINES,
      items: { type: "object", properties: { text: STR, mark: STR, note: STR }, required: ["text", "mark", "note"] },
    };
  }
  if (f.tip) properties.tip = STR_LIST(3);
  if (f.nodes) {
    properties.nodes = STR_LIST(5);
    properties.icons = STR_LIST(5);
  }
  if (f.markers) properties.markers = STR_LIST(5);
  if (f.notes) properties.notes = STR_LIST(5);
  if (f.core) properties.core = STR;
  if (f.axes) properties.axes = STR_LIST(2);
  if (f.chart) {
    properties.chart = {
      type: "object",
      properties: {
        kind: { type: "string", enum: ["bar", "line", "donut"] },
        points: {
          type: "array",
          maxItems: 6,
          items: {
            type: "object",
            properties: { label: STR, value: { type: "number" }, display: STR },
            required: ["label", "value", "display"],
          },
        },
        note: STR,
      },
      required: ["kind", "points"],
    };
  }
  if (f.sideLabels) properties.sideLabels = { type: "array", items: STR, minItems: 2, maxItems: 2 };
  if (f.messages) {
    properties.chatWith = STR;
    properties.messages = {
      type: "array",
      minItems: 2,
      maxItems: MAX_CHAT_MESSAGES,
      items: {
        type: "object",
        properties: { from: { type: "string", enum: ["them", "me"] }, text: STR },
        required: ["from", "text"],
      },
    };
  }
  if (f.cards) properties.cards = STR_LIST(4);
  properties.heroIcon = STR;
  Object.assign(properties, commonProperties(menuIds, "code"));
  return { type: "object", properties, required: Object.keys(properties) };
}

function carouselSpecSchema(menuIds: string[]): object {
  const obj = (properties: Record<string, object>) => ({ type: "object", properties, required: Object.keys(properties) });
  return obj({
    themeId: { type: "string", enum: menuIds },
    cover: obj({ headline: STR, subheadline: STR, heroIcon: STR }),
    countWord: STR,
    points: {
      type: "array",
      minItems: CAROUSEL_MIN_POINTS,
      maxItems: CAROUSEL_MAX_POINTS,
      items: obj({ headline: STR, bodyText: STR, nodes: STR_LIST(3), icons: STR_LIST(3), heroIcon: STR }),
    },
    recapTitle: STR,
    close: obj({ headline: STR, question: STR, cta: STR, heroIcon: STR }),
  });
}

// ─── Layout normalisation + required text ────────────────────────────────────

/** The colorUsage every code spec carries - see normalizeSpecForLayout. */
const CODE_COLOR_USAGE: ColorUsage = { accentOn: "headline", background: "bg" };

const NODE_LAYOUTS = new Set(["infographic", "flowchart-framework", "mind-map", "playbook-cover", "before-after", "event-banner", "sticky-notes", "timeline-road", "iceberg", "venn-matrix", "red-flags", "starter-pack", "notes-page", "notification-mockup", "receipt-mockup", "editorial-cover"]);

/**
 * Make a CODE spec say exactly what its layout will draw, then list the words
 * the verifier must find.
 *
 * Several layouts quietly drop fields (render-card.tsx): a node layout with no
 * nodes falls back to a Statement that shows no chips; the comparison hides
 * its chips when it carries a body line; a chart replaces the hero figure; the
 * banner uses only its first card, as the call to action. Clearing those here
 * keeps requiredText honest - a string the layout never sets would fail
 * verification on every attempt. Pure and cheap; also the entry point for a
 * tightened retry, so requiredText is always recomputed from the final spec.
 */
export function normalizeSpecForLayout(spec: ImageSpec, category: ImageCategory): ImageSpec {
  const f = specFieldsFor(category);
  const s: ImageSpec = {
    ...spec,
    renderer: "code",
    categoryId: category.id,
    // Presentation fields are a model-route contract. Every code spec - parsed,
    // tightened, carousel slide or the fallback for a model spec - carries the
    // same defaults, so a value copied over from a model spec cannot pose as a
    // choice the satori layouts honour (they read neither).
    colorUsage: { ...CODE_COLOR_USAGE },
    alignment: defaultAlignment(category),
    bodyText: f.bodyText || spec.slideRole === "point" || spec.slideRole === "close" ? spec.bodyText : "",
    nodes: f.nodes ? spec.nodes : [],
    icons: f.nodes ? spec.icons : [],
    notes: f.notes ? spec.notes : [],
    cards: f.cards ? spec.cards : [],
    chart: f.chart ? spec.chart : undefined,
    sideLabels: f.sideLabels ? spec.sideLabels : undefined,
    chatWith: f.messages ? spec.chatWith : undefined,
    messages: f.messages ? spec.messages : undefined,
    markers: f.markers ? spec.markers : undefined,
    tip: f.tip ? spec.tip : undefined,
    code: f.code ? spec.code : undefined,
    // Tightening may have shortened the line past the stressed words.
    emphasis: f.emphasis ? wordsWithin(f.bodyText ? spec.bodyText : spec.headline, spec.emphasis) : undefined,
    core: f.core || spec.slideRole === "cover" || spec.slideRole === "close" ? spec.core : undefined,
    axes: f.axes ? spec.axes : undefined,
    passage: f.passage ? spec.passage : undefined,
  };

  if (NODE_LAYOUTS.has(category.id) && s.nodes.length === 0) {
    // The banner still sets its call to action.
    // So does a carousel slide: its count or its call to action.
    if (category.id !== "event-banner" && !s.slideRole) s.cards = [];
    s.notes = [];
    s.icons = [];
  }
  if (s.notes.length !== s.nodes.length || !s.notes.some(Boolean)) s.notes = [];
  // All or none: dates on three milestones out of five read as two mistakes.
  if (s.markers && (s.markers.length !== s.nodes.length || !s.markers.every(Boolean))) s.markers = [];
  if (category.id === "venn-matrix") {
    // One diagram or the other. In a matrix the key line only names one of the quadrants.
    if (isMatrix(s)) s.core = s.nodes.find((x) => x.toLowerCase() === (s.core ?? "").toLowerCase());
    else {
      s.axes = undefined;
      // Three circles leave no room for an explanation in each.
      if (s.nodes.length > 2) s.notes = [];
    }
  }
  if (category.id === "before-after" && s.bodyText) s.cards = [];
  if (category.id === "event-banner") {
    s.cards = s.cards.slice(0, 1);
    // The call to action is a button; repeated among the details it would be set twice.
    const cta = s.cards[0]?.toLowerCase();
    const keep = s.nodes.map((x) => x.toLowerCase() !== cta);
    s.nodes = s.nodes.filter((_, i) => keep[i]);
    s.icons = s.icons.filter((_, i) => keep[i]);
  }
  if (category.id === "photo-frame") {
    // A caption and at most three facts: no layout draws a second line, so a
    // subheadline would only fail the check and cost a retry.
    s.subheadline = "";
    s.nodes = s.nodes.slice(0, 3);
    s.icons = s.icons.slice(0, 3);
  }
  if (category.id === "data-chart" && s.chart && s.chart.points.length > 0) {
    s.cards = [];
    s.bodyText = "";
  }

  s.requiredText = codeRequiredText(s, category);
  return s;
}

/** venn-matrix: whether the spec describes a 2x2 (four items on two axes) rather than a Venn. */
export function isMatrix(spec: Pick<ImageSpec, "nodes" | "axes">): boolean {
  return !!spec.axes && spec.nodes.length === 4;
}

function codeRequiredText(s: ImageSpec, category: ImageCategory): string[] {
  const out: string[] = [];
  // The social card prints bodyText INSTEAD of the headline when it has one.
  const headlineHidden = category.id === "social-screenshot" && !!s.bodyText;
  if (s.headline && !headlineHidden) out.push(s.headline);
  if (s.subheadline) out.push(s.subheadline);
  if (s.bodyText) out.push(s.bodyText);
  out.push(...s.nodes);
  out.push(...s.notes.filter(Boolean));
  out.push(...s.cards);
  if (s.sideLabels) out.push(...s.sideLabels);
  if (s.markers) out.push(...s.markers);
  if (s.tip) out.push(...s.tip);
  if (s.core) out.push(s.core);
  if (s.axes) out.push(...s.axes);
  for (const p of s.passage ?? []) out.push(p.text, p.note);
  if (s.code) out.push(s.code.file, ...s.code.lines);
  if (s.chatWith) out.push(s.chatWith);
  for (const m of s.messages ?? []) out.push(m.text);
  if (s.chart) {
    for (const p of s.chart.points) out.push(p.label, p.display);
    if (s.chart.note) out.push(s.chart.note);
  }
  return dedupe(out);
}

function modelRequiredText(s: ImageSpec): string[] {
  // Brands are drawn as logos, not lettered, so they are never required text.
  return dedupe([s.statLine ?? "", s.headline, s.subheadline, ...(s.chips ?? []), ...(s.labels ?? [])]);
}

function dedupe(list: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of list) {
    const v = (raw ?? "").trim();
    const key = v.toLowerCase();
    if (v && !seen.has(key)) {
      seen.add(key);
      out.push(v);
    }
  }
  return out;
}

/** How many scene labels the pinned visual style can carry (imagen's labelsFor, applied up front). */
function labelCapFor(textLoad: "low" | "medium" | "high"): number {
  return textLoad === "low" ? 0 : textLoad === "medium" ? 3 : 4;
}

/** Collapse whitespace and cap at ~90 words - the brief asks for 45 to 80. */
function clampScene(raw: unknown): string {
  const words = String(raw ?? "").replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  return words.slice(0, 90).join(" ");
}

function clampColorUsage(raw: unknown, fallback: AccentTarget): ColorUsage {
  const r = (raw && typeof raw === "object" ? raw : {}) as { accentOn?: unknown; background?: unknown };
  const accentOn = ACCENT_TARGETS.includes(r.accentOn as AccentTarget) ? (r.accentOn as AccentTarget) : fallback;
  return { accentOn, background: r.background === "bgAlt" ? "bgAlt" : "bg" };
}

function clampAlignment(raw: unknown, fallback: "left" | "center"): "left" | "center" {
  return raw === "left" || raw === "center" ? raw : fallback;
}

/** Defaults when the model omits a presentation choice: lists read left, statements centre. */
function defaultAlignment(category: ImageCategory): "left" | "center" {
  return category.genApproach === "banner" || category.id === "quote-card" || category.id === "data-chart"
    ? "center"
    : "left";
}

// ─── Parse + clamp ───────────────────────────────────────────────────────────

function emptySpec(category: ImageCategory, renderer: SpecRenderer, themeId: string): ImageSpec {
  return {
    schemaVersion: IMAGE_SPEC_SCHEMA_VERSION,
    renderer,
    categoryId: category.id,
    themeId,
    colorUsage: { accentOn: "headline", background: "bg" },
    alignment: defaultAlignment(category),
    headline: "",
    subheadline: "",
    bodyText: "",
    nodes: [],
    icons: [],
    notes: [],
    cards: [],
    heroIcon: "",
    requiredText: [],
  };
}

/** A code spec from the model's raw JSON, or null when it has no headline. */
function clampCodeSpec(raw: Record<string, unknown>, category: ImageCategory, theme: ImageTheme): ImageSpec | null {
  const headline = fitHeadline(String(raw.headline ?? ""));
  // As in the design brief: a headline is the only hard requirement - every
  // layout degrades gracefully when the rest is missing.
  if (!headline) return null;
  const pings = category.id === "notification-mockup";
  // A red flag is a phrase people say: cut at 28 it loses its last word ("New decision maker every").
  const labelLen = category.id === "red-flags" || category.id === "editorial-cover" ? 38 : 28;
  const { nodes, icons, notes, kept } = clampNodeSet(raw.nodes, raw.icons, raw.notes, pings || category.id === "editorial-cover" ? 4 : 5, labelLen, 72, pings);
  // The browser designs set these lines large: a lower-case start looks like a mistake.
  const opened = category.strategy === "browser" ? sentenceStart : (x: string) => x;
  const markers = Array.isArray(raw.markers) ? raw.markers : [];
  const spec: ImageSpec = {
    // colorUsage / alignment stay at emptySpec's defaults: the code schema no
    // longer asks for them (the layouts decide both), and a stray value in the
    // raw JSON must not look like a choice anything honoured.
    ...emptySpec(category, "code", theme.id),
    headline,
    subheadline: opened(clampSubhead(raw.subheadline)),
    // A spoken line is a quote: whole sentences, never cut mid-way like other body text.
    bodyText: category.id === "audiogram" ? sentenceStart(clampSentence(plainLine(raw.bodyText), 200)) : category.id === "quote-card" ? sentenceStart(clampBodyText(raw.bodyText)) : clampBodyText(raw.bodyText),
    nodes: nodes.map(opened),
    icons,
    notes: notes.map(opened),
    cards: clampLabels(raw.cards, 4, 22),
    heroIcon: clampHeadline(String(raw.heroIcon ?? ""), 24),
    chart: clampChart(raw.chart),
    sideLabels: clampSideLabels(raw.sideLabels),
    chatWith: clampHeadline(String(raw.chatWith ?? ""), 24),
    messages: clampMessages(raw.messages),
    // Too long is dropped, not cut: "2019 to present" cut short says "2019".
    markers: kept.map((i) => {
      const when = clampHeadline(String(markers[i] ?? ""), 60);
      return when.length <= 14 ? when : "";
    }),
    tip: clampLabels(raw.tip, 3, 24),
    code: clampCode(raw.code),
    emphasis: String(raw.emphasis ?? ""),
    core: clampSentence(String(raw.core ?? ""), CORE_LEN[category.id] ?? 90),
    axes: clampAxes(raw.axes),
    passage: clampPassage(raw.passage),
  };
  return normalizeSpecForLayout(spec, category);
}

/** How long `core` may be; 90 where it is a sentence. */
const CORE_LEN: Record<string, number> = { "venn-matrix": 28, "receipt-mockup": 16, "editorial-cover": 24 };

const MAX_PASSAGE_LINES = 4;

/** One line of the author's own words: quotation marks go only when they wrap the whole of it. */
function plainLine(raw: unknown): string {
  const s = String(raw ?? "").replace(/\s+/g, " ").trim();
  const wrapped = /^["“]([^"“”]*)["”]$/.exec(s);
  return wrapped ? wrapped[1].trim() : s;
}

/**
 * The marked-up page: 2 to 4 sentences, whole or not at all - these are the
 * author's own words, and a sentence cut short can say the opposite. A note
 * that is too long is dropped, and so is a mark that is not in its sentence.
 */
export function clampPassage(raw: unknown): PassageLine[] {
  if (!Array.isArray(raw)) return [];
  const out: PassageLine[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (out.length === MAX_PASSAGE_LINES) break;
    const r = (item && typeof item === "object" ? item : {}) as { text?: unknown; mark?: unknown; note?: unknown };
    const text = plainLine(r.text);
    const key = text.toLowerCase();
    if (!text || text.length > 150 || seen.has(key)) continue;
    seen.add(key);
    const mark = wordsWithin(text, String(r.mark ?? ""));
    // Without its mark a note points at nothing.
    out.push({ text, mark, note: mark ? sentenceStart(clampSentence(String(r.note ?? ""), 48)) : "" });
  }
  return out;
}

const SCALES: [RegExp, number][] = [
  [/^(?:k|thousand|हज़ार|हजार)\b/, 1e3],
  [/^(?:lakhs?|lacs?|लाख)(?=\s|$)/, 1e5],
  [/^(?:millions?|mn|m)\b/, 1e6],
  [/^(?:crores?|cr|करोड़)(?=\s|$)/, 1e7],
  [/^(?:billions?|bn|b)\b/, 1e9],
];

/** One amount of a bill. `rounding` is how far a scaled figure ("₹1.5 lakh") may sit from the exact one. */
interface Amount {
  value: number;
  /** "" when the amount is a bare number. */
  unit: string;
  rounding: number;
}

/** "$1,200", "₹1.5 lakh", "2 hours", "($200)" as a number and its unit; null when it is not one plain amount. */
function amountOf(raw: string): Amount | null {
  let text = raw
    .toLowerCase()
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x966))
    .replace(/[−–]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
  const bracketed = /^\((.*)\)$/.exec(text);
  if (bracketed) text = bracketed[1].trim();
  text = text.replace(/^[~≈]\s*/, "").replace(/\s*\/-$/, "");

  const clock = /^(\d+) ?(?:h|hrs?|hours?) ?(\d+) ?(?:m|mins?|minutes?)$/.exec(text);
  if (clock) return { value: Number(clock[1]) * 60 + Number(clock[2]), unit: "minute", rounding: 0 };

  const m = /^([-+]?) ?((?:rs\.?)|[^\d\s.,+-]*) ?([-+]?) ?(\d[\d,]*(?:\.\d+)?) ?([^\d]*)$/.exec(text);
  if (!m) return null;
  const currency = m[2].replace(/^(?:rs\.?|inr|रु)$/, "₹").replace(/^usd?\$?$/, "$");
  let unit = m[5].trim();
  let scale = 1;
  for (const [re, by] of SCALES) {
    // "30m" is minutes or metres unless it is money.
    if (re.test(unit) && (currency || !/^[mb]\b/.test(unit))) {
      scale = by;
      unit = unit.replace(re, "").trim();
      break;
    }
  }
  const digits = m[4].replace(/,/g, "");
  let value = Number(digits) * scale * (bracketed || m[1] === "-" || m[3] === "-" ? -1 : 1);
  if (/^(?:rupees?|रुपये|रुपए)$/.test(unit)) unit = "₹";
  else if (/^(?:dollars?|usd)$/.test(unit)) unit = "$";
  else if (/^(?:h|hrs?|hours?)$/.test(unit)) {
    value *= 60;
    unit = "minute";
  } else if (/^(?:m|mins?|minutes?)$/.test(unit)) unit = "minute";
  else if (unit === "people" || unit === "persons") unit = "person";
  else unit = unit.replace(/s$/, "");
  return {
    value,
    unit: currency && unit ? `${currency} ${unit}` : currency || unit,
    rounding: scale > 1 ? (scale / 10 ** (digits.split(".")[1]?.length ?? 0)) / 2 : 0,
  };
}

/**
 * receipt-mockup: false unless the amounts make the total. A bill that does
 * not add up is the first thing a reader notices, so one that cannot be added
 * (hours and dollars, a total in days) is refused too. Items in words ("Free",
 * "My weekend") count as nothing; a total in words ("Priceless") is a joke,
 * not a sum, and passes.
 */
export function receiptAddsUp(spec: Pick<ImageSpec, "markers" | "core">): boolean {
  const core = spec.core ?? "";
  if (!/\d/.test(core)) return true;
  const total = amountOf(core);
  if (!total) return false;
  let sum = 0;
  let unit = total.unit;
  for (const marker of spec.markers ?? []) {
    if (!/\d/.test(marker)) continue;
    const item = amountOf(marker);
    if (!item || (item.unit && unit && item.unit !== unit)) return false;
    unit = unit || item.unit;
    sum += item.value;
  }
  const size = Math.abs(total.value);
  // A scaled total may be rounded, but not so far that a line item could go missing in it.
  return Math.abs(sum - total.value) <= Math.min(total.rounding, size / 100) + 1e-6 * Math.max(1, size);
}

/** A capital on the first word, unless it carries its own capitals ("iPhone"). */
function sentenceStart(text: string): string {
  return /^[a-z]+(?![A-Za-z0-9._/-])/.test(text) ? text[0].toUpperCase() + text.slice(1) : text;
}

/** Both axis names or none: a chart with one named axis cannot be read. */
function clampAxes(raw: unknown): [string, string] | undefined {
  const [x, y] = clampLabels(raw, 2, 18);
  return x && y ? [x, y] : undefined;
}

const MAX_CODE_LINES = 12;
/** What still fits one row at the smallest code size (lib/render/templates/code.ts). */
const MAX_CODE_LINE_CHARS = 60;

/**
 * The snippet, whole or not at all. Code cut at a length is broken code, so a
 * line or a list that is too long makes the snippet unusable (undefined) and
 * the image is drawn by the style's stand-in instead. Only blank lines at the
 * ends, a shared indent and trailing spaces are removed.
 */
export function clampCode(raw: unknown): CodeSnippet | undefined {
  const r = (raw && typeof raw === "object" ? raw : {}) as { file?: unknown; lines?: unknown; focus?: unknown };
  if (!Array.isArray(r.lines)) return undefined;
  // A model sometimes packs several lines into one string.
  const lines = r.lines.flatMap((l) => String(l ?? "").replace(/\t/g, "  ").split(/\r?\n/)).map((l) => l.replace(/\s+$/, ""));
  let first = 0;
  while (first < lines.length && !lines[first]) first++;
  let last = lines.length;
  while (last > first && !lines[last - 1]) last--;
  const kept = lines.slice(first, last);
  const indent = Math.min(...kept.filter(Boolean).map((l) => l.length - l.trimStart().length));
  const code = kept.map((l) => l.slice(indent));
  if (code.length === 0 || code.length > MAX_CODE_LINES || code.some((l) => l.length > MAX_CODE_LINE_CHARS)) return undefined;
  const focus = Math.round(Number(r.focus)) - 1 - first;
  return {
    file: clampHeadline(String(r.file ?? ""), 28),
    lines: code,
    focus: focus >= 0 && focus < code.length && code[focus] ? focus : -1,
  };
}

/** `phrase` as it stands in `text` (whole words, any case), or "" when it is not there or is all of it. */
function wordsWithin(text: string, phrase: string | undefined): string {
  const bare = (w: string) => w.toLowerCase().replace(/[.,!?;:"'“”‘’()[\]।]+$|^["'“”‘’([]+/g, "");
  const want = (phrase ?? "").split(/\s+/).map(bare).filter(Boolean);
  const words = text.split(/\s+/).filter(Boolean);
  if (want.length === 0 || want.length >= words.length) return "";
  for (let i = 0; i + want.length <= words.length; i++) {
    if (want.every((w, j) => bare(words[i + j]) === w)) return words.slice(i, i + want.length).join(" ");
  }
  return "";
}

const MAX_CHAT_MESSAGES = 5;
const MAX_CHAT_MESSAGE_CHARS = 90;

/**
 * A chat of 2 to 5 lines, each cut to whole words at 90 characters, empty and
 * repeated lines dropped. Fewer than two is not a conversation: [] and the
 * template draws the headline over an empty window - verify still passes on
 * what IS drawn, and the tightening never has to invent a line.
 */
export function clampMessages(raw: unknown): ChatMessage[] {
  if (!Array.isArray(raw)) return [];
  const out: ChatMessage[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (out.length === MAX_CHAT_MESSAGES) break;
    const r = (item && typeof item === "object" ? item : {}) as { from?: unknown; text?: unknown };
    const text = clampHeadline(String(r.text ?? ""), MAX_CHAT_MESSAGE_CHARS);
    const key = text.toLowerCase();
    if (!text || seen.has(key)) continue;
    seen.add(key);
    out.push({ from: r.from === "me" ? "me" : "them", text });
  }
  return out.length >= 2 ? out : [];
}

/** Everything but letters, digits, the "+" / "#" of C++ and C#, and "~" (see nameTokens). Built at runtime: tsconfig's target rejects a /u literal. */
const NOT_NAME_CHAR = new RegExp("[^\\p{L}\\p{N}\\p{M}+#~]+", "gu");

/** JavaScript projects whose bare name is an everyday word: "the next query" is not Next.js. */
const EVERYDAY_JS_NAMES = new Set(["next", "node", "express", "nest", "ember", "backbone", "meteor", "three", "chart", "day", "moment", "solid", "alpine"]);
/** Other products named with an everyday word, told apart from it only by the capital. */
const EVERYDAY_NAMES = new Set(["react", "go", "slack", "meta", "notion", "excel", "teams", "word", "swift", "rust", "linear", "zoom", "monday", "r", "c", "buffer", "stripe", "square", "apple", "ray", "spark", "flask", "spring", "make", "loom", "segment"]);

/** Name words, lower case, with "Next.js" / "Next JS" / "NextJS" all read as "next~js". */
function nameTokens(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/(^|[^a-z0-9])\.net\b/g, "$1 dotnet")
    .replace(/([a-z0-9])[. ]?js\b/g, "$1~js")
    .replace(/\+\+/g, "++ ")
    // A hashtag, or "React+Node": separators here, unlike the tail of C# and C++.
    .replace(/(^|[^a-z])#+|\+(?=[a-z0-9])/g, "$1 ")
    .replace(NOT_NAME_CHAR, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
}

/**
 * Whether the post itself names this brand. The spec prompt also carries the
 * author's profile, and the model listed products from it - a MongoDB post came
 * back with Next.js and Node.js logos - so the rule is checked here instead of
 * trusted. Spacing and the ".js" are free to differ ("VSCode" / "VS Code",
 * "React" / "React.js"); a name that is also an everyday word needs its
 * capital. When unsure it says no: a missing logo costs less than a wrong one.
 */
function postNames(postText: string, brand: string): boolean {
  const wanted = nameTokens(brand).join("");
  const bare = wanted.replace(/~js/g, "");
  if (!bare) return false;
  const everydayJs = EVERYDAY_JS_NAMES.has(bare);
  const tokens = nameTokens(postText);
  if (!everydayJs && !EVERYDAY_NAMES.has(bare)) return hasRun(tokens.map((t) => t.replace(/~js/g, "")), bare);

  if (hasRun(tokens, `${bare}~js`)) return true;
  const name = `${bare[0].toUpperCase()}${bare.slice(1)}`;
  // "Next, add an index" opens a sentence with a capital too, so the JavaScript
  // names must also follow another word.
  const before = everydayJs ? "[^.!?:\\s][ ]+" : "(?:^|[^A-Za-z0-9&])";
  return new RegExp(`${before}${name}(?![A-Za-z0-9&#]|\\+\\+)`, "m").test(postText);
}

/** Whether neighbouring tokens join up to exactly `target` ("vs" + "code"). */
function hasRun(tokens: string[], target: string): boolean {
  for (let i = 0; i < tokens.length; i++) {
    let run = "";
    for (let j = i; j < tokens.length && run.length < target.length; j++) {
      run += tokens[j];
      if (run === target) return true;
    }
  }
  return false;
}

/** A model spec from the raw JSON, or null when the scene is missing. */
function clampModelSpec(
  raw: Record<string, unknown>,
  category: ImageCategory,
  theme: ImageTheme,
  seed: string,
  postText: string
): ImageSpec | null {
  const scene = clampScene(raw.scene);
  // The scene is the one thing the image cannot be built without.
  if (scene.length <= 20) return null;
  const style = resolveVisualStyle(category.visualStyle, seed);
  const headline = fitHeadline(String(raw.headline ?? ""));
  // A COMPLETE sentence or nothing: half a sentence lettered on a finished
  // graphic reads as a bug (see clampSentence).
  const subheadline = clampSentence(String(raw.subhead ?? raw.subheadline ?? ""), 60);
  const labels = clampLabels(raw.labels, 4, 18).slice(0, labelCapFor(style.textLoad));
  const chips = clampLabels(raw.chips, 3, 22);
  const spec: ImageSpec = {
    ...emptySpec(category, "model", theme.id),
    colorUsage: clampColorUsage(raw.colorUsage, "headline"),
    alignment: clampAlignment(raw.alignment, "left"),
    layout: resolvePageLayout(String(raw.layout ?? ""), seed).id,
    headline,
    subheadline,
    subhead: subheadline,
    // `nodes` mirrors the labels: imagen's ArtBriefInput reads scene labels
    // from `nodes`, and the code fallback can still draw them as a list.
    nodes: labels,
    scene,
    subject: clampHeadline(String(raw.subject ?? ""), 40),
    statLine: clampHeadline(String(raw.statLine ?? ""), 10),
    chips,
    labels,
    brands: clampLabels(raw.brands, 4, 30).filter((b) => postNames(postText, b)),
  };
  spec.requiredText = modelRequiredText(spec);
  return spec;
}

/**
 * A complete spec from hand-written fields, for fixed dev fixtures
 * (/render-preview) that exercise the real renderer and verifier without a
 * model call. A code spec is finished as a parsed one is (normalizeSpecForLayout);
 * a model spec only gets its computed requiredText - none of clampModelSpec's
 * clamps run, so keep fixture text within them. Production specs always come
 * from getImageSpec / getCarouselSpecPlan.
 */
export function specFromFields(category: ImageCategory, themeId: string, fields: Partial<ImageSpec>): ImageSpec {
  const route: SpecRenderer = category.renderer;
  const spec: ImageSpec = {
    ...emptySpec(category, route, themeId),
    ...fields,
    schemaVersion: IMAGE_SPEC_SCHEMA_VERSION,
    renderer: route,
    categoryId: category.id,
    themeId,
  };
  if (route === "code") return normalizeSpecForLayout(spec, category);
  spec.requiredText = modelRequiredText(spec);
  return spec;
}

// ─── Degraded fallbacks ──────────────────────────────────────────────────────

/**
 * Title-only spec for when the model is unavailable. Marked degraded: the
 * editor refuses it and bulk skips it, exactly as the old design brief's fallback was - a
 * clear error costs the user a retry, a generic image costs their trust.
 */
function fallbackSpec(
  post: { title: string },
  category: ImageCategory,
  route: SpecRenderer,
  theme: ImageTheme,
  role?: string | null
): ImageSpec {
  const headline = headlineFromTitle(post.title);
  if (route === "model") {
    const spec: ImageSpec = {
      ...emptySpec(category, "model", theme.id),
      degraded: true,
      headline,
      scene: `A clear, concrete scene representing "${post.title}" in the world of a ${
        (role ?? "").trim() || "professional"
      }, with one unmistakable focal subject and real depth.`,
      layout: resolvePageLayout("", post.title).id,
      labels: [],
      chips: [],
    };
    spec.requiredText = modelRequiredText(spec);
    return spec;
  }
  return normalizeSpecForLayout(
    {
      ...emptySpec(category, "code", theme.id),
      degraded: true,
      headline,
      bodyText: category.genApproach === "text-card" ? clampBodyText(post.title) : "",
    },
    category
  );
}

/**
 * The code-rendered stand-in for a model spec, for when the AI image fails
 * verification or runs out of time. Same words, same palette, moved onto the
 * category's mapped code style - no second model call.
 */
export function toCodeFallbackSpec(spec: ImageSpec, category: ImageCategory): { spec: ImageSpec; category: ImageCategory } {
  const codeCategory = codeFallbackFor(category);
  // The post's points, from wherever this spec carried them. `labels ?? nodes`
  // took an EMPTY labels list as the answer, and the chips were never tried,
  // so a handwritten-sketch spec with three chips fell back to a flowchart
  // with no boxes at all (live run, 22 Dec 2026).
  const firstFilled = [spec.labels, spec.nodes, spec.chips].find((l) => (l ?? []).some((x) => x.trim()));
  const set = clampNodeSet(firstFilled ?? [], firstFilled === spec.nodes ? spec.icons : [], undefined, 5, 28);
  const nodes = set.nodes;
  const icons = set.icons.map((icon, i) => icon || iconForLabel(nodes[i]));
  const pointsFromChips = firstFilled === spec.chips;
  const headline = fitHeadline(spec.headline) || fitHeadline(spec.statLine ?? "");
  const codeSpec = normalizeSpecForLayout(
    {
      ...spec,
      renderer: "code",
      categoryId: codeCategory.id,
      layout: undefined,
      headline: headline || "Key insight",
      subheadline: clampSubhead(spec.subheadline),
      // A big figure is the hero of a quote / stat card when the post had one.
      bodyText: spec.statLine && codeCategory.genApproach === "text-card" ? spec.statLine : "",
      nodes,
      icons,
      notes: [],
      // Chips that became the nodes are not drawn a second time as cards.
      cards: pointsFromChips ? [] : clampLabels(spec.chips ?? [], 4, 22),
      chart: undefined,
      sideLabels: undefined,
    },
    codeCategory
  );
  return { spec: codeSpec, category: codeCategory };
}

/**
 * Whether a spec carries the one thing its browser design is built from. A
 * code window with no code or an iceberg with nothing under it is worse than
 * the stand-in, which only needs the headline.
 */
export function hasBrowserContent(spec: ImageSpec, category: ImageCategory): boolean {
  switch (category.id) {
    case "code-snippet":
      return !!spec.code && spec.code.lines.length > 0;
    case "iceberg":
      return spec.nodes.length >= 2 && (spec.tip?.length ?? 0) >= 1;
    case "venn-matrix":
      return isMatrix(spec) || ((spec.nodes.length === 2 || spec.nodes.length === 3) && !!spec.core);
    case "starter-pack":
      return spec.nodes.length >= 3;
    case "receipt-mockup":
      return spec.nodes.length >= 2 && (spec.markers?.length ?? 0) > 0 && !!spec.core && receiptAddsUp(spec);
    case "editorial-cover":
      return spec.nodes.length >= 2 && !!spec.core;
    case "audiogram":
      return !!spec.bodyText;
    case "annotated-page":
      return (spec.passage?.length ?? 0) >= 2 && spec.passage!.some((p) => p.mark);
    case "before-after":
      return spec.nodes.length === 2;
    case "infographic":
    case "flowchart-framework":
    case "mind-map":
    case "playbook-cover":
    case "sticky-notes":
    case "timeline-road":
    case "red-flags":
    case "notes-page":
    case "notification-mockup":
      return spec.nodes.length >= 2;
    default:
      return true;
  }
}

/**
 * The satori version of a browser-drawn spec, for when the browser renderer is
 * off, down, or could not pass verification. A style with its own satori
 * layout keeps its spec; chat-mockup becomes a social card carrying the line
 * that lands the point (the author's last message, else the last one). The
 * other styles share their node list (or their one quoted line) with the
 * stand-in; a milestone's date or an item's cost moves into its explanation, and a line set apart (or a 2x2's axes) becomes the supporting line.
 */
export function toSatoriSpec(spec: ImageSpec, category: ImageCategory): { spec: ImageSpec; category: ImageCategory } {
  const target = satoriStandInFor(category);
  if (target.id === category.id) {
    // The satori comparison names each side and nothing more.
    const notes = category.id === "before-after" ? [] : spec.notes;
    return { spec: normalizeSpecForLayout({ ...spec, notes, variant: undefined }, category), category };
  }
  const messages = spec.messages ?? [];
  const landing = [...messages].reverse().find((m) => m.from === "me") ?? messages[messages.length - 1];
  const dated = (spec.markers ?? []).map((when, i) => {
    const note = spec.notes[i] ? `${when}: ${spec.notes[i]}` : when;
    return note.length <= 72 ? note : spec.notes[i];
  });
  const passage = spec.passage ?? [];
  const quoted = passage.find((p) => p.mark) ?? passage[0];
  // A masthead names an imaginary magazine, and a total that does not add up is the reason we are here.
  const keyLine =
    category.id === "editorial-cover" ? "" : category.id === "receipt-mockup" ? (spec.core && receiptAddsUp(spec) ? `Total: ${spec.core}` : "") : spec.core;
  const converted = normalizeSpecForLayout(
    {
      ...spec,
      categoryId: target.id,
      // Satori has one layout per style.
      variant: undefined,
      subheadline: spec.axes ? spec.axes.join(" x ") : keyLine || spec.subheadline,
      notes: dated.length > 0 ? dated : spec.notes,
      bodyText: landing ? clampBodyText(landing.text) : quoted?.text ?? spec.bodyText,
      verbatim: !landing && (!!quoted || category.id === "audiogram"),
      chatWith: undefined,
      messages: undefined,
    },
    target
  );
  return { spec: converted, category: target };
}

/** Post.imagePrompt summary - the words actually set, as describeDesignBrief does. */
export function describeImageSpec(spec: ImageSpec): string {
  const category = getImageCategory(spec.categoryId);
  const parts: string[] = [`[${category.label}]`, `(${spec.renderer})`];
  if (spec.statLine) parts.push(spec.statLine);
  parts.push(spec.headline || "(no headline)");
  if (spec.subheadline) parts.push(`- ${spec.subheadline}`);
  if (spec.bodyText) parts.push(`| hero: ${spec.bodyText}`);
  if (spec.renderer === "code" && spec.nodes.length > 0) parts.push(`| labels: ${spec.nodes.join(" / ")}`);
  if (spec.labels?.length) parts.push(`| labels: ${spec.labels.join(" / ")}`);
  const chips = spec.renderer === "model" ? spec.chips ?? [] : spec.cards;
  if (chips.length > 0) parts.push(`| chips: ${chips.join(", ")}`);
  if (spec.sideLabels) parts.push(`| sides: ${spec.sideLabels.join(" vs ")}`);
  if (spec.messages?.length) parts.push(`| chat with ${spec.chatWith || "someone"}: ${spec.messages.map((m) => `${m.from}: ${m.text}`).join(" / ")}`);
  if (spec.markers?.length) parts.push(`| ${spec.categoryId === "receipt-mockup" ? "amounts" : "dates"}: ${spec.markers.join(" / ")}`);
  if (spec.passage?.length) parts.push(`| page: ${spec.passage.map((p) => p.text + (p.note ? ` [${p.note}]` : "")).join(" / ")}`);
  if (spec.tip?.length) parts.push(`| visible: ${spec.tip.join(" / ")}`);
  if (spec.core) parts.push(`| key line: ${spec.core}`);
  if (spec.axes) parts.push(`| axes: ${spec.axes.join(" x ")}`);
  if (spec.code) parts.push(`| code: ${spec.code.file || "snippet"}, ${spec.code.lines.length} lines`);
  if (category.variants > 1 && spec.variant !== undefined) parts.push(`| layout: ${spec.variant + 1}/${category.variants}`);
  if (spec.chart) parts.push(`| ${spec.chart.kind} chart: ${spec.chart.points.map((p) => `${p.label} ${p.display}`).join(", ")}`);
  if (spec.layout) parts.push(`| layout: ${spec.layout}`);
  parts.push(`| theme: ${spec.themeId}`);
  if (spec.scene) parts.push(`| scene: ${spec.scene}`);
  return parts.join(" ");
}

// ─── Model call ──────────────────────────────────────────────────────────────

type SpecCallOutcome<T> = { value: T } | { value: null; reason: SpecDegradedReason };

/**
 * Up to SPEC_MAX_ATTEMPTS structured calls, each bounded by the deadline.
 * `accept` clamps the raw JSON and returns null for an unusable answer, which
 * counts as a failed attempt. Returns { value: null, reason } when every
 * attempt failed or there was no time - the caller then builds its degraded
 * fallback and passes the reason on.
 *
 * The reason follows the LAST attempt: "time" when no attempt could start, or
 * when the last one was cut off by the deadline-bounded timeout; otherwise
 * "unavailable". A first attempt that failed on its own, followed by no time
 * for a retry, stays "unavailable" - the model did fail.
 */
async function runSpecCall<T>(
  label: string,
  prompt: string,
  schema: object,
  opts: { deadline?: number; signal?: AbortSignal },
  accept: (raw: Record<string, unknown>) => T | null
): Promise<SpecCallOutcome<T>> {
  let reason: SpecDegradedReason = "time";
  for (let attempt = 0; attempt < SPEC_MAX_ATTEMPTS; attempt++) {
    if (opts.signal?.aborted) return { value: null, reason };
    const remaining = opts.deadline ? opts.deadline - Date.now() : Infinity;
    // The first attempt runs if there is any real time at all; a retry only if
    // a typical call still fits, so a retry never pushes the route past its
    // maxDuration.
    if (remaining < (attempt === 0 ? SPEC_MIN_START_MS : SPEC_EXPECTED_MS)) {
      if (attempt > 0) console.warn(`[${label}] no time for attempt ${attempt + 1} (${Math.round(remaining)}ms left)`);
      return { value: null, reason };
    }
    const timeoutMs = Math.min(SPEC_ATTEMPT_CAP_MS, remaining);
    const started = Date.now();
    try {
      const { data, usage } = await generateStructuredJson<Record<string, unknown>>(prompt, schema, {
        model: BRIEF_MODEL,
        temperature: SPEC_TEMPERATURE,
        signal: opts.signal,
        timeoutMs,
      });
      console.log(
        `[${label}] attempt ${attempt + 1}: ${Date.now() - started}ms, tokens in ${usage.input} / think ${usage.thinking} / out ${usage.output}`
      );
      const accepted = accept(data);
      if (accepted) return { value: accepted };
      console.warn(`[${label}] attempt ${attempt + 1} returned an unusable spec`);
      reason = "unavailable";
    } catch (err) {
      const elapsed = Date.now() - started;
      console.error(`[${label}] attempt ${attempt + 1} failed after ${elapsed}ms:`, (err as Error).message);
      // Cut short by OUR deadline (the timeout was the time left, not the
      // per-attempt cap, and it ran out): the run was late, the model was not
      // necessarily down. A slow call that hit the 35s cap is "unavailable".
      const deadlineBound = timeoutMs < SPEC_ATTEMPT_CAP_MS;
      reason = deadlineBound && elapsed >= timeoutMs - 250 ? "time" : "unavailable";
      // A cancelled pipeline must not retry.
      if (opts.signal?.aborted) return { value: null, reason };
    }
  }
  return { value: null, reason };
}

/**
 * Write the ImageSpec for one image.
 *
 * Route comes from the category (routeFor): with the AI route off, a model
 * style is specified for its mapped code style instead, and spec.categoryId
 * says so. Never throws for a model failure - returns a degraded, title-only
 * spec that callers refuse (editor) or skip (bulk).
 */
export async function getImageSpec(
  post: { title: string; body: string; postType: string },
  category: ImageCategory,
  userProfile: UserVisualProfile | undefined,
  opts: SpecCallOptions
): Promise<ImageSpecResult> {
  const route = routeFor(category);
  const effective = route === "code" ? codeFallbackFor(category) : category;
  // The menu follows the REQUESTED style's families, so a kill-switched photo
  // post keeps the colours its own style would have had.
  const menu = themeMenuFor(category, opts.seed, opts.themeOffset);
  const style = resolveVisualStyle(effective.visualStyle, opts.seed);
  // Set for the model route too: its code fallback draws one of these layouts.
  const variant = layoutVariantFor(opts.seed, opts.themeOffset, codeFallbackFor(category).variants);

  const prompt = buildImageSpecPrompt({
    title: post.title,
    body: post.body,
    postType: post.postType,
    category: effective,
    route,
    fields: specFieldsFor(effective),
    paletteMenu: paletteMenuBlock(menu),
    iconMenu: route === "code" ? iconMenuBlock() : undefined,
    layoutMenu: route === "model" ? pageLayoutMenuBlock() : undefined,
    visualStyle: route === "model" ? { name: style.name, direction: style.direction, textLoad: style.textLoad } : undefined,
    userProfile,
  });
  const schema = imageSpecSchema(effective, route, menu.map((t) => t.id));

  const result = await runSpecCall(`ImageSpec:${effective.id}`, prompt, schema, opts, (raw) => {
    const theme = pickTheme(menu, raw.themeId);
    const spec =
      route === "model" ? clampModelSpec(raw, effective, theme, opts.seed, `${post.title}\n${post.body}`) : clampCodeSpec(raw, effective, theme);
    return spec ? { spec: { ...spec, variant }, theme } : null;
  });

  if (result.value) return { spec: result.value.spec, theme: result.value.theme, degraded: false };
  const theme = menu[0];
  return {
    spec: { ...fallbackSpec(post, effective, route, theme, userProfile?.headline), variant },
    theme,
    degraded: true,
    degradedReason: result.reason,
  };
}

/** Points a carousel makes: never padded to reach a number. */
export const CAROUSEL_MIN_POINTS = 2;
export const CAROUSEL_MAX_POINTS = 5;
/** Cover, the points, the recap and the close. */
export const CAROUSEL_MAX_SLIDES = CAROUSEL_MAX_POINTS + 3;
/** The recap only earns its slide when there is something to sum up. */
const RECAP_MIN_POINTS = 3;

/**
 * Plan a carousel as specs: one palette for the deck (offset 0 - the single
 * image path starts at 1, so the two never open on the same palette), then a
 * cover, one slide per point the post makes, a recap of those points and a
 * close, each a code spec in the infographic slide layout with its slideRole.
 * Never throws; a failed plan degrades to a thin hook / points / takeaway
 * deck, marked degraded.
 */
export async function getCarouselSpecPlan(
  post: { title: string; body: string; postType: string },
  category: ImageCategory,
  userProfile: UserVisualProfile | undefined,
  opts: Omit<SpecCallOptions, "themeOffset">
): Promise<CarouselSpecResult> {
  const menu = themeMenuFor(category, opts.seed, 0);
  // Every slide renders in the infographic layout whatever the post's style
  // (lib/generation/carousel.ts), so the required text follows that layout.
  const slideCategory = getImageCategory("infographic");

  const prompt = buildCarouselSpecPrompt({
    title: post.title,
    body: post.body,
    postType: post.postType,
    minPoints: CAROUSEL_MIN_POINTS,
    maxPoints: CAROUSEL_MAX_POINTS,
    category,
    paletteMenu: paletteMenuBlock(menu),
    iconMenu: iconMenuBlock(),
    userProfile,
  });
  const schema = carouselSpecSchema(menu.map((t) => t.id));
  // The author's name, as their profile gives it, on the cover and the close.
  const author = clampHeadline(String(userProfile?.name ?? ""), 32);

  const toSlide = (s: Partial<ImageSpec> & { headline: string }, themeId: string): ImageSpec =>
    normalizeSpecForLayout(
      {
        ...emptySpec(slideCategory, "code", themeId),
        ...s,
        renderer: "code",
        categoryId: slideCategory.id,
        themeId,
        notes: [],
        cards: s.cards ?? [],
      } as ImageSpec,
      slideCategory
    );

  const result = await runSpecCall(`CarouselSpec:${category.id}`, prompt, schema, opts, (raw) => {
    const theme = pickTheme(menu, raw.themeId);
    const part = (v: unknown) => (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
    const cover = part(raw.cover);
    const close = part(raw.close);
    const seen = new Set<string>();
    const points = (Array.isArray(raw.points) ? raw.points : [])
      .map((r: unknown) => {
        const p = part(r);
        const { nodes, icons } = clampNodeSet(p.nodes, p.icons, undefined, 3, 28);
        return {
          headline: fitHeadline(String(p.headline ?? "")),
          bodyText: clampSentence(String(p.bodyText ?? ""), 180),
          nodes,
          icons,
          heroIcon: clampHeadline(String(p.heroIcon ?? ""), 24),
        };
      })
      // A point said twice is padding.
      .filter((p: { headline: string }) => !!p.headline && !seen.has(p.headline.toLowerCase()) && !!seen.add(p.headline.toLowerCase()))
      .slice(0, CAROUSEL_MAX_POINTS);
    const coverHeadline = fitHeadline(String(cover.headline ?? ""));
    if (points.length < CAROUSEL_MIN_POINTS || !coverHeadline) return null;

    // "4 lessons" written whole would come out "4 4 lessons".
    const countWord = clampHeadline(String(raw.countWord ?? "").replace(/^\s*\d+\s*/, ""), 16);
    const recapTitle = clampHeadline(String(raw.recapTitle ?? ""), 34);
    const cta = clampHeadline(String(close.cta ?? ""), 40);
    const slides: ImageSpec[] = [
      toSlide(
        {
          slideRole: "cover",
          headline: coverHeadline,
          subheadline: clampSubhead(cover.subheadline),
          heroIcon: clampHeadline(String(cover.heroIcon ?? ""), 24),
          // The number is counted here, never written by the model.
          cards: countWord ? [`${points.length} ${countWord}`] : [],
          core: author || undefined,
        },
        theme.id
      ),
      ...points.map((p: Partial<ImageSpec> & { headline: string }) => toSlide({ ...p, slideRole: "point" }, theme.id)),
    ];
    if (points.length >= RECAP_MIN_POINTS && recapTitle) {
      slides.push(
        toSlide(
          {
            slideRole: "recap",
            headline: recapTitle,
            heroIcon: "checklist",
            nodes: points.map((p: { headline: string }) => p.headline),
            icons: points.map((p: { heroIcon: string }) => p.heroIcon),
          },
          theme.id
        )
      );
    }
    const takeaway = fitHeadline(String(close.headline ?? ""));
    if (takeaway) {
      slides.push(
        toSlide(
          {
            slideRole: "close",
            headline: takeaway,
            bodyText: clampSentence(String(close.question ?? ""), 100),
            heroIcon: clampHeadline(String(close.heroIcon ?? ""), 24),
            cards: cta ? [cta] : [],
            core: author || undefined,
          },
          theme.id
        )
      );
    }
    return { theme, slides };
  });

  if (result.value) return { slides: result.value.slides, theme: result.value.theme, degraded: false };

  // Hook from the title, numbered points, a close: thin, but legible and free.
  const theme = menu[0];
  const heads = [headlineFromTitle(post.title), "Point 1", "Point 2", "The Takeaway"];
  const roles: SlideRole[] = ["cover", "point", "point", "close"];
  const slides = heads.map((headline, i) => ({ ...toSlide({ headline, slideRole: roles[i] }, theme.id), degraded: true }));
  return { slides, theme, degraded: true, degradedReason: result.reason };
}

/**
 * Keeps the cover's count and the recap's list true to the point slides that
 * are left, after one is dropped (it could not be built or saved). Returns one
 * entry per slide: the same spec when nothing changed, a new spec to draw
 * again, or null for a recap left with fewer than 2 points to list.
 */
export function syncCarouselSlides(slides: ImageSpec[]): (ImageSpec | null)[] {
  const points = slides.filter((s) => s.slideRole === "point");
  const redo = (s: ImageSpec, fields: Partial<ImageSpec>) => normalizeSpecForLayout({ ...s, ...fields }, getImageCategory(s.categoryId));
  return slides.map((s) => {
    if (s.slideRole === "cover") {
      const m = /^(\d+) (.+)$/.exec(s.cards[0] ?? "");
      return m && Number(m[1]) !== points.length ? redo(s, { cards: [`${points.length} ${m[2]}`] }) : s;
    }
    if (s.slideRole === "recap") {
      if (points.length < 2) return null;
      const nodes = points.map((p) => p.headline);
      return nodes.join("\n") === s.nodes.join("\n") ? s : redo(s, { nodes, icons: points.map((p) => p.heroIcon ?? "") });
    }
    return s;
  });
}

/**
 * A slide for the satori backup, whose slide layout sets a headline, one line
 * and up to four labels: the explanation (or the close's question, or its call
 * to action) becomes the line; the author and the cover's count are left out.
 */
export function toSatoriSlide(spec: ImageSpec): ImageSpec {
  if (!spec.slideRole) return spec;
  const line = spec.slideRole === "close" ? spec.bodyText || spec.cards[0] || "" : spec.bodyText || spec.subheadline;
  return normalizeSpecForLayout(
    { ...spec, slideRole: undefined, subheadline: line, bodyText: "", cards: [], core: undefined },
    getImageCategory(spec.categoryId)
  );
}
