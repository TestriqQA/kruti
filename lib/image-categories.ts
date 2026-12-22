/**
 * Image style taxonomy - the single source of truth for the per-post image
 * style, chosen once by the posts model and honoured by every image path.
 *
 * The flow this serves: "generate 5 posts" asks the model to read the strategy
 * and all five bodies and pick, per post, the ONE style that fits that post.
 * The id lands on Post.imageStyle, and from then on it is the instruction -
 * single image, bulk and carousel alike draw in that style and nothing re-picks
 * it. Dependency-free so routes and client components can both import it.
 *
 * Each entry pins THREE things, because the style list deliberately mixes two
 * axes - some entries name a format ("infographic", "quote card") and some name
 * a rendering register ("photorealistic", "3D isometric"):
 *
 *   genApproach   - layout dispatch for the code-rendered fallback
 *   visualStyle   - the lib/image-styles.ts register this style MUST render in.
 *                   Before this existed the brief model re-picked the register
 *                   on every generation from a seeded slice, so a photographic
 *                   style could come back as a flat cartoon and nothing
 *                   reconciled the two.
 *   imageDirection- one line written straight into the IMAGE prompt. The
 *                   category used to reach only the text brief; buildArtImagePrompt
 *                   took a `formatLabel` it never interpolated, so the image
 *                   model was never told the post's format at all.
 */

import type { ThemeFamily } from "@/lib/image-themes";

export type RenderApproach =
  | "designed-infographic"
  | "diagram"
  | "comparison"
  | "text-card"
  | "banner"
  | "meme"
  | "realistic-scene";

export interface ImageCategory {
  /** Stable, persisted in Post.imageStyle - never rename once stored. */
  id: string;
  label: string;
  /** Grouping, used only to help the posts model spread its choices. */
  group: string;
  genApproach: RenderApproach;
  /** A lib/image-styles.ts id. Pinned, not re-chosen per generation. */
  visualStyle: string;
  /**
   * Which palette families suit this style. The colour is drawn from these
   * rather than from all twenty, so it follows the post's subject instead of
   * landing wherever the post id happens to hash.
   */
  paletteFamilies: ThemeFamily[];
  /** One line for the text brief: what this format must contain. */
  briefGuidance: string;
  /** One line for the image prompt: what the picture must BE. */
  imageDirection: string;
  /** True = a representative scene with people, never a fabricated portrait. */
  personal?: boolean;
  /**
   * How this style is drawn. Set per entry, never inferred, so adding a style
   * forces the decision:
   *   "gemini"  - the Gemini image model, from an ImageSpec, while the AI route
   *               is on (routeFor()). Only styles that need a picture (photo,
   *               cartoon, illustration) and have no honest code layout.
   *   "satori"  - lib/render-card.tsx, $0, deterministic.
   *   "browser" - a trusted HTML template (lib/render/templates) rendered by
   *               headless Chromium in the image-renderer service. Its satori
   *               stand-in draws it when the browser cannot: its own satori
   *               layout, or SATORI_STYLE_FOR's style when it has none.
   */
  strategy: RenderStrategy;
  /**
   * The style frames the user's OWN uploaded photo (lib/generation/photo-frame.ts)
   * and so can only be drawn on request, with that photo. Never offered to the
   * posts model, never stored as Post.imageStyle, never chosen by bulk or the
   * carousel: resolveImageCategory() maps it to the default style. A browser
   * style with its own satori layout, so the backup shows the photo too.
   */
  userPhoto?: boolean;
  /**
   * The older two-way split, derived from `strategy` (gemini = "model", every
   * other strategy = "code"). Kept because routing, the spec and the events
   * all speak it; it is never written by hand.
   */
  renderer: "model" | "code";
  /**
   * Bumped whenever the style's drawn design changes on purpose, so a change
   * in its output can be told apart from an accidental one.
   */
  templateVersion: number;
  /**
   * Distinct layouts this style can draw (1 = one fixed layout). Which one an
   * image gets is ImageSpec.variant: seeded by the post, one step further on
   * every regenerate, so "generate again" never repeats the same picture.
   */
  variants: number;
  /**
   * Output size of the code-drawn image, in pixels: the 1080 square for every
   * style today. A gemini style is drawn at resolveImageSize() (IMAGE_SIZE,
   * 2K by default) instead; this is only its size when it falls back to code.
   */
  canvas: ImageCanvas;
}

export type RenderStrategy = "gemini" | "satori" | "browser";

export interface ImageCanvas {
  width: number;
  height: number;
}

/**
 * The size every code-drawn image is today: render-card's IMAGE_SIZE. Square
 * like the Gemini call's 1:1 aspect ratio. A second canvas is added alongside
 * this, never by changing it - the verifiers and the saved images assume square.
 */
export const SQUARE_CANVAS: Readonly<ImageCanvas> = Object.freeze({ width: 1080, height: 1080 });

/** What an entry in IMAGE_CATEGORY_DEFS spells out; the rest is derived. */
type ImageCategoryDef = Omit<ImageCategory, "renderer" | "templateVersion" | "variants" | "canvas"> &
  Partial<Pick<ImageCategory, "templateVersion" | "variants" | "canvas">>;

export const GROUP_PHOTO = "Photographic & Human";
export const GROUP_DATA = "Data & Structure";
export const GROUP_ILLUSTRATION = "Illustration & Sketch";
export const GROUP_CARD = "Cards & Product";

/**
 * Must stay an id that exists below. getImageCategory() asserts non-null on
 * this lookup, so dropping it turns every unknown id into a runtime crash
 * instead of a fallback.
 */
export const DEFAULT_IMAGE_CATEGORY = "infographic";

