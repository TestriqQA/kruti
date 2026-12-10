import { generateProText, generateTextWithConfig, parseJSON } from "@/lib/gemini";
import {
  buildImageBriefPrompt,
  buildDesignBriefPrompt,
  buildArtBriefPrompt,
  buildCarouselDesignPrompt,
  UserVisualProfile,
} from "@/lib/prompts";
import { usesCodeRender, type ImageCategory } from "@/lib/image-categories";
import { IMAGE_THEME_IDS } from "@/lib/image-themes";
import {
  VISUAL_STYLE_IDS,
  visualStyleMenuBlock,
  visualStyleIdsFor,
  PAGE_LAYOUT_IDS,
  pageLayoutMenuBlock,
} from "@/lib/image-styles";
import { iconMenuBlock } from "@/lib/image-icons";
import type { ChartPoint, ChartSpec } from "@/lib/render-card";

/**
 * Content-aware image briefs.
 *
 * The text model reads a post's real title + body and, acting as a senior marketing
 * designer, returns a brief for ONE rich, designed INFOGRAPHIC-style image that
 * explains the post at a glance: a named information-design STRUCTURE (roadmap,
 * hub-and-spoke, comparison, staircase, dashboard, pipeline, card grid) built from the
 * post, meaningful icons, organized informative labels (nodes + optional feature
 * cards), a prominent headline + subheadline, and a polished, content-matched look.
 */

/**
 * One brief, two very different shapes depending on how the image is produced.
 *
 * CODE-RENDERED formats (the twelve designed ones) only populate the text
 * fields plus `themeId` - they are laid out by lib/render-card.tsx, so there is
 * nothing for a prose art direction to do.
 *
 * PHOTOGRAPHIC formats (meme + realistic scenes) still populate `visual`,
 * `style` and `palette`, because those are what the image model consumes.
 *
 * Hence the optionality: the four art-direction fields used to be required, and
 * were being generated - at real token cost - for designed formats that then
 * threw them away.
 */
export interface ImageBrief {
  headline: string; // prominent bold headline (2-6 words, <=34 chars)
  subheadline: string; // one supporting subheadline line (<=70 chars), "" if none
  nodes: string[]; // short real labels from the post (steps / stages / comparison sides)
  /** Code-rendered only: one icon concept per node, same order and length. */
  icons?: string[];
  /** Code-rendered only: the icon concept representing the post as a whole. */
  heroIcon?: string;
  /** Code-rendered only: one short explanation per node (infographic, flowchart). */
  notes?: string[];
  /** Code-rendered only: the post's own figures, drawn as a chart (data-chart). */
  chart?: ChartSpec;
  /** Code-rendered only: the two side labels of a comparison (before-after). */
  sideLabels?: [string, string];
  /** Hybrid only: art direction for the TEXT-FREE picture behind the graphic. */
  backgroundScene?: string;
  /** Art-directed only: the full composition the model should draw. */
  scene?: string;
  /** Art-directed only: the chosen register from lib/image-styles.ts. */
  visualStyle?: string;
  /** Art-directed only: the single focal object or character. */
  subject?: string;
  /** Art-directed only: real products the post names, drawn as genuine logos. */
  brands?: string[];
  /** Art-directed only: how the page is built. See PAGE_LAYOUTS. */
  layout?: string;
  /** Art-directed only: the one big figure, when the post turns on a number. */
  statLine?: string;
  /** Art-directed only: supporting line under the headline. */
  subhead?: string;
  /** Art-directed only: short benefit pills. */
  chips?: string[];
  /** True when the model was unavailable and this brief knows only the title. */
  degraded?: boolean;
  cards: string[]; // 0-4 optional short feature/benefit chips from the post
  bodyText?: string; // hero words for text-card formats (quote / stat / screenshot line)

  /** Code-rendered only: the chosen palette id from lib/image-themes.ts. */
  themeId?: string;

