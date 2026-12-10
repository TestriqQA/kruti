/**
 * JSON schemas for every TEXT_MODEL call whose answer the code parses as JSON.
 *
 * Sent as `responseJsonSchema` through generateStructuredJson (lib/gemini.ts), so
 * the API guarantees well-formed JSON in this shape. Before this, each route
 * asked for JSON in prose and parsed free text; a stray quote or a raw newline in
 * a post body was a 500. The prompts in lib/prompts.ts still describe the same
 * shape in words - schema + prompt together is deliberate: the schema fixes the
 * SYNTAX, the prompt explains what each field should SAY.
 *
 * Each schema mirrors exactly what its caller reads, no more. Add a field here
 * only together with the prompt text that asks for it and the code that reads it.
 * `maxLength`/`maxItems` are not used: they are hints the API does not enforce,
 * and every caller already clamps after parse.
 */

const str = { type: "string" } as const;
const strList = { type: "array", items: str } as const;

/**
 * A multi-paragraph text field. The description is NOT decoration: in JSON-schema
 * mode the model was measured writing every post body as one unbroken paragraph
 * (5/5 posts, 1 line each) where the free-text call gave 7-13 lines, because it
 * read "single-line plain text" (the old JSON-escaping rule) literally. The API
 * escapes newlines for us now, so the field must ask for them. With this plus the
 * matching line in buildPostsPrompt: 20/20 posts multi-line (9-15 lines).
 */
const paragraphs = {
  type: "string",
  description:
    "Laid out as it should be read: short paragraphs separated by a blank line, each numbered point on its own line.",
} as const;

/**
 * The batch post body: `paragraphs` plus a length/depth target. Schema mode alone
 * was measured writing thinner posts than the old free-text call (~750 vs ~874
 * chars per body, numbered points as bare one-liners); the matching line in
 * buildPostsPrompt asks for the same depth. Batch only: single-post regenerate and
 * variants keep `paragraphs` and their own prompts' length rules.
 */
const postBody = {
  type: "string",
  description:
    "Laid out as it should be read: short paragraphs separated by a blank line, each numbered point on its own line. Developed in depth, not summarised: each point explained in 1-2 sentences, 900-1200 characters in total, never over 1300.",
} as const;

function obj(properties: Record<string, object>): object {
  return { type: "object", properties, required: Object.keys(properties) };
}

/** A string that must be one of `values` (or "" when `allowEmpty`). */
function oneOf(values: readonly string[], allowEmpty = false): object {
  return { type: "string", enum: allowEmpty ? ["", ...values] : [...values] };
}

// ─── Strategy: buildStrategyPrompt → lib/generation/strategy.ts ───────────────

/** postMix is keyed by the user's allowed post types, exactly as the prompt lists them. */
export function strategyResponseSchema(allowedTypes: string[]): object {
  return obj({
    weekTheme: str,
    weekFocus: str,
    pillars: {
      type: "array",
      items: obj({ name: str, description: str, percentage: { type: "number" } }),
    },
    audience: obj({ primaryAudience: str, painPoints: strList, desiredOutcomes: strList }),
    tone: obj({ voice: str, style: str, avoid: strList }),
    postTypes: { type: "array", items: oneOf(allowedTypes) },
    postMix: obj(Object.fromEntries(allowedTypes.map((t) => [t, { type: "number" }]))),
    weeklyGoal: str,
    callToAction: str,
  });
}

// ─── Posts batch: buildPostsPrompt → lib/generation/posts.ts ──────────────────

/**
 * postType and imageStyle are enums of exactly what the prompt offers; the caller
 * still coerces both after parse (allowedTypes check, clampImageStyle).
 */
export function postsResponseSchema(allowedTypes: string[], imageStyleIds: string[]): object {
  return {
    type: "array",
    items: obj({
      title: str,
      body: postBody,
      hashtags: strList,
      postType: oneOf(allowedTypes),
      imageStyle: oneOf(imageStyleIds),
      imagePrompt: str,
      bestTimeToPost: str,
      callToAction: str,
    }),
  };
}

// ─── One post: buildSinglePostPrompt (regenerate) + buildVariantPostPrompt ────

export const SINGLE_POST_SCHEMA = obj({
  title: str,
  body: paragraphs,
  hashtags: strList,
  imagePrompt: str,
});

// ─── Repurpose: buildRepurposePrompt, one shape per target format ────────────
// Keys are REPURPOSE_FORMAT_NAMES (lib/prompts.ts); each mirrors that format's
// `jsonShape` text.

const REPURPOSE_SCHEMAS: Record<string, object> = {
  "twitter-thread": obj({ tweets: strList }),
  // Same failure as `paragraphs`: with a bare string the model was measured
  // writing the whole article on ONE line with "## " headings inline (1 of 2
  // runs), which renders as a wall of text with literal hashes.
  "blog-post": obj({
    title: str,
    content: {
      type: "string",
      description:
        "Markdown article: each ## heading on its own line, paragraphs separated by a blank line.",
    },
  }),
  "email-newsletter": obj({ subjectLine: str, previewText: str, body: str, cta: str }),
};

export function repurposeResponseSchema(format: string): object {
  const schema = REPURPOSE_SCHEMAS[format];
  // Fail loudly: a new format in lib/prompts.ts without a schema here would
  // otherwise be parsed against nothing.
  if (!schema) throw new Error(`No repurpose schema for format: ${format}`);
  return schema;
}

// ─── Newsletter: buildNewsletterPrompt → web + mobile newsletter routes ──────

export const NEWSLETTER_SCHEMA = obj({
  title: str,
  subject: str,
  intro: obj({ hook: str, preview: str }),
  sections: { type: "array", items: obj({ heading: str, content: str, keyTakeaway: str }) },
  featuredInsight: obj({ quote: str, context: str }),
  cta: obj({ heading: str, text: str, action: str }),
  signoff: str,
});

// ─── Profile suggest: lib/profile-suggest.ts ─────────────────────────────────

/**
 * The constrained fields are enums of the canonical lists, with "" allowed because
 * the prompt's first rule is "leave it empty when the paste does not support it".
 * suggestProfile still re-matches every value against the lists after parse.
 */
export function profileSuggestSchema(lists: {
  industries: readonly string[];
  positioning: readonly string[];
  tones: readonly string[];
  contentGoals: readonly string[];
  contentStyles: readonly string[];
}): object {
  return obj({
    headline: str,
    industry: oneOf(lists.industries, true),
    summary: str,
    skills: strList,
    positioning: oneOf(lists.positioning, true),
    tone: oneOf(lists.tones, true),
    contentGoals: { type: "array", items: oneOf(lists.contentGoals) },
    contentStyles: { type: "array", items: oneOf(lists.contentStyles) },
    audienceWho: str,
    audiencePain: str,
    audienceOutcome: str,
    targetAudience: str,
  });
}