const IMAGE_CATEGORY_DEFS: ImageCategoryDef[] = [
  // ── Photographic & Human ──────────────────────────────────────────────────
  {
    id: "photorealistic-photo",
    strategy: "gemini",
    paletteFamilies: ["neutral", "natural"],
    label: "Photorealistic Photo",
    group: GROUP_PHOTO,
    genApproach: "realistic-scene",
    visualStyle: "photoreal-documentary",
    personal: true,
    briefGuidance:
      "A real photographic moment - a professional at work, an office scene, a product staged on a desk. Minimal or no text; the photograph carries the idea.",
    imageDirection:
      "a genuine photograph, not an illustration: real optics, real depth of field, natural light with direction, true materials and contact shadows. People appear representative and candid - over-the-shoulder, hands, mid-gesture - never a posed portrait of an identifiable individual.",
  },
  {
    id: "meme-humor",
    strategy: "gemini",
    paletteFamilies: ["vivid", "warm"],
    label: "Meme / Relatable Humor",
    group: GROUP_PHOTO,
    genApproach: "meme",
    visualStyle: "flat-cartoon",
    briefGuidance:
      "One relatable single-panel visual gag with ONE short punchy caption line, light and funny; no chart, structure or node labels.",
    imageDirection:
      "a single-panel joke that reads in one second: one clear situation, one exaggerated reaction, one caption. Composition stays simple and uncluttered so the gag lands before anything is read.",
  },
  {
    id: "comic-strip",
    strategy: "gemini",
    paletteFamilies: ["vivid", "warm"],
    label: "Comic Strip / Editorial Cartoon",
    group: GROUP_PHOTO,
    genApproach: "meme",
    visualStyle: "flat-cartoon",
    briefGuidance:
      "A 2 to 3 panel comic or one editorial cartoon that makes a point through a small narrative beat; short speech lines only, no body copy.",
    imageDirection:
      "a comic laid out in clean rectangular panels with visible gutters, read left to right. Expressive characters, bold outlines, speech bubbles with short lines correctly spelled. An editorial cartoon instead uses one framed scene with a clear visual punchline.",
  },

  // ── Data & Structure ──────────────────────────────────────────────────────
  {
    id: "infographic",
    strategy: "browser",
    variants: 3,
    templateVersion: 2,
    paletteFamilies: ["cool", "vivid"],
    label: "Infographic / Cheat Sheet",
    group: GROUP_DATA,
    genApproach: "designed-infographic",
    visualStyle: "3d-icon-scene",
    briefGuidance:
      "A rich explainer graphic: a named information-design structure with icons, organised node labels, optional feature cards, and a prominent headline that teaches the whole post at a glance.",
    imageDirection:
      "a designed explainer page: a deliberate information structure with clear sections, icons that carry meaning, and a headline that teaches the point at a glance. Everything aligns to a grid; nothing floats.",
  },
  {
    id: "data-chart",
    strategy: "browser",
    variants: 3,
    templateVersion: 2,
    paletteFamilies: ["cool", "neutral"],
    label: "Data Chart / Statistical Visual",
    group: GROUP_DATA,
    genApproach: "text-card",
    visualStyle: "data-poster",
    briefGuidance:
      "A chart-led graphic built on ONE real figure or comparison from the post - bar, line, donut or a single dominant stat. Never invent a number the post does not contain.",
    imageDirection:
      "a data poster where the chart IS the composition: one bold, clean chart form - bars, a line, a donut, or one giant figure - drawn to scale with a sane baseline. Axis values and gridline numbers stay absent; the shape carries the story and only the labelled strings are readable.",
  },
  {
    id: "flowchart-framework",
    strategy: "browser",
    variants: 3,
    templateVersion: 2,
    paletteFamilies: ["cool", "natural"],
    label: "Flowchart / Process / Framework",
    group: GROUP_DATA,
    genApproach: "diagram",
    visualStyle: "isometric-scene",
    briefGuidance:
      "A relationship or flow map - hub-and-spoke, funnel, matrix, or ordered stages connected by arrows - that shows how the parts relate or follow one another.",
    imageDirection:
      "a process or framework diagram: boxes and nodes joined by unmistakable directional arrows on a clear path, with a visible start and end. Structure and connectors come first; decoration comes last.",
  },
  {
    id: "mind-map",
    strategy: "browser",
    variants: 3,
    templateVersion: 2,
    paletteFamilies: ["vivid", "natural"],
    label: "Mind Map / Concept Map",
    group: GROUP_DATA,
    genApproach: "diagram",
    visualStyle: "flat-cartoon",
    briefGuidance:
      "One central idea with branches radiating to 3 to 6 related sub-ideas; the branching itself is the message, not a sequence.",
    imageDirection:
      "a mind map radiating from ONE central node: organic curved branches fanning outward to labelled sub-nodes, thicker near the centre and thinner at the tips. Balanced around the centre, never a straight-line list.",
  },
  {
    id: "before-after",
    strategy: "browser",
    variants: 3,
    templateVersion: 2,
    paletteFamilies: ["neutral", "cool"],
    label: "Comparison / Before & After",
    group: GROUP_DATA,
    genApproach: "comparison",
    visualStyle: "editorial-article",
    briefGuidance:
      "A two-side split on one shared axis - left is before, the problem or the myth; right is after, the fix or the fact - emphasising the difference between the sides.",
    imageDirection:
      "one frame split cleanly down the middle by a visible divider, the two halves sharing a subject and a camera angle so the difference reads instantly. Left muted or strained, right accented and resolved. Each side carries one short label and nothing else.",
  },

  {
    id: "timeline-road",
    strategy: "browser",
    variants: 3,
    paletteFamilies: ["cool", "natural"],
    label: "Timeline / Roadmap",
    group: GROUP_DATA,
    genApproach: "diagram",
    visualStyle: "isometric-scene",
    briefGuidance:
      "A journey through time: 3 to 5 milestones in order, each with its date or period when the post gives one. For a career path, a project history, a roadmap or a 30-60-90 plan - not for a process with no time in it.",
    imageDirection:
      "a road, line or staircase carrying ordered milestones from start to finish, each with a short label and its date.",
  },
  {
    id: "iceberg",
    strategy: "browser",
    variants: 3,
    paletteFamilies: ["cool", "natural"],
    label: "Iceberg: Seen vs Unseen",
    group: GROUP_DATA,
    genApproach: "diagram",
    visualStyle: "isometric-scene",
    briefGuidance:
      "An iceberg: 1 to 3 things everyone sees above the water, 3 to 5 hidden things below it that carry the weight. For posts about invisible effort, root causes, hidden costs or what a result really took.",
    imageDirection:
      "an iceberg cut by a waterline: a small tip with the visible results, a far larger mass below holding the hidden work.",
  },
  {
    id: "venn-matrix",
    strategy: "browser",
    variants: 3,
    paletteFamilies: ["cool", "vivid"],
    label: "Venn Diagram / 2x2 Matrix",
    group: GROUP_DATA,
    genApproach: "diagram",
    visualStyle: "isometric-scene",
    briefGuidance:
      "Either a Venn diagram - 2 or 3 things and what sits where they overlap - or a 2x2 matrix that sorts four kinds of thing on two axes, such as effort and impact. For posts about a sweet spot, a combination of skills, or how to prioritise and choose.",
    imageDirection:
      "overlapping circles with the shared idea in the middle, or a square split into four quadrants by two labelled axes.",
  },
  {
    id: "red-flags",
    strategy: "browser",
    variants: 3,
    paletteFamilies: ["warm", "neutral"],
    label: "Red Flags",
    group: GROUP_DATA,
    genApproach: "diagram",
    visualStyle: "flat-cartoon",
    briefGuidance:
      "3 to 5 warning signs, each a phrase people really say or a sign you can spot, with what it actually means. For posts about bad job descriptions, difficult clients, unhealthy teams, weak vendors or mistakes to spot early.",
    imageDirection:
      "a list of warning signs marked with red flags, each beside its real meaning.",
  },

  // ── Illustration & Sketch ─────────────────────────────────────────────────
  {
    id: "vector-illustration",
    strategy: "gemini",
    paletteFamilies: ["vivid", "warm"],
    label: "Vector Illustration / Flat 2D",
    group: GROUP_ILLUSTRATION,
    genApproach: "designed-infographic",
    visualStyle: "flat-cartoon",
    briefGuidance:
      "A flat vector scene carrying the idea through simple characters and objects, with one headline and few or no labels.",
    imageDirection:
      "flat 2D vector art: solid fills, no gradients and no photographic texture, clean geometric shapes, a tight palette, and generous negative space. Looks drawn in a vector editor, not rendered or photographed.",
  },
  {
    id: "isometric-3d",
    strategy: "gemini",
    paletteFamilies: ["cool", "vivid"],
    label: "3D Isometric / Rendered",
    group: GROUP_ILLUSTRATION,
    genApproach: "designed-infographic",
    visualStyle: "isometric-scene",
    briefGuidance:
      "A small built world on an angled grid - objects, screens and figures arranged as a tidy three-dimensional scene that shows how the pieces sit together.",
    imageDirection:
      "an isometric 3D render on a consistent angled grid: every object shares one projection angle, soft studio lighting, believable materials and clean edges. A miniature diorama of the idea, not a flat drawing.",
  },
  {
    id: "handwritten-sketch",
    strategy: "gemini",
    paletteFamilies: ["warm", "neutral"],
    label: "Handwritten Note / Whiteboard",
    group: GROUP_ILLUSTRATION,
    genApproach: "diagram",
    visualStyle: "hand-drawn-sketch",
    briefGuidance:
      "A whiteboard, notebook page or sticky-note wall where the idea is sketched by hand - a few short hand-lettered phrases and rough arrows, not polished type.",
    imageDirection:
      "a hand-drawn surface: marker on a whiteboard, pen in a notebook, or sticky notes on a wall. Imperfect strokes, slight wobble, hand-lettering that is still perfectly legible and correctly spelled, rough arrows and underlines. Nothing in it should look typeset.",
  },

  {
    id: "sticky-notes",
    strategy: "browser",
    variants: 3,
    paletteFamilies: ["warm", "vivid"],
    label: "Sticky Notes / Index Cards",
    group: GROUP_ILLUSTRATION,
    genApproach: "designed-infographic",
    visualStyle: "hand-drawn-sketch",
    briefGuidance:
      "3 to 5 handwritten sticky notes or index cards under one headline, each note one short thought with an optional explanation. For lessons learned, reminders, a retro, principles or quick tips in a personal voice. Each note must be complete advice on its own and keep the post's meaning: shorten 'Never skip a code review' to 'Always Review Code', not to 'Skip Code Review'.",
    imageDirection:
      "paper notes with handwriting on a board or desk, slightly tilted, one idea per note.",
  },
  {
    id: "starter-pack",
    strategy: "browser",
    variants: 3,
    paletteFamilies: ["warm", "vivid"],
    label: "Starter Pack",
    group: GROUP_ILLUSTRATION,
    genApproach: "designed-infographic",
    visualStyle: "flat-cartoon",
    briefGuidance:
      "A light-hearted starter pack: 4 or 5 objects, habits or phrases everyone in a role or situation will recognise, each with one icon. For relatable posts about a job, a career stage or a type of person - warm, never mocking.",
    imageDirection:
      "a set of recognisable items laid out like a boxed kit, each with a short label.",
  },

  // ── Cards & Product ───────────────────────────────────────────────────────
  {
    id: "quote-card",
    strategy: "browser",
    variants: 3,
    templateVersion: 2,
    paletteFamilies: ["neutral", "warm"],
    label: "Quote / Typography Card",
    group: GROUP_CARD,
    genApproach: "text-card",
    visualStyle: "editorial-article",
    briefGuidance:
      "One short quote or pull-line set LARGE as hero typography with optional attribution; the words are the design, no structure or nodes.",
    imageDirection:
      "a typography card where the type IS the artwork: one short line set very large with confident spacing and real hierarchy, on a clean colour field. Any imagery stays a quiet texture behind the words.",
  },
  {
    id: "social-screenshot",
    strategy: "browser",
    templateVersion: 2,
    paletteFamilies: ["neutral", "cool"],
    label: "Social Media Screenshot",
    group: GROUP_CARD,
    genApproach: "text-card",
    visualStyle: "device-mockup",
    briefGuidance:
      "A believable single social-post card - avatar, handle, body, meta row - reproducing the post's key line verbatim, correctly spelled, never a garbled fake.",
    imageDirection:
      "a convincing screenshot of one social post - X, LinkedIn or a Reddit thread: real UI chrome, an avatar circle, a handle row, a like and reply row, correct corner radii and spacing. It should look captured from a phone, not drawn.",
  },
  {
    id: "chat-mockup",
    strategy: "browser",
    paletteFamilies: ["cool", "neutral"],
    label: "Chat Conversation Mockup",
    group: GROUP_CARD,
    genApproach: "text-card",
    visualStyle: "device-mockup",
    briefGuidance:
      "A short chat exchange (2 to 5 messages) between the author and a role - a recruiter, a client, a manager, a new hire - that lands the post's point in its last message. For posts built on a conversation, a question someone asked, or a reply that changed things.",
    imageDirection:
      "a generic messaging window with alternating speech bubbles under a bold headline: one side neutral, the author's side in the accent colour, no app logo or real person's name.",
  },
  {
    id: "code-snippet",
    strategy: "browser",
    variants: 3,
    paletteFamilies: ["cool", "neutral"],
    label: "Code Snippet / Terminal",
    group: GROUP_CARD,
    genApproach: "text-card",
    visualStyle: "dark-tech-poster",
    briefGuidance:
      "A short, correct code or command snippet in an editor window, with its key line highlighted, under a headline that says what it shows. ONLY for technical posts that are about specific code, a query, a config or a command.",
    imageDirection:
      "a clean code editor or terminal window with a few syntax-coloured lines, one line highlighted, under a bold headline.",
  },
  {
    id: "typography-poster",
    strategy: "browser",
    variants: 3,
    paletteFamilies: ["vivid", "neutral"],
    label: "Typography Poster",
    group: GROUP_CARD,
    genApproach: "text-card",
    visualStyle: "editorial-article",
    briefGuidance:
      "One bold statement of 3 to 9 words set so large it fills the poster, with its key word emphasised. For a strong opinion, a principle or a rallying line - the words are the whole picture.",
    imageDirection:
      "a poster made only of very large type filling the frame, with one word in a contrasting treatment.",
  },
  {
    id: "notes-page",
    strategy: "browser",
    variants: 3,
    paletteFamilies: ["neutral", "natural"],
    label: "Notes / Doc Page",
    group: GROUP_CARD,
    genApproach: "text-card",
    visualStyle: "flat-cartoon",
    briefGuidance:
      "A clean page from a notes app: a title, 3 to 5 points with a line each, and one highlighted takeaway. For frameworks, meeting or book notes, working documents and how-I-do-it posts. A generic notes app, never a real product's name or logo.",
    imageDirection:
      "a tidy digital document page with a title, short list and one highlighted callout.",
  },
  {
    id: "notification-mockup",
    strategy: "browser",
    variants: 3,
    paletteFamilies: ["cool", "vivid"],
    label: "Notifications / Reminders",
    group: GROUP_CARD,
    genApproach: "text-card",
    visualStyle: "flat-cartoon",
    briefGuidance:
      "2 to 4 phone or desktop notifications that tell the story by themselves: the ping that started it, the reminder ignored, the message that changed the day. For posts about interruptions, focus, workload, deadlines or a surprising moment. Generic apps only, never a real one.",
    imageDirection:
      "a small stack of generic app notifications on a phone or desktop screen.",
  },
  {
    id: "audiogram",
    strategy: "browser",
    variants: 3,
    paletteFamilies: ["vivid", "cool"],
    label: "Podcast / Audio Quote",
    group: GROUP_CARD,
    genApproach: "text-card",
    visualStyle: "editorial-article",
    briefGuidance:
      "One spoken line, set large over a sound wave like a podcast quote card, with the topic as its title. For posts with a line worth hearing out loud: an answer in an interview, a talk, something said in a meeting or an honest admission.",
    imageDirection:
      "a large spoken quote over a bold sound wave with a microphone, like a podcast clip card.",
  },
  {
    id: "receipt-mockup",
    strategy: "browser",
    variants: 3,
    paletteFamilies: ["neutral", "warm"],
    label: "Receipt / Bill",
    group: GROUP_CARD,
    genApproach: "text-card",
    visualStyle: "flat-cartoon",
    briefGuidance:
      "A shop receipt or bill for something that is not usually billed: 2 to 5 line items, each with its cost in money, hours or people, and a total. ONLY for posts that state an amount for every item - the price of a meeting, where a week goes, what a bad hire costs. Never invent an amount.",
    imageDirection:
      "a paper receipt with line items, amounts and a bold total.",
  },
  {
    id: "editorial-cover",
    strategy: "browser",
    variants: 3,
    paletteFamilies: ["neutral", "vivid"],
    label: "Magazine / Newspaper Cover",
    group: GROUP_CARD,
    genApproach: "text-card",
    visualStyle: "editorial-article",
    briefGuidance:
      "The cover of an imaginary magazine or the front page of an imaginary newspaper: a masthead named after the topic, one big cover story and 2 to 4 smaller cover lines. For trends, announcements, big opinions and posts with several strong points. Never a real publication's name or look.",
    imageDirection:
      "a magazine cover or newspaper front page with a large masthead, one dominant headline and a few cover lines.",
  },
  {
    id: "annotated-page",
    strategy: "browser",
    variants: 3,
    paletteFamilies: ["neutral", "natural"],
    label: "Annotated Page",
    group: GROUP_CARD,
    genApproach: "text-card",
    visualStyle: "editorial-article",
    briefGuidance:
      "A page of the author's own writing with the key phrases highlighted and short notes in the margin, as if a careful reader had marked it up. For explanations, reviews, lessons and arguments where the exact words matter. Only the post's own text, never a passage from a book or an article.",
    imageDirection:
      "a printed page with a few lines of text, phrases marked in highlighter and handwritten notes in the margin.",
  },
  {
    id: "ui-mockup",
    strategy: "gemini",
    paletteFamilies: ["cool", "neutral"],
    label: "UI Mockup / Dashboard / Device",
    group: GROUP_CARD,
    genApproach: "text-card",
    visualStyle: "device-mockup",
    briefGuidance:
      "A product interface shown in a device frame - a dashboard, an app screen, a tool - with only the labels the post names. Never invent metric names or figures.",
    imageDirection:
      "a clean product interface inside a believable device frame - laptop, monitor or phone: a real layout with a sidebar, cards and controls, correct radii and shadow, screen glow against the surround. Charts inside it are abstract shapes carrying no invented numbers.",
  },
  {
    id: "playbook-cover",
    strategy: "browser",
    variants: 3,
    templateVersion: 2,
    paletteFamilies: ["warm", "neutral"],
    label: "Book / Playbook / Checklist Mockup",
    group: GROUP_CARD,
    genApproach: "text-card",
    visualStyle: "device-mockup",
    briefGuidance:
      "A tangible printed artefact - a book or playbook cover, or a checklist sheet of 3 to 6 short do/verify items with tick marks.",
    imageDirection:
      "a physical printed object staged as a product shot: a book or playbook cover with real spine and page thickness, or a printed checklist sheet lying on a surface. Paper texture, a soft cast shadow and a slight angle so it reads as an object you could pick up.",
  },
  {
    id: "photo-frame",
    strategy: "browser",
    userPhoto: true,
    variants: 3,
    paletteFamilies: ["warm", "neutral"],
    label: "Photo Frame",
    group: GROUP_PHOTO,
    genApproach: "text-card",
    visualStyle: "photoreal-documentary",
    briefGuidance:
      "The author's own photo from the moment the post describes (a team, an event, a workplace), framed with a short caption. The photo is real and already chosen: write only the caption and the facts the post states about it.",
    imageDirection:
      "the author's own uploaded photo in a designed frame with a caption panel. Never generated.",
  },
  {
    id: "event-banner",
    strategy: "browser",
    variants: 3,
    templateVersion: 2,
    paletteFamilies: ["vivid", "cool"],
    label: "Event / Webinar / Announcement",
    group: GROUP_CARD,
    genApproach: "banner",
    visualStyle: "dark-tech-poster",
    briefGuidance:
      "A promo banner for an event, webinar, launch or hiring push: a title, a date or detail line, and one CTA element. Dates and CTAs are load-bearing and must be spelled exactly.",
    imageDirection:
      "a promotional event banner: one confident title locked to the centre of the 1:1 safe area, a supporting detail line, and one clear call-to-action element shaped like a button or ribbon. Celebratory and brand-forward, with the title dominant.",
  },
];