  /** Photographic only: art-director brief for the image model. */
  visual?: string;
  /** Photographic only: the aesthetic register. */
  style?: string;
  /** Photographic only: colour + light direction, in prose. */
  palette?: string;
  /** Photographic only: the named information-design layout. */
  structure?: string;
  /** Photographic only: per-post art-direction line. */
  theme?: string;
  /** Photographic only: one short caption line for a meme. */
  caption?: string;
}

export interface CarouselSlide {
  headline: string;
  subheadline?: string;
  icons?: string[];
  heroIcon?: string;
  /** Hybrid only: art direction for the TEXT-FREE picture behind this slide. */
  backgroundScene?: string;
  /** Short labels carrying the slide's detail; [] on the hook and takeaway slides. */
  nodes?: string[];

  /** Photographic-era fields, unused by the code renderer. */
  structure?: string;
  visual?: string;
  connectsFrom?: string;
  connectsTo?: string;
}

export interface CarouselPlan {
  /** The ONE palette id shared by every slide - what makes the set read as a set. */
  themeId?: string;
  slides: CarouselSlide[]; // exactly `count` entries, in carousel order (hook ... takeaway)

  /** Photographic-era fields, unused by the code renderer. */
  theme?: string;
  style?: string;
  palette?: string;
}

const DEFAULT_PALETTE =
  "warm directional light on rich neutral tones, deep charcoal shadows, one confident accent colour drawn from the subject.";

/** Collapse whitespace, strip wrapping quotes, hard-cap length. */
/**
 * A supporting line, or nothing at all.
 *
 * clampHeadline trims to a word boundary, which is right for a headline and
 * wrong for a sentence: "Headless commerce isn't a silver bullet. Build with"
 * shipped on a real image, reading as though the text had been cut off. A
 * dangling half-sentence looks like a bug to the reader, so an over-long line
 * falls back to its last complete sentence, and to nothing if it has none.
 */
export function clampSentence(raw: string, max: number): string {
  const s = (raw || "").replace(/\s+/g, " ").trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const lastStop = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
  return lastStop > 0 ? cut.slice(0, lastStop + 1).trim() : "";
}

