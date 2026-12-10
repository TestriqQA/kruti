import { GoogleGenAI } from "@google/genai";

// ONE lazy client for every text and JSON call. Lazy so a missing key or cold import
// does not pay construction cost per request, and shared so every caller reuses the
// same underlying HTTP agent. (The legacy @google/generative-ai SDK is gone: keeping
// two SDKs meant two model defaults that drifted apart.)
let _genai: GoogleGenAI | null = null;
function getGenAIClient(): GoogleGenAI {
  if (!_genai) {
    _genai = new GoogleGenAI({ apiKey: process.env.GOOGLE_AI_API_KEY! });
  }
  return _genai;
}

// Every text call (strategy, posts, research, variants, repurpose, newsletter,
// profile suggest). gemini-2.5-flash was shut down on 1 Dec 2026 and the API was
// silently routing it here anyway (response modelVersion said gemini-3.5-flash-lite),
// so naming it makes the model we pay for the model in the code.
// $0.30 in / $2.50 out per 1M (lib/pricing.ts). Thinking defaults to minimal on this
// model: do NOT send thinkingBudget/thinkingLevel - the default is what was measured.
export const TEXT_MODEL = "gemini-3.5-flash-lite";

/**
 * Optional cancellation for any call: the caller's signal (a cancelled request, a
 * pipeline deadline) and/or a per-call timeout. Either one aborts the HTTP request.
 */
export interface CallLimits {
  signal?: AbortSignal;
  timeoutMs?: number;
}

/** Merge `signal` and `timeoutMs` into one signal; undefined when neither is set. */
function limitSignal(limits: CallLimits = {}): AbortSignal | undefined {
  const signals: AbortSignal[] = [];
  if (limits.signal) signals.push(limits.signal);
  if (limits.timeoutMs && limits.timeoutMs > 0) signals.push(AbortSignal.timeout(limits.timeoutMs));
  return signals.length === 0 ? undefined : signals.length === 1 ? signals[0] : AbortSignal.any(signals);
}

/**
 * Free-text generation. `temperature` undefined = the model's default, which is what
 * every no-config caller got from the legacy SDK.
 */
async function generateTextRaw(
  prompt: string,
  temperature?: number,
  limits: CallLimits = {}
): Promise<string> {
  const abortSignal = limitSignal(limits);
  if (abortSignal?.aborted) throw new Error("Text call aborted before start");
  const config = {
    ...(temperature === undefined ? {} : { temperature }),
    ...(abortSignal ? { abortSignal } : {}),
  };
  const response = await getGenAIClient().models.generateContent({
    model: TEXT_MODEL,
    contents: prompt,
    config: Object.keys(config).length === 0 ? undefined : config,
  });
  return response.text ?? "";
}

export async function generateText(prompt: string, limits: CallLimits = {}): Promise<string> {
  return generateTextRaw(prompt, undefined, limits);
}

export async function generateTextWithConfig(
  prompt: string,
  config: { temperature?: number } = {}
): Promise<string> {
  return generateTextRaw(prompt, config.temperature ?? 1.0);
}

/**
 * "Pro" text for the legacy scene brief. The gemini-2.5-pro chain it used to walk is
 * dead (the API reroutes 2.5-pro to another model), so this is TEXT_MODEL now. The
 * signature and the `{ text, model }` return stay so the caller keeps logging which
 * model answered.
 */
export async function generateProText(
  prompt: string,
  generationConfig?: { temperature?: number; topP?: number }
): Promise<{ text: string; model: string }> {
  const response = await getGenAIClient().models.generateContent({
    model: TEXT_MODEL,
    contents: prompt,
    config: generationConfig,
  });
  const text = response.text ?? "";
  if (!text.trim()) throw new Error(`Pro text generation returned no text (${TEXT_MODEL})`);
  return { text, model: TEXT_MODEL };
}