/**
 * The live registry: every definition above with its derived fields filled in.
 * `renderer` is derived from `strategy` rather than written twice, so the two
 * can never disagree; the defaults keep each entry to the decisions that are
 * actually per-style.
 */
export const IMAGE_CATEGORIES: ImageCategory[] = IMAGE_CATEGORY_DEFS.map((def): ImageCategory => ({
  ...def,
  renderer: def.strategy === "gemini" ? "model" : "code",
  templateVersion: def.templateVersion ?? 1,
  variants: def.variants ?? 1,
  canvas: def.canvas ?? SQUARE_CANVAS,
}));

export const IMAGE_CATEGORY_IDS = new Set(IMAGE_CATEGORIES.map((c) => c.id));

export const IMAGE_CATEGORY_GROUPS: { group: string; items: ImageCategory[] }[] = [
  GROUP_PHOTO,
  GROUP_DATA,
  GROUP_ILLUSTRATION,
  GROUP_CARD,
].map((group) => ({ group, items: IMAGE_CATEGORIES.filter((c) => c.group === group) }));

/**
 * Ids this taxonomy used to have, mapped to their nearest replacement.
 *
 * Post.imageStyle is already populated on every generated post, and the ids
 * below are gone from the list above. Without this map clampImageStyle() would
 * coerce every one of those rows to "infographic" - silently rewriting the
 * chosen format of the entire back catalogue, with no error anywhere to notice
 * it by. Keep an entry here for any id ever removed.
 */
