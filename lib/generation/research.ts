import { generateGroundedTextWithSources, generateText, type CallLimits } from "@/lib/gemini";
import {
  appendResearchSources,
  buildResearchBriefPrompt,
  buildResearchQueries,
  buildResearchSearchPrompt,
} from "@/lib/prompts";

/**
 * The research step before a posts batch is written: search the live web, then
 * distil what came back into the fact-pack buildPostsPrompt reads.
 *
 * Two calls, not one - see the note above buildResearchQueries in lib/prompts.ts
 * for the measurements. In short: a single prompt that also described the brief
 * made the model skip the search tool and answer from memory.
 *
 * Throws on API failure; the caller degrades to writing without a brief.
 */

export interface ResearchResult {
  /** The fact-pack for the writer, with the searched sites appended. */
  brief: string;
  /** Google searches actually run. 0 = the brief is from model memory, not the web. */
  searches: number;
  queries: string[];
  /** Site names (domains) the findings were grounded in. */
  sourceNames: string[];
  /** Both prompts, for the preview tools. */
  prompts: { search: string; brief: string };
}

// One retry when the model answers without searching. A no-search answer bills no
// grounding queries, so the retry costs only a few hundred tokens and ~5s.
const SEARCH_ATTEMPTS = 2;
// Caps the sources line appended to the brief (it is for attribution, not reading).
const MAX_SOURCE_NAMES = 10;

// A retry is only worth starting with at least this much of the budget left: a
// search call was measured at ~5-10s, and a retry that gets cut off wastes the
// first answer too (the whole step throws on timeout).
const MIN_RETRY_BUDGET_MS = 10_000;

/**
 * `limits.timeoutMs` is the budget for the WHOLE step (every call together), not
 * per call; `limits.signal` is the request's signal. When either fires, the call
 * in flight is aborted and this throws - the caller writes without a brief.
 */
export async function runResearch(
  input: {
    weekTheme: string;
    weekFocus: string;
    pillars: object[];
    industry: string;
    targetAudience: string;
    today?: string;
  },
  limits: CallLimits = {}
): Promise<ResearchResult> {
  const today = input.today ?? new Date().toISOString().slice(0, 10);
  const queries = buildResearchQueries(input.weekTheme, input.weekFocus, input.pillars, input.industry, today);
  const searchPrompt = buildResearchSearchPrompt(queries, today);

  // One deadline shared by every call below, so the step as a whole stays in budget.
  const startedAt = Date.now();
  const deadline = limits.timeoutMs && limits.timeoutMs > 0 ? startedAt + limits.timeoutMs : undefined;
  const signals = [limits.signal, deadline ? AbortSignal.timeout(limits.timeoutMs!) : undefined].filter(
    (s): s is AbortSignal => !!s
  );
  const callLimits: CallLimits = {
    signal: signals.length === 0 ? undefined : signals.length === 1 ? signals[0] : AbortSignal.any(signals),
  };
  const timeLeft = () => (deadline ? deadline - Date.now() : Infinity);

  let found = await generateGroundedTextWithSources(searchPrompt, callLimits);
  for (
    let attempt = 1;
    attempt < SEARCH_ATTEMPTS && found.searchQueries.length === 0 && timeLeft() >= MIN_RETRY_BUDGET_MS;
    attempt++
  ) {
    console.warn("[research] model answered without searching, retrying once");
    found = await generateGroundedTextWithSources(searchPrompt, callLimits);
  }
  if (found.searchQueries.length === 0) {
    console.warn("[research] no web search ran - brief is from model memory");
  }

  const sourceNames = Array.from(
    new Set(found.sources.map((s) => s.title).filter(Boolean))
  ).slice(0, MAX_SOURCE_NAMES);

  const briefPrompt = buildResearchBriefPrompt(
    found.text,
    sourceNames,
    input.weekTheme,
    input.weekFocus,
    input.pillars,
    input.industry,
    input.targetAudience,
    today
  );
  const brief = found.text.trim() ? await generateText(briefPrompt, callLimits) : "";

  return {
    brief: appendResearchSources(brief, sourceNames),
    searches: found.searchQueries.length,
    queries: found.searchQueries,
    sourceNames,
    prompts: { search: searchPrompt, brief: briefPrompt },
  };
}