export function clampHeadline(raw: string, max = 40): string {
  const s = (raw || "")
    .replace(/\s+/g, " ")
    .replace(/^["'“”]+|["'“”]+$/g, "")
    .trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const lastSpace = cut.lastIndexOf(" ");
  // Always fall back to the last WHOLE word. This used to require the space to
  // sit past 60% of the cap, which quietly broke two-word labels whose first
  // word is short: "Component Encapsulation" at max 18 cuts to
  // "Component Encapsul", the space is at 9, 9 > 10.8 is false, so the hard
  // cut went to the image model - which lettered it onto the graphic exactly
  // as given. A shorter label reads fine; half a word reads as a bug.
  return dropDanglingWords((lastSpace > 0 ? cut.slice(0, lastSpace) : cut).trim());
}

/**
 * Words a cut line must not end on.
 *
 * Cutting at a word boundary is not enough: "Reduce client side JavaScript for
 * smaller bundle sizes and" and "throughout your lifecycle from the" both
 * shipped on real images. Ending on a connective reads as text that fell off
 * the edge, so a truncated line is walked back past any of these.
 */
const DANGLING = new Set(
  "a an the and or but nor so of to for from with by at in on into onto as than that which who whose while before after when where your our their its this these those is are was were be".split(" ")
);

function dropDanglingWords(s: string): string {
  const words = s.split(" ");
  while (words.length > 1 && DANGLING.has(words[words.length - 1].toLowerCase().replace(/[^a-z]/g, ""))) words.pop();
  return words.join(" ").replace(/[,;:\-]+$/, "").trim();
}

/** Subheadline: one clean line, capped so it stays a supporting line. */
export function clampSubhead(raw: unknown): string {
  return clampHeadline(String(raw ?? ""), 70);
}

/**
 * Normalise the chosen palette id.
 *
 * Returns undefined rather than the default for anything unrecognised, so
 * resolveTheme() seeds from the post id instead - an unknown id then still
 * yields a real, varied palette rather than collapsing every such post onto
 * the same one.
 */
export function clampThemeId(raw: unknown): string | undefined {
  const s = String(raw ?? "").trim().toLowerCase();
  return IMAGE_THEME_IDS.includes(s) ? s : undefined;
}

/** Hero body text for text-card formats (a quote, a big stat, a screenshot line). */
export function clampBodyText(raw: unknown): string {
  return clampHeadline(String(raw ?? ""), 200);
}

/** The named aesthetic register. Falls back to a safe marketing-infographic look. */
export function clampStyle(raw: unknown): string {
  const s = String(raw ?? "")
    .replace(/\s+/g, " ")
    .replace(/^["'“”]+|["'“”]+$/g, "")
    .trim()
    .slice(0, 90)
    .trim();
  return s || "clean modern marketing infographic";
}

/** The information-design layout. Falls back to a safe, common structure. */
export function clampStructure(raw: unknown): string {
  const s = String(raw ?? "")
    .replace(/\s+/g, " ")
    .replace(/^["'“”]+|["'“”]+$/g, "")
    .trim()
    .slice(0, 90)
    .trim();
  return s || "a clean labeled diagram of connected nodes";
}

/**
 * Normalise the on-image label list (nodes or cards): trim, strip quotes, dedupe,
 * hard-cap each label's length and the list length so the graphic stays readable and
 * never a wall of text. Any missing/garbage value safely becomes [].
 */
export function clampLabels(raw: unknown, maxItems: number, maxLen: number): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    // clampHeadline trims back to a word boundary; this did not, and a chip
    // one character over the cap shipped onto a real graphic reading
    // "Optimize Core Web Vita". A label cut mid-word is worse than a label
    // dropped, so cut at a space when there is a sensible one to cut at.
    const s = clampHeadline(String(item ?? ""), maxLen);
    const key = s.toLowerCase();
    if (s && !seen.has(key)) {
      seen.add(key);
      out.push(s);
      if (out.length === maxItems) break;
    }
  }
  return out;
}

/**
 * The nodes with their icons and notes, kept in step.
 *
 * nodes, icons and notes are three parallel arrays from the model, and index i
 * of each belongs to the same card. Clamping them separately broke that: the
 * label list dropped a repeated or blank entry and closed the gap, while icons
 * (deduped too, though two steps may honestly share an icon) and notes did not,
 * so every later card got its neighbour's icon and explanation. Here an entry
 * is kept or dropped as a whole. A missing icon or note becomes "" in place;
 * notes that are all empty become [] so the cards render without them.
 */
export function clampNodeSet(
  rawNodes: unknown,
  rawIcons: unknown,
  rawNotes: unknown,
  maxItems: number,
  maxLen: number,
  noteLen = 72
): { nodes: string[]; icons: string[]; notes: string[] } {
  const nodes: string[] = [];
  const icons: string[] = [];
  const notes: string[] = [];
  if (!Array.isArray(rawNodes)) return { nodes, icons, notes };
  const iconArr = Array.isArray(rawIcons) ? rawIcons : [];
  const noteArr = Array.isArray(rawNotes) ? rawNotes : [];
  const seen = new Set<string>();
  rawNodes.forEach((raw, i) => {
    if (nodes.length === maxItems) return;
    const label = clampHeadline(String(raw ?? ""), maxLen);
    const key = label.toLowerCase();
    if (!label || seen.has(key)) return;
    seen.add(key);
    nodes.push(label);
    icons.push(clampHeadline(String(iconArr[i] ?? ""), 24));
    notes.push(clampHeadline(String(noteArr[i] ?? ""), noteLen));
  });
  return { nodes, icons, notes: notes.some(Boolean) ? notes : [] };
}

/**
 * The two side labels of a comparison, or undefined for the BEFORE / AFTER
 * default. Both or neither: a single custom label opposite a default one
 * ("MYTH" vs "AFTER") is worse than the plain pair.
 */
export function clampSideLabels(raw: unknown): [string, string] | undefined {
  if (!Array.isArray(raw) || raw.length < 2) return undefined;
  const a = clampHeadline(String(raw[0] ?? ""), 12);
  const b = clampHeadline(String(raw[1] ?? ""), 12);
  if (!a || !b || a.toLowerCase() === b.toLowerCase()) return undefined;
  return [a, b];
}

/** The first plain number in a string: "$2.4M" -> 2.4, "1,200" -> 1200, "-12%" -> -12. */
function firstNumber(s: string): number {
  const m = s.replace(/[\u2212\u2013]/g, "-").match(/-?\d[\d,]*(?:\.\d+)?|-?\.\d+/);
  return m ? Number(m[0].replace(/,/g, "")) : NaN;
}

/** 1234567 -> "1.2M": a figure that fits the 9-character label. */
function compactNumber(v: number): string {
  const units: Array<[number, string]> = [[1e9, "B"], [1e6, "M"], [1e3, "K"]];
  for (const [n, u] of units) {
    if (v >= n) return `${Number((v / n).toFixed(v / n >= 100 ? 0 : 2))}${u}`;
  }
  return String(Number(v.toFixed(2)));
}

/**
 * The printed figure, at most 9 characters, never cut mid-number.
 *
 * clampHeadline cut a long display at a word boundary or, failing that, hard at
 * 9 characters, so "$1.2 million" printed as "$1.2" and "1,250,000 users" as
 * "1,250,000". Now an over-long display has its scale words shortened
 * ("$1.2 million" -> "$1.2M", "₹3 crore" -> "₹3Cr") and its spaces dropped,
 * and only if it still does not fit is it rebuilt from the value in compact
 * form, keeping a leading currency sign and a trailing percent so the figure
 * still means what the post said.
 */
const SCALE_WORDS: Array<[RegExp, string]> = [
  [/\s*(billion|bn)\b/gi, "B"],
  [/\s*(million|mn)\b/gi, "M"],
  [/\s*thousand\b/gi, "K"],
  [/\s*(lakhs?|lacs?)\b/gi, "L"],
  [/\s*crores?\b/gi, "Cr"],
];

/** "Rs 1.5 lakh" / "INR 2 crore" / "USD 2.4M" -> the symbol, so the figure keeps its currency. */
function currencyWords(s: string): string {
  return s
    .replace(/^(?:rs\.?|inr)\s*/i, "₹")
    .replace(/^usd\s*/i, "$")
    .replace(/^eur\s*/i, "€")
    .replace(/^gbp\s*/i, "£");
}

function chartDisplay(raw: unknown, value: number): string {
  const d = String(raw ?? "").replace(/\s+/g, " ").trim();
  if (d && d.length <= 9) return d;
  // Keep the figure itself and drop the words after it: "1,250,000 users"
  // was cut to "1,250,000" by accident before; here it is "1,250,000" on purpose,
  // and "₹3 crore ARR" becomes "₹3Cr", not "₹3CrARR".
  // SCALE_WORDS glue real scale words onto the number ("1.2 million" ->
  // "1.2M"), so the match below runs on the spaced text: a unit must touch the
  // number, and anything after a space is the next word ("18 months later",
  // "2.4x faster"), never a unit. Case-sensitive for the same reason.
  const scaled = SCALE_WORDS.reduce((acc, [re, u]) => acc.replace(re, u), currencyWords(d));
  const figure = (/^[$₹€£¥]? ?[\d.,]+(?:%|[xX](?![A-Za-z])|(?:K|M|B|L|Cr)(?![a-z]))?\+?/.exec(scaled)?.[0] ?? "").replace(/ /g, "");
  if (figure && figure.length <= 9) return figure;
  const currency = /^[$₹€£¥]/.exec(currencyWords(d))?.[0] ?? "";
  const pct = d.includes("%") ? "%" : "";
  return `${currency}${compactNumber(value)}${pct}`.slice(0, 9);
}

/**
 * The chart, or undefined when the post does not give one honestly.
 *
 * The model chooses the kind; code decides whether that kind is truthful for
 * these numbers. A donut is a share of one whole, so it needs percentages that
 * fit inside 100. A single figure only makes a chart as a donut - one bar or one
 * point on a line is a chart in name only, and StatHero shows it better.
 */
export function clampChart(raw: unknown): ChartSpec | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as { kind?: unknown; points?: unknown; note?: unknown };
  if (!Array.isArray(r.points)) return undefined;

  const points: ChartPoint[] = [];
  const seen = new Set<string>();
  for (const p of r.points) {
    if (!p || typeof p !== "object") continue;
    const q = p as { label?: unknown; value?: unknown; display?: unknown };
    // Stripping every non-digit turned "-12%" into 12 and "10-20" into 1020.
    // Take the first real number instead; a negative figure (from the value or
    // a display like "-12%") has no honest bar, line or donut slice here, so
    // that point is dropped rather than drawn as a gain.
    const value = typeof q.value === "number" ? q.value : firstNumber(String(q.value ?? ""));
    const negativeDisplay = /^\s*[-\u2212\u2013]\s*\d/.test(String(q.display ?? ""));
    const label = clampHeadline(String(q.label ?? ""), 18);
    if (!label || !Number.isFinite(value) || value < 0 || negativeDisplay || seen.has(label.toLowerCase())) continue;
    seen.add(label.toLowerCase());
    const display = chartDisplay(q.display, value);
    points.push({ label, value, display });
    if (points.length === 6) break;
  }
  if (points.length === 0 || points.every((p) => p.value === 0)) return undefined;

  const sum = points.reduce((a, p) => a + p.value, 0);
  const donutOk = points.length <= 4 && points.every((p) => p.display.includes("%") && p.value <= 100) && sum <= 100.5;
  let kind: ChartSpec["kind"] = r.kind === "line" ? "line" : r.kind === "donut" ? "donut" : "bar";
  if (kind === "donut" && !donutOk) kind = "bar";
  if (points.length === 1) {
    if (!donutOk) return undefined;
    kind = "donut";
  }
  const note = clampSubhead(r.note);
  return { kind, points, ...(note ? { note } : {}) };
}

/**
 * What gets stored in Post.imagePrompt for a code-rendered image.
 *
 * Deliberately the CONTENT, not a prompt: there is no prompt any more. Admin
 * analytics surfaces this field behind its privacy gate, and the words that were
 * actually set on the graphic are far more useful there than a paragraph of
 * art direction that no longer describes anything.
 */
export function describeDesignBrief(category: ImageCategory, brief: ImageBrief): string {
  const parts: string[] = [`[${category.label}]`, brief.headline || "(no headline)"];
  if (brief.subheadline) parts.push(`- ${brief.subheadline}`);
  if (brief.bodyText) parts.push(`| hero: ${brief.bodyText}`);
  if (brief.nodes.length > 0) parts.push(`| labels: ${brief.nodes.join(" / ")}`);
  if (brief.cards.length > 0) parts.push(`| chips: ${brief.cards.join(", ")}`);
  if (brief.sideLabels) parts.push(`| sides: ${brief.sideLabels.join(" vs ")}`);
  if (brief.chart) parts.push(`| ${brief.chart.kind} chart: ${brief.chart.points.map((p) => `${p.label} ${p.display}`).join(", ")}`);
  parts.push(`| theme: ${brief.themeId ?? "auto"}`);
  return parts.join(" ");
}

/** A 2-6 word headline derived from the post title, used when the model fails. */
export function headlineFromTitle(title: string): string {
  const words = (title || "Key insight").trim().split(/\s+/).slice(0, 6).join(" ");
  return clampHeadline(words, 34) || "Key insight";
}

/** Content-only fallback for a code-rendered format, when the model is down. */
function fallbackDesignBrief(
  post: { title: string; postType: string },
  category: ImageCategory
): ImageBrief {
  return {
    headline: headlineFromTitle(post.title),
    subheadline: "",
    nodes: [],
    cards: [],
    bodyText: category.genApproach === "text-card" ? clampBodyText(post.title) : "",
    // Left undefined on purpose: resolveTheme() then picks deterministically
    // from the post id, so a fallback image still gets a real palette and two
    // different posts do not both come out in the default one.
    themeId: undefined,
    // The text model was unavailable: this brief knows only the title. The
    // pipelines refuse it rather than spend one of the post's generations on
    // a card that says nothing the post title does not.
    degraded: true,
  };
}

/** Scene brief for the photographic formats, when the model is down. */
function fallbackSceneBrief(
  post: { title: string; postType: string },
  category: ImageCategory,
  headline?: string
): ImageBrief {
  const role = (headline || "").trim() || "professional";
  const isMeme = category.genApproach === "meme";
  return {
    style: "editorial photoreal, natural light",
    structure: "",
    headline: isMeme ? headlineFromTitle(post.title) : "",
    subheadline: "",
    visual: `A tasteful, realistic editorial scene representing "${post.title}" for the world of a ${role} - believable real objects and natural light; ${category.briefGuidance}`,
    nodes: [],
    cards: [],
    palette: "natural daylight, real materials, soft true-to-life colour.",
    caption: isMeme ? headlineFromTitle(post.title) : "",
  };
}

/**
 * Brief for a CODE-RENDERED format: the words on the graphic, plus a theme id.
 *
 * Uses the flash model, not the pro planner. The pro tier was there to write a
 * rich art-direction paragraph for a diffusion model; this asks for a headline,
 * a supporting line and a handful of labels drawn from the post, which flash
 * does just as well for a fraction of the cost. The temperature is kept up so
 * two similar posts still choose different themes.
 */
async function getDesignBrief(
  post: { title: string; body: string; postType: string },
  category: ImageCategory,
  userProfile?: UserVisualProfile
): Promise<ImageBrief> {
  const prompt = buildDesignBriefPrompt(
    post.title,
    post.body,
    post.postType,
    category,
    iconMenuBlock(),
    userProfile
  );

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const raw = await generateTextWithConfig(prompt, { temperature: 1.1 });
      const parsed = parseJSON<Partial<ImageBrief>>(raw);
      const headline = clampHeadline(parsed.headline || "", 34);
      // A headline is the only hard requirement - every layout is built to
      // degrade gracefully when nodes, cards or bodyText are missing.
      if (headline) {
        const { nodes, icons, notes } = clampNodeSet(parsed.nodes, parsed.icons, parsed.notes, 5, 28);
        return {
          headline,
          subheadline: clampSubhead(parsed.subheadline),
          nodes,
          notes,
          sideLabels: category.id === "before-after" ? clampSideLabels(parsed.sideLabels) : undefined,
          chart: category.id === "data-chart" ? clampChart(parsed.chart) : undefined,
          cards: clampLabels(parsed.cards, 4, 22),
          bodyText: clampBodyText(parsed.bodyText),
          themeId: clampThemeId(parsed.themeId),
          icons,
          heroIcon: clampHeadline(String(parsed.heroIcon ?? ""), 24),
          // No backgroundScene: a background picture would need the image
          // model, and images are code-only now.
        };
      }
    } catch (err) {
      console.error(`[DesignBrief] attempt ${attempt + 1} failed:`, (err as Error).message);
    }
  }
  return fallbackDesignBrief(post, category);
}

/** Brief for a PHOTOGRAPHIC format: an art direction the image model consumes. */
async function getSceneBrief(
  post: { title: string; body: string; postType: string },
  category: ImageCategory,
  userProfile?: UserVisualProfile
): Promise<ImageBrief> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      // Pro-tier planner here: a believable scene brief genuinely benefits from
      // it, and these are now a minority of images.
      const { text: raw } = await generateProText(
        buildImageBriefPrompt(post.title, post.body, post.postType, category, userProfile),
        { temperature: 1.1, topP: 0.95 }
      );
      const parsed = parseJSON<Partial<ImageBrief>>(raw);
      if (parsed.visual) {
        return {
          style: clampStyle(parsed.style),
          structure: clampStructure(parsed.structure),
          headline: clampHeadline(parsed.headline || "", 34),
          subheadline: clampSubhead(parsed.subheadline),
          visual: String(parsed.visual),
          nodes: clampLabels(parsed.nodes, 5, 28),
          cards: clampLabels(parsed.cards, 4, 22),
          palette: parsed.palette ? String(parsed.palette) : DEFAULT_PALETTE,
          theme: clampHeadline(String(parsed.theme ?? ""), 120),
          bodyText: clampBodyText(parsed.bodyText),
          caption: clampHeadline(String(parsed.caption ?? ""), 120),
        };
      }
    } catch (err) {
      console.error(`[SceneBrief] attempt ${attempt + 1} failed:`, (err as Error).message);
    }
  }
  return fallbackSceneBrief(post, category, userProfile?.headline ?? undefined);
}