const LEGACY_STYLE_MAP: Record<string, string> = {
  "workplace-meme": "meme-humor",
  "storytelling-scene": "photorealistic-photo",
  "behind-the-scenes": "photorealistic-photo",
  "desk-setup": "photorealistic-photo",
  "concept-metaphor": "photorealistic-photo",
  "framework-diagram": "flowchart-framework",
  "timeline-roadmap": "timeline-road",
  "checklist-card": "playbook-cover",
  "myth-vs-fact": "before-after",
  "document-carousel": "infographic",
  "x-screenshot": "social-screenshot",
  "announcement-card": "event-banner",
  "big-stat-hero": "data-chart",
};

/**
 * Labels, normalised, pointing back at their id.
 *
 * The prompt asks for an id, but a model handed a list of "id: description"
 * lines will sometimes answer with the human label instead. Without this,
 * "Meme / Relatable Humor" fails every lookup and the post silently becomes an
 * infographic - the exact failure that is invisible until someone reads the DB.
 */
const LABEL_TO_ID = new Map(
  IMAGE_CATEGORIES.map((c) => [c.label.trim().toLowerCase(), c.id])
);

/** Current id, label, or legacy id mapped forward; else undefined. */
function canonicalId(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined;
  const text = String(raw).trim().toLowerCase();
  const id = text.replace(/\s+/g, "-");
  if (IMAGE_CATEGORY_IDS.has(id)) return id;
  if (LEGACY_STYLE_MAP[id]) return LEGACY_STYLE_MAP[id];
  return LABEL_TO_ID.get(text);
}