export function parseJSON<T>(text: string): T {
  // Strip markdown code fences if present
  const cleaned = text
    .replace(/^```json\n?/, "")
    .replace(/^```\n?/, "")
    .replace(/\n?```$/, "")
    .trim();
  return JSON.parse(cleaned) as T;
}

export interface GroundingSource {
  title: string;
  uri: string;
}

export interface GroundedTextResult {
  text: string;
  /** The Google searches the model actually ran. [] = it answered from memory. */
  searchQueries: string[];
  /** Pages the answer was grounded in, deduped by uri, in the model's order. */
  sources: GroundingSource[];
}

/**
 * Generate text grounded in live Google Search results (Gemini grounding tool), and
 * report whether a search actually happened. The tool is only an OFFER: the model
 * decides per call whether to search, and on a long instruction-heavy prompt it was
 * measured answering from memory with zero queries. Callers log/emit
 * `searchQueries.length` so a silent no-search run is visible, not assumed.
 *
 * Billing: grounded prompts cost per search query run (lib/pricing.ts), not per call.
 * Returns FREE-FORM text (not JSON) - do NOT pass it to parseJSON.
 */
export async function generateGroundedTextWithSources(
  prompt: string,
  limits: CallLimits = {}
): Promise<GroundedTextResult> {
  const abortSignal = limitSignal(limits);
  if (abortSignal?.aborted) throw new Error("Grounded call aborted before start");
  const response = await getGenAIClient().models.generateContent({
    model: TEXT_MODEL,
    contents: prompt,
    config: { tools: [{ googleSearch: {} }], ...(abortSignal ? { abortSignal } : {}) },
  });
  const meta = response.candidates?.[0]?.groundingMetadata;
  const seen = new Set<string>();
  const sources: GroundingSource[] = [];
  for (const chunk of meta?.groundingChunks ?? []) {
    const uri = chunk.web?.uri;
    if (!uri || seen.has(uri)) continue;
    seen.add(uri);
    sources.push({ title: (chunk.web?.title ?? "").trim(), uri });
  }
  return {
    text: response.text ?? "",
    searchQueries: (meta?.webSearchQueries ?? []).filter((q) => q.trim()),
    sources,
  };
}

/**
 * Text-only form of generateGroundedTextWithSources, kept for callers that only want
 * the brief. Callers should wrap this in try/catch and degrade gracefully.
 */
export async function generateGroundedText(prompt: string, limits: CallLimits = {}): Promise<string> {
  return (await generateGroundedTextWithSources(prompt, limits)).text;
}

// Image-spec / carousel-plan model. Flash-Lite in JSON-schema mode is cheap ($0.10 in /
// $0.40 out per 1M) and, with a large thinking budget, plans layouts as well as Flash did.
// NOTE: this model REJECTS `thinkingLevel` with a 400 - only `thinkingBudget` works.
// Deliberately NOT TEXT_MODEL: the image spec was tuned on this model and budget.
export const BRIEF_MODEL = "gemini-2.5-flash-lite";
// Upper bound, not a target: measured runs think ~3.7k tokens (7-21s end to end).
export const BRIEF_THINKING_BUDGET = 24576;

export interface StructuredJsonUsage {
  input: number;
  output: number;
  thinking: number;
}

/**
 * The model answered, but not with a usable JSON object (empty text, invalid JSON, or
 * a non-object). A separate class so a route can tell "the model misbehaved" (worth a
 * retry, 502) from "the API call failed" (500).
 */
export class StructuredJsonError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StructuredJsonError";
  }
}

/**
 * One structured-output call: the model must answer with JSON matching `schema`
 * (a plain JSON Schema object, sent as `responseJsonSchema`). Returns the parsed
 * object plus token usage for cost logging.
 *
 * Defaults are TEXT_MODEL with no thinkingConfig and the model's own temperature,
 * i.e. exactly what a plain text call gets. The image spec overrides all three
 * (BRIEF_MODEL + BRIEF_THINKING_BUDGET); TEXT_MODEL must NOT be sent a thinking
 * budget, which is why an omitted budget sends no thinkingConfig at all.
 *
 * Throws on API error, abort/timeout, and StructuredJsonError on empty text or
 * unparseable JSON - callers own the fallback, so a silent `{}` here would hide real
 * failures. Schema `maxLength`/`maxItems` are hints to the model, NOT enforced by
 * the API: callers must still clamp every field after parse.
 */
export async function generateStructuredJson<T>(
  prompt: string,
  schema: object,
  opts: {
    temperature?: number;
    thinkingBudget?: number;
    model?: string;
    signal?: AbortSignal;
    timeoutMs?: number;
  } = {}
): Promise<{ data: T; usage: StructuredJsonUsage }> {
  const client = getGenAIClient();

  // Merge the caller's signal (pipeline deadline) with an optional per-call timeout
  // so either one cancels the HTTP request instead of letting it run past maxDuration.
  const abortSignal = limitSignal(opts);
  if (abortSignal?.aborted) throw new Error("Structured JSON call aborted before start");

  const response = await client.models.generateContent({
    model: opts.model ?? TEXT_MODEL,
    contents: prompt,
    config: {
      responseMimeType: "application/json",
      responseJsonSchema: schema,
      ...(opts.temperature !== undefined ? { temperature: opts.temperature } : {}),
      ...(opts.thinkingBudget !== undefined
        ? { thinkingConfig: { thinkingBudget: opts.thinkingBudget } }
        : {}),
      abortSignal,
    },
  });

  const meta = response.usageMetadata;
  const usage: StructuredJsonUsage = {
    input: meta?.promptTokenCount ?? 0,
    output: meta?.candidatesTokenCount ?? 0,
    thinking: meta?.thoughtsTokenCount ?? 0,
  };

  const text = (response.text ?? "").trim();
  if (!text) {
    const reason = response.candidates?.[0]?.finishReason ?? "unknown";
    throw new StructuredJsonError(`Structured JSON call returned empty text (finishReason: ${reason})`);
  }
  let data: T;
  try {
    // parseJSON tolerates a stray code fence, which JSON mode should not emit but
    // costs nothing to accept.
    data = parseJSON<T>(text);
  } catch {
    throw new StructuredJsonError(`Structured JSON call returned invalid JSON (${text.length} chars)`);
  }
  if (data === null || typeof data !== "object") {
    throw new StructuredJsonError("Structured JSON call returned a non-object value");
  }
  return { data, usage };
}
