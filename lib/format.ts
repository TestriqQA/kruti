// Utilities to clean & format AI-generated post content for LinkedIn.
// LinkedIn renders plain text only - markdown markers like ** or __ show up
// literally, so they are stripped. List items get one blank line between them.

/** Strip markdown emphasis / heading / inline-code markers. */
export function stripMarkdown(input: string): string {
  return input
    .replace(/\*\*\*([\s\S]*?)\*\*\*/g, "$1") // ***bold italic***
    .replace(/\*\*([\s\S]*?)\*\*/g, "$1") // **bold**
    .replace(/__([\s\S]*?)__/g, "$1") // __bold__
    .replace(/`{1,3}([^`]+?)`{1,3}/g, "$1") // `code`
    .replace(/^\s{0,3}#{1,6}\s+/gm, "") // ## heading
    .replace(/[\u2014\u2013\u2015]/g, "-"); // em / en / bar (long) dashes -> a normal hyphen
}

/** Clean a single-line value such as the hook/title (no list handling). */
export function cleanInline(input: string | null | undefined): string {
  if (!input) return "";
  return stripMarkdown(input)
    .replace(/\*/g, "") // stray asterisks
    .replace(/\s+/g, " ") // collapse newlines/whitespace to single spaces
    .trim();
}

/**
 * Longest generated title we keep. Every post prompt asks for "max 150 chars"
 * (buildPostsPrompt, buildSinglePostPrompt, buildVariantPostPrompt), but the
 * JSON schema cannot enforce a length (the API ignores maxLength), so an
 * over-long hook used to reach the DB and LinkedIn as-is. Change the prompts
 * with this.
 */
export const MAX_POST_TITLE_CHARS = 150;

/**
 * cleanInline + clamp for a MODEL-written title. Cuts at the last word
 * boundary before the limit and drops whatever dangling separator the cut
 * leaves ("...growth, and" -> "...growth"), so the hook still reads as a
 * sentence. No ellipsis: the title is the post's published opening line.
 *
 * Generated titles only. A title the user types in the editor is theirs and
 * is saved as typed - the web editor has no title limit either.
 */
export function cleanGeneratedTitle(input: string | null | undefined): string {
  const title = cleanInline(input);
  if (title.length <= MAX_POST_TITLE_CHARS) return title;

  // slice() counts UTF-16 units, so a hard cut can split an emoji's surrogate
  // pair and leave half a character at the end; drop that half.
  const cut = title.slice(0, MAX_POST_TITLE_CHARS).replace(/[\uD800-\uDBFF]$/, "");
  const lastSpace = cut.lastIndexOf(" ");
  // A single huge "word" (a URL, a run of characters) has no usable boundary;
  // a hard cut beats keeping only its first few characters.
  const atWord = lastSpace >= MAX_POST_TITLE_CHARS * 0.6 ? cut.slice(0, lastSpace) : cut;
  // Trailing separators, open brackets/quotes and joining words a cut leaves,
  // in either order ("growth, and" / "growth and,").
  const separators = /[\s,;:\-–—/&([{"'‘“]+$/;
  const joiners = /(?:\s+(?:and|or|but|the|a|an|of|to|for|with|in|on|at|by))+$/i;
  const trimmed = atWord.replace(separators, "").replace(joiners, "").replace(separators, "");
  // Never return nothing for a title that had content.
  return trimmed || cut.trim();
}

// Matches a bullet ("- ", "• ", "* ") or numbered ("1. ", "2) ") list item.
const LIST_RE = /^(\s*)(\d+[.)]|[-•*])\s+(.*)$/;

/**
 * Clean + format a post body for LinkedIn:
 * - removes markdown emphasis (**, __, ##, `, stray *)
 * - normalizes bullet markers to "•" (keeps numbered markers) and inserts ONE
 *   blank line beneath every list item
 * - preserves the user's intentional blank lines (up to two in a row), only
 *   collapsing runaway gaps of three or more blank lines
 */
export function formatPostBody(input: string | null | undefined): string {
  if (!input) return "";
  const lines = stripMarkdown(input).replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(LIST_RE);
    if (m) {
      const indent = m[1];
      const marker = /^\d/.test(m[2]) ? m[2] : "•"; // keep numbers, normalize bullets
      const content = m[3].replace(/\*/g, "").trim();
      out.push(`${indent}${marker} ${content}`);
      // one blank line under each list item (unless the next line is already blank)
      const next = lines[i + 1];
      if (next !== undefined && next.trim() !== "") out.push("");
    } else {
      out.push(lines[i].replace(/\*/g, ""));
    }
  }

  return out
    .join("\n")
    .replace(/\n{4,}/g, "\n\n\n") // keep up to two blank lines; cap only runaway gaps
    .trim();
}