export function isImageCategoryId(v: unknown): v is string {
  return typeof v === "string" && IMAGE_CATEGORY_IDS.has(v);
}

/** A style a post may be stored with: any live id except the photo styles, which need the photo. */
export function isStorableImageStyle(v: unknown): v is string {
  return isImageCategoryId(v) && !getImageCategory(v).userPhoto;
}

/**
 * True when a stored value resolves to a real style, false when
 * getImageCategory() would quietly hand back the default instead.
 *
 * Not the same question as isImageCategoryId(): canonicalId() also accepts a
 * legacy alias, a label, and any casing or spacing, so a value can be
 * perfectly good without matching an id character for character. Comparing a
 * stored value against the resolved category's id therefore reports false
 * trouble, which is exactly what this exists to avoid.
 */
export function isResolvableImageStyle(raw: string | null | undefined): boolean {
  return canonicalId(raw) !== undefined;
}

/**
 * The styles satori (lib/render-card.tsx) has a layout for, $0 per image. Every
 * "satori" style, plus the "browser" styles whose stand-in is their own satori
 * layout. The seven "gemini" styles go to the Gemini image model while the AI
 * route is on (routeFor()); a browser style with no layout here (chat-mockup)
 * is drawn by its SATORI_STYLE_FOR style when the browser cannot.
 *
 * Each id maps to its own layout in render-card's Layout():
 *   infographic         -> Infographic (icon tiles)
 *   quote-card          -> QuoteCard (headline-led, text-heavy, few visuals)
 *   data-chart          -> StatHero (one big figure)
 *   flowchart-framework -> Diagram (connected steps)
 *   mind-map            -> Diagram
 *   before-after        -> Comparison (two sides)
 *   playbook-cover      -> Checklist (ticked items)
 *   social-screenshot   -> SocialCard
 *   event-banner        -> Banner
 *
 * CODE_STYLE_FOR maps each model-routed id onto the nearest style above, for
 * the kill switch and for the AI-failure fallback (codeFallbackFor()).
 */