/**
 * Build a content-aware brief for one image, routed by how that format is
 * produced. Never returns null - both paths fall back to a title-derived brief
 * so the image stays related to the post even when the model call fails.
 */
export async function getImageBrief(
  post: { title: string; body: string; postType: string },
  category: ImageCategory,
  userProfile?: UserVisualProfile
): Promise<ImageBrief> {
  // Every image is laid out in code now (lib/render-card.tsx), so every brief
  // is a design brief: headline, supporting line, labels, icons. The
  // art-directed brief stays reachable as getArtImageBrief() for the dev tools
  // that still compare image models.
  return getDesignBrief(post, category, userProfile);
}

/** The art-directed brief, for dev tooling only (/api/dev/art-prompt, bake-off). */
export async function getArtImageBrief(
  post: { title: string; body: string; postType: string },
  category: ImageCategory,
  userProfile?: UserVisualProfile
): Promise<ImageBrief> {
  return getArtBrief(post, category, userProfile);
}

/**
 * Last-resort carousel: a hook slide from the title and a close.
 *
 * Thin, but legible and free - which is the right trade when the planner is
 * down. The previous fallback fired four abstract diffusion images carrying no
 * text at all, which cost real money to say nothing.
 */
function fallbackCarouselPlan(post: { title: string }, count: number): CarouselPlan {
  const slides: CarouselSlide[] = [
    { headline: headlineFromTitle(post.title), subheadline: "", nodes: [] },
  ];
  while (slides.length < Math.max(2, count - 1)) {
    slides.push({ headline: `Point ${slides.length}`, subheadline: "", nodes: [] });
  }
  slides.push({ headline: "The Takeaway", subheadline: "", nodes: [] });
  return { themeId: undefined, slides: slides.slice(0, count) };
}