export const CODE_RENDER_STYLE_IDS = [
  "infographic",
  "quote-card",
  "data-chart",
  "flowchart-framework",
  "mind-map",
  "before-after",
  "playbook-cover",
  "social-screenshot",
  "event-banner",
  "photo-frame",
] as const;

/**
 * Styles that need a picture (photos, cartoons, illustration) and so have no
 * honest code layout, mapped to the code style that carries the same post
 * best. Without this they would all fall to render-card's default layout.
 * Keys must be exactly the renderer "model" entries.
 */
const CODE_STYLE_FOR: Record<string, string> = {
  "photorealistic-photo": "quote-card",
  "meme-humor": "quote-card",
  "comic-strip": "quote-card",
  "vector-illustration": "infographic",
  "isometric-3d": "infographic",
  "handwritten-sketch": "flowchart-framework",
  "ui-mockup": "playbook-cover",
};

/**
 * The AI style a code style moves to when a batch must carry one AI image
 * (ensureOneModelStyle). Order is the order posts are given up, and it is a
 * heuristic, not a read of the post. First come the pairs that round-trip: if
 * the AI image fails, the post falls back (CODE_STYLE_FOR) to the very style
 * it was written for. The rest fall back to a nearby layout instead.
 * Left out on purpose: data-chart (a real figure belongs in a real chart),
 * code-snippet and receipt-mockup (exact code and amounts the image model
 * cannot letter), and photo-frame (the author's own picture).
 */
const MODEL_STYLE_FOR: [string, string][] = [
  ["quote-card", "photorealistic-photo"],
  ["playbook-cover", "ui-mockup"],
  ["flowchart-framework", "handwritten-sketch"],
  ["infographic", "vector-illustration"],
  ["typography-poster", "photorealistic-photo"],
  ["editorial-cover", "photorealistic-photo"],
  ["audiogram", "photorealistic-photo"],
  ["event-banner", "photorealistic-photo"],
  ["red-flags", "meme-humor"],
  ["before-after", "comic-strip"],
  ["sticky-notes", "handwritten-sketch"],
  ["notes-page", "handwritten-sketch"],
  ["annotated-page", "handwritten-sketch"],
  ["starter-pack", "vector-illustration"],
  ["social-screenshot", "ui-mockup"],
  ["chat-mockup", "ui-mockup"],
  ["notification-mockup", "ui-mockup"],
  ["iceberg", "vector-illustration"],
  ["venn-matrix", "vector-illustration"],
  ["mind-map", "isometric-3d"],
  ["timeline-road", "isometric-3d"],
];

/**
 * Browser styles with no satori layout of their own, mapped to the satori
 * style that carries the same post when the browser renderer is off or fails.
 * The spec is converted by toSatoriSpec() (lib/image-spec.ts).
 */
const SATORI_STYLE_FOR: Record<string, string> = {
  "chat-mockup": "social-screenshot",
  "timeline-road": "flowchart-framework",
  iceberg: "infographic",
  "sticky-notes": "infographic",
  "code-snippet": "quote-card",
  "typography-poster": "quote-card",
  "venn-matrix": "infographic",
  "red-flags": "infographic",
  "starter-pack": "infographic",
  "notes-page": "infographic",
  "notification-mockup": "infographic",
  audiogram: "quote-card",
  "receipt-mockup": "infographic",
  "editorial-cover": "infographic",
  "annotated-page": "quote-card",
};

/**
 * The registry's rules, checked once when this module loads. Every rule below
 * once failed silently somewhere - a missing default crashed lookups, a model
 * style without a code stand-in fell to the default layout - so a broken edit
 * now fails the build (Next imports this module while building) instead of a
 * user's image. A few dozen comparisons; nothing per request.
 */
function registryProblems(): string[] {
  const problems: string[] = [];
  const ids = IMAGE_CATEGORIES.map((c) => c.id);
  const known = new Set(ids);
  const codeIds = new Set<string>(CODE_RENDER_STYLE_IDS);
  if (known.size !== ids.length) problems.push("duplicate style id");
  for (const c of IMAGE_CATEGORIES) {
    // Persisted in Post.imageStyle and matched by canonicalId(): lower-case words joined by "-".
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(c.id)) problems.push(`style id "${c.id}" is not kebab-case`);
    // Its backup must be able to show the photo, which only its own layout does.
    if (c.userPhoto && (c.strategy !== "browser" || !codeIds.has(c.id))) problems.push(`"${c.id}" frames a user photo, so it must be a browser style with its own satori layout`);
    if (c.userPhoto && c.id === DEFAULT_IMAGE_CATEGORY) problems.push(`"${c.id}" frames a user photo and cannot be the default`);
    if (c.strategy === "satori" && !codeIds.has(c.id)) problems.push(`"${c.id}" is a satori style missing from CODE_RENDER_STYLE_IDS`);
    if (c.strategy === "gemini") {
      if (codeIds.has(c.id)) problems.push(`"${c.id}" is a gemini style listed in CODE_RENDER_STYLE_IDS`);
      if (!codeIds.has(CODE_STYLE_FOR[c.id] ?? "")) problems.push(`"${c.id}" has no code style to fall back on`);
    }
    if (c.strategy === "browser") {
      // Exactly one stand-in: its own satori layout, or a mapped one.
      const own = codeIds.has(c.id);
      const mapped = SATORI_STYLE_FOR[c.id];
      if (own === !!mapped) problems.push(`"${c.id}" needs exactly one satori stand-in (own layout or SATORI_STYLE_FOR)`);
      if (mapped && !codeIds.has(mapped)) problems.push(`"${c.id}" falls back to "${mapped}", which has no satori layout`);
    }
    if (c.templateVersion < 1 || c.variants < 1) problems.push(`"${c.id}": templateVersion and variants start at 1`);
  }
  for (const id of Object.keys(SATORI_STYLE_FOR)) {
    if (getStrategy(id) !== "browser") problems.push(`SATORI_STYLE_FOR maps "${id}", which is not a browser style`);
  }
  for (const id of CODE_RENDER_STYLE_IDS) if (!known.has(id)) problems.push(`CODE_RENDER_STYLE_IDS names unknown "${id}"`);
  for (const id of Object.keys(CODE_STYLE_FOR)) {
    if (getStrategy(id) !== "gemini") problems.push(`CODE_STYLE_FOR maps "${id}", which is not a gemini style`);
  }
  for (const [from, to] of MODEL_STYLE_FOR) {
    if (!known.has(from) || getStrategy(from) === "gemini") problems.push(`MODEL_STYLE_FOR moves "${from}", which is not a code style`);
    if (getStrategy(to) !== "gemini") problems.push(`MODEL_STYLE_FOR moves "${from}" to "${to}", which is not an AI style`);
  }
  for (const [old, to] of Object.entries(LEGACY_STYLE_MAP)) {
    if (known.has(old)) problems.push(`legacy id "${old}" is a live id again`);
    if (!known.has(to)) problems.push(`legacy id "${old}" points at unknown "${to}"`);
  }
  if (!known.has(DEFAULT_IMAGE_CATEGORY)) problems.push(`DEFAULT_IMAGE_CATEGORY "${DEFAULT_IMAGE_CATEGORY}" is not a style`);
  return problems;

  function getStrategy(id: string): RenderStrategy | undefined {
    return IMAGE_CATEGORIES.find((c) => c.id === id)?.strategy;
  }
}

{
  const problems = registryProblems();
  if (problems.length > 0) throw new Error(`Image style registry is invalid: ${problems.join("; ")}`);
}

/**
 * Kill switch for the AI image route. ON by default; IMAGE_AI_ROUTE=off|0|false
 * puts every model-routed style back on its CODE_STYLE_FOR code style (the
 * pre-router behaviour). Also OFF when GOOGLE_AI_API_KEY is missing - a model
 * route that can only fail would just burn the deadline before the fallback.
 *
 * Reads env on each call (two property lookups) so a changed env needs no
 * restart in dev. Server-only in effect: in a client bundle neither variable is
 * inlined, so this answers false there - client code must not decide routing.
 */
export function isAiImageRouteEnabled(): boolean {
  if (typeof process === "undefined" || !process.env) return false;
  if (!process.env.GOOGLE_AI_API_KEY) return false;
  const flag = (process.env.IMAGE_AI_ROUTE ?? "").trim().toLowerCase();
  return !(flag === "off" || flag === "0" || flag === "false");
}

/**
 * Whether "browser" styles may use the image-renderer service. Needs
 * IMAGE_RENDERER_URL (set by compose.yaml on the box; unset on Vercel and in a
 * plain `npm run dev`), and IMAGE_BROWSER_RENDER=off|0|false is the kill
 * switch. Off = every browser style is drawn by its satori stand-in and the
 * styles with no satori layout of their own are not offered. Server-only in
 * effect, like isAiImageRouteEnabled().
 */
export function isBrowserRenderEnabled(): boolean {
  if (typeof process === "undefined" || !process.env) return false;
  if (!(process.env.IMAGE_RENDERER_URL || "").trim()) return false;
  const flag = (process.env.IMAGE_BROWSER_RENDER ?? "").trim().toLowerCase();
  return !(flag === "off" || flag === "0" || flag === "false");
}

/** A style that only the browser can draw: browser strategy, no satori layout of its own. */
function needsBrowser(id: string): boolean {
  return id in SATORI_STYLE_FOR;
}

/**
 * The satori style that draws a category when the browser cannot. A browser
 * style with its own satori layout, and every satori style, is its own.
 */
export function satoriStandInFor(category: ImageCategory): ImageCategory {
  const mapped = SATORI_STYLE_FOR[category.id];
  return mapped ? getImageCategory(mapped) : category;
}