/**
 * Plan a cohesive multi-slide carousel from a post.
 *
 * Always returns a plan. It used to return null so the route could fall back to
 * the legacy diffusion carousel; there is no diffusion carousel any more - every
 * slide was always specified as a designed infographic - so a failed plan now
 * degrades to a thin code-rendered one instead of an expensive wordless one.
 *
 * Flash rather than the pro planner: the job is a narrative arc in short
 * strings, not a four-part art direction.
 */
export async function getCarouselPlan(
  post: { title: string; body: string; postType: string },
  count: number,
  category: ImageCategory,
  userProfile?: UserVisualProfile
): Promise<CarouselPlan> {
  const prompt = buildCarouselDesignPrompt(
    post.title,
    post.body,
    post.postType,
    count,
    category.briefGuidance,
    iconMenuBlock(),
    userProfile
  );

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      // A deliberate temperature so two similar-tone posts diverge; two retries
      // plus clamping absorb the occasional off sample.
      const raw = await generateTextWithConfig(prompt, { temperature: 1.1 });
      const parsed = parseJSON<Partial<CarouselPlan>>(raw);
      const slides = Array.isArray(parsed.slides)
        ? parsed.slides
            .filter((s): s is CarouselSlide => !!s && !!s.headline)
            .map((s) => {
              // Kept in step: see clampNodeSet. Slides carry no notes.
              const { nodes, icons } = clampNodeSet(
                (s as { nodes?: unknown }).nodes,
                (s as { icons?: unknown }).icons,
                undefined,
                4,
                28
              );
              return {
                headline: clampHeadline(s.headline, 34),
                subheadline: clampSubhead((s as { subheadline?: unknown }).subheadline),
                nodes,
                icons,
                heroIcon: clampHeadline(String((s as { heroIcon?: unknown }).heroIcon ?? ""), 24),
                // No backgroundScene: slides are code-only, no image model.
              };
            })
            .filter((s) => !!s.headline)
            .slice(0, count)
        : [];
      if (slides.length >= 2) {
        return { themeId: clampThemeId(parsed.themeId), slides };
      }
    } catch (err) {
      console.error(`[CarouselPlan] attempt ${attempt + 1} failed:`, (err as Error).message);
    }
  }
  return fallbackCarouselPlan(post, count);
}