/** Which renderer draws this category right now (kill switch applied). */
export function routeFor(category: ImageCategory): "model" | "code" {
  return category.renderer === "model" && isAiImageRouteEnabled() ? "model" : "code";
}

export function usesCodeRender(category: ImageCategory): boolean {
  return routeFor(category) === "code";
}

/**
 * The code style that stands in for a category when it cannot be drawn by the
 * model - AI route off, or the AI image failed verification / ran out of time.
 * Code-routed categories are their own fallback.
 */
export function codeFallbackFor(category: ImageCategory): ImageCategory {
  const mapped = CODE_STYLE_FOR[category.id];
  if (mapped) return getImageCategory(mapped);
  // A browser-only style with the browser off is written for its satori
  // stand-in from the start, so the spec asks only for what will be drawn.
  return needsBrowser(category.id) && !isBrowserRenderEnabled() ? satoriStandInFor(category) : category;
}

/** Look up a style, mapping legacy ids forward, else the safe default. */
export function getImageCategory(id: string | null | undefined): ImageCategory {
  const canonical = canonicalId(id);
  return (
    IMAGE_CATEGORIES.find((c) => c.id === canonical) ||
    IMAGE_CATEGORIES.find((c) => c.id === DEFAULT_IMAGE_CATEGORY)!
  );
}

/**
 * The style the image pipeline should use. With the AI route on, every style
 * is drawn as itself (model styles by the image model). With it off, a
 * model-routed style moves onto its nearest code style, so old posts stored as
 * "photorealistic-photo" or "meme-humor" still get a fitting layout rather
 * than the default one.
 */
export function resolveImageCategory(id: string | null | undefined): ImageCategory {
  // A photo style without its photo has nothing to draw.
  const found = getImageCategory(id);
  const category = found.userPhoto ? getImageCategory(DEFAULT_IMAGE_CATEGORY) : found;
  return routeFor(category) === "model" ? category : codeFallbackFor(category);
}

/**
 * The style ids the posts model may choose from right now: the gemini styles
 * only with the AI route on, the browser-only styles only with the browser
 * renderer on, everything else always. Single source for the taxonomy block,
 * the prompt's id list and clampImageStyle().
 */
export function offeredImageStyleIds(): string[] {
  const ai = isAiImageRouteEnabled();
  const browser = isBrowserRenderEnabled();
  return IMAGE_CATEGORIES.filter((c) => !c.userPhoto && (c.strategy === "gemini" ? ai : needsBrowser(c.id) ? browser : true)).map((c) => c.id);
}

/**
 * Normalise a model-supplied value to a valid, currently offered style id,
 * else the default. With the AI route off, model styles are stored as their
 * code style so a post is only ever stored with a style we can draw.
 */
export function clampImageStyle(raw: unknown): string {
  const found = canonicalId(raw as string) ?? DEFAULT_IMAGE_CATEGORY;
  const id = getImageCategory(found).userPhoto ? DEFAULT_IMAGE_CATEGORY : found;
  if (!isAiImageRouteEnabled() && CODE_STYLE_FOR[id]) return CODE_STYLE_FOR[id];
  if (!isBrowserRenderEnabled() && SATORI_STYLE_FOR[id]) return SATORI_STYLE_FOR[id];
  return id;
}

export function getImageCategoryLabel(id: string | null | undefined): string {
  return getImageCategory(id).label;
}

/** Badge classes keyed on the group (do NOT reuse getPostTypeColor). */
export function getImageCategoryColor(id: string | null | undefined): string {
  const group = getImageCategory(id).group;
  if (group === GROUP_PHOTO)
    return "bg-pink-100 text-pink-700 dark:bg-pink-900/30 dark:text-pink-300";
  if (group === GROUP_CARD)
    return "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300";
  if (group === GROUP_ILLUSTRATION)
    return "bg-violet-100 text-violet-700 dark:bg-violet-900/30 dark:text-violet-300";
  return "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300";
}

/**
 * A batch's image styles with at least one drawn by the image model, when the
 * AI route is on. The posts prompt asks for one; this is the backstop for a
 * batch where the model chose none. With 7 AI styles among 31, a five-post
 * batch with no AI image was common (owner's report, 22 Dec 2026). One post
 * moves to the AI style nearest its own, picked by MODEL_STYLE_FOR order.
 * Returns the input unchanged when the route is off or a post already has one.
 */
export function ensureOneModelStyle(styles: string[]): string[] {
  if (styles.length === 0 || !isAiImageRouteEnabled()) return styles;
  if (styles.some((id) => routeFor(getImageCategory(id)) === "model")) return styles;
  for (const [from, to] of MODEL_STYLE_FOR) {
    const i = styles.indexOf(from);
    if (i === -1) continue;
    const out = styles.slice();
    out[i] = to;
    return out;
  }
  return styles;
}

/** One line for the posts prompt: the batch must carry one AI-drawn style. */
export function modelStyleRequirement(postCount: number): string {
  if (postCount < 1 || !isAiImageRouteEnabled()) return "";
  const ids = offeredImageStyleIds().filter((id) => routeFor(getImageCategory(id)) === "model");
  if (ids.length === 0) return "";
  return `At least ONE of the ${postCount} posts must use one of these illustrated or photographic styles: ${ids.join(", ")}. Give it to the post whose content suits a drawn scene best.`;
}

/**
 * Grouped "- id: guidance" block injected into the posts prompt so flash can
 * choose. Offers exactly offeredImageStyleIds() (AI route and browser renderer
 * applied).
 */
export function imageStyleTaxonomyBlock(): string {
  const offered = new Set(offeredImageStyleIds());
  return IMAGE_CATEGORY_GROUPS.map(({ group, items }) => ({
    group,
    items: items.filter((c) => offered.has(c.id)),
  }))
    .filter(({ items }) => items.length > 0)
    .map(({ group, items }) => {
      const lines = items.map((c) => `- ${c.id}: ${c.briefGuidance}`).join("\n");
      return `${group}:\n${lines}`;
    })
    .join("\n\n");
}