/**
 * Brief for a FULLY ART-DIRECTED image - the model draws the whole graphic,
 * lettering included.
 *
 * This supersedes the content-only design brief for every category. The code
 * renderer is still here, but only as the fallback for when the image model
 * fails: an image with plain type beats no image, and it is a long way from
 * what a good LinkedIn graphic looks like.
 */
async function getArtBrief(
  post: { title: string; body: string; postType: string },
  category: ImageCategory,
  userProfile?: UserVisualProfile
): Promise<ImageBrief> {
  // Seeded on the post's own hook so each post is offered a different slice of
  // the style and palette menus. Every brief is a separate call that sees one
  // post, so the prompt's "vary this across posts" line had nothing to work
  // with - measured, isometric-scene was taking 4 of 11 posts and every image
  // looked like the last. The hook is stable, so regenerating a post keeps its
  // look rather than reshuffling it.
  const seed = post.title;

  const prompt = buildArtBriefPrompt(
    post.title,
    post.body,
    post.postType,
    category,
    visualStyleMenuBlock(seed),
    visualStyleIdsFor(seed).join("|"),
    pageLayoutMenuBlock(),
    PAGE_LAYOUT_IDS.join("|"),
    userProfile
  );

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const raw = await generateTextWithConfig(prompt, { temperature: 1.15 });
      const parsed = parseJSON<Record<string, unknown>>(raw);
      const scene = String(parsed.scene ?? "").trim();
      const headline = clampHeadline(String(parsed.headline ?? ""), 48);
      // The scene is the one thing the image cannot be built without.
      if (scene.length > 20) {
        return {
          headline,
          subheadline: "",
          // `nodes` carries the short labels that sit on elements in the scene,
          // so the code-render fallback can still use them as a list.
          nodes: clampLabels(parsed.labels, 4, 18),
          cards: [],
          scene,
          subject: clampHeadline(String(parsed.subject ?? ""), 40),
          brands: clampLabels(parsed.brands, 4, 30),
          layout: String(parsed.layout ?? "").trim().toLowerCase() || undefined,
          statLine: clampHeadline(String(parsed.statLine ?? ""), 10),
          subhead: clampSentence(String(parsed.subhead ?? ""), 60),
          chips: clampLabels(parsed.chips, 3, 22),
          visualStyle: String(parsed.visualStyle ?? "").trim().toLowerCase() || undefined,
          themeId: clampThemeId(parsed.themeId),
          heroIcon: "",
        };
      }
    } catch (err) {
      console.error(`[ArtBrief] attempt ${attempt + 1} failed:`, (err as Error).message);
    }
  }

  // Marked degraded on purpose. When the model is unavailable - a quota cap,
  // an outage - this fallback knows nothing about the post beyond its title, and
  // an image built from it is exactly the generic, unrelated picture users
  // complain about. The route refuses to ship one and reports the real reason
  // instead; a clear error costs the user a retry, a bad image costs their trust.
  return {
    degraded: true,
    headline: headlineFromTitle(post.title),
    subheadline: "",
    nodes: [],
    cards: [],
    scene: `A clear, concrete scene representing "${post.title}" in the world of a ${
      userProfile?.headline ?? "professional"
    }, with one unmistakable focal subject and real depth.`,
  };
}
