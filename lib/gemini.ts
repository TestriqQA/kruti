import { GoogleGenerativeAI } from "@google/generative-ai";
import { GoogleGenAI } from "@google/genai";

const genAI = new GoogleGenerativeAI(process.env.GOOGLE_AI_API_KEY!);

// ONE lazy client for the newer unified SDK (grounding, pro text, structured JSON).
// Lazy so a missing key or cold import does not pay construction cost per request,
// and shared so every caller reuses the same underlying HTTP agent.
let _genai: GoogleGenAI | null = null;
function getGenAIClient(): GoogleGenAI {
  if (!_genai) {
    _genai = new GoogleGenAI({ apiKey: process.env.GOOGLE_AI_API_KEY! });
  }
  return _genai;
}

export function getGeminiModel(modelName = "gemini-2.5-flash") {
  return genAI.getGenerativeModel({ model: modelName });
}

export async function generateText(prompt: string): Promise<string> {
  const model = getGeminiModel();
  const result = await model.generateContent(prompt);
  return result.response.text();
}

export async function generateTextWithConfig(
  prompt: string,
  config: { temperature?: number } = {}
): Promise<string> {
  const model = getGeminiModel();
  const result = await model.generateContent({
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    generationConfig: { temperature: config.temperature ?? 1.0 },
  });
  return result.response.text();
}

// Pro-tier text model for higher-quality structured planning (e.g. the carousel
// packet plan). We use Gemini 2.5 Pro - a genuinely capable, reliably-available pro
// model - and fall back to flash. We deliberately avoid gemini-3-pro-* here: it may
// not be enabled on the key, and each miss adds a wasted round-trip that slows the
// carousel down. Add it back to the front of this list once confirmed available.
const PRO_TEXT_MODELS = ["gemini-2.5-pro"];
const PRO_TEXT_FALLBACK = "gemini-2.5-flash";

/**
 * Generate text with a pro-tier model, falling through the list and finally to
 * gemini-2.5-flash. Returns the text AND which model actually produced it (so the
 * caller can surface it). Throws only if every model, including the flash fallback,
 * fails.
 */
export async function generateProText(
  prompt: string,
  generationConfig?: { temperature?: number; topP?: number }
): Promise<{ text: string; model: string }> {
  const client = getGenAIClient();
  let lastErr: Error | null = null;
  for (const model of [...PRO_TEXT_MODELS, PRO_TEXT_FALLBACK]) {
    try {
      const response = await client.models.generateContent({ model, contents: prompt, config: generationConfig });
      const text = response.text ?? "";
      if (text.trim()) return { text, model };
      console.warn(`[ProText] ${model} returned empty text, trying next model`);
    } catch (err) {
      lastErr = err as Error;
      console.error(`[ProText] ${model} failed:`, (err as Error).message);
    }
  }
  throw lastErr ?? new Error("Pro text generation returned no text from any model");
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

/**
 * Generate text grounded in live Google Search results (Gemini grounding tool).
 * Used for the research step before writing posts so content is based on real,
 * current information. Returns FREE-FORM text (not JSON) - do NOT pass it to
 * parseJSON. Callers should wrap this in try/catch and degrade gracefully.
 */
export async function generateGroundedText(prompt: string): Promise<string> {
  const ai = getGenAIClient();
  const response = await ai.models.generateContent({
    model: "gemini-2.5-flash",
    contents: prompt,
    config: { tools: [{ googleSearch: {} }] },
  });
  return response.text ?? "";
}

// Image-spec / carousel-plan model. Flash-Lite in JSON-schema mode is cheap ($0.10 in /
// $0.40 out per 1M) and, with a large thinking budget, plans layouts as well as Flash did.
// NOTE: this model REJECTS `thinkingLevel` with a 400 - only `thinkingBudget` works.
export const BRIEF_MODEL = "gemini-2.5-flash-lite";
// Upper bound, not a target: measured runs think ~3.7k tokens (7-21s end to end).
export const BRIEF_THINKING_BUDGET = 24576;

export interface StructuredJsonUsage {
  input: number;
  output: number;
  thinking: number;
}

/**
 * One structured-output call: the model must answer with JSON matching `schema`
 * (a plain JSON Schema object, sent as `responseJsonSchema`). Returns the parsed
 * object plus token usage for cost logging.
 *
 * Throws on API error, abort/timeout, empty text or unparseable JSON - callers own
 * the fallback (degraded spec), so a silent `{}` here would hide real failures.
 * Schema `maxLength`/`maxItems` are hints to the model, NOT enforced by the API:
 * callers must still clamp every field after parse.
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
  const signals: AbortSignal[] = [];
  if (opts.signal) signals.push(opts.signal);
  if (opts.timeoutMs && opts.timeoutMs > 0) signals.push(AbortSignal.timeout(opts.timeoutMs));
  const abortSignal =
    signals.length === 0 ? undefined : signals.length === 1 ? signals[0] : AbortSignal.any(signals);
  if (abortSignal?.aborted) throw new Error("Structured JSON call aborted before start");

  const response = await client.models.generateContent({
    model: opts.model ?? BRIEF_MODEL,
    contents: prompt,
    config: {
      responseMimeType: "application/json",
      responseJsonSchema: schema,
      temperature: opts.temperature ?? 0.7,
      thinkingConfig: { thinkingBudget: opts.thinkingBudget ?? BRIEF_THINKING_BUDGET },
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
    throw new Error(`Structured JSON call returned empty text (finishReason: ${reason})`);
  }
  let data: T;
  try {
    // parseJSON tolerates a stray code fence, which JSON mode should not emit but
    // costs nothing to accept.
    data = parseJSON<T>(text);
  } catch {
    throw new Error(`Structured JSON call returned invalid JSON (${text.length} chars)`);
  }
  if (data === null || typeof data !== "object") {
    throw new Error("Structured JSON call returned a non-object value");
  }
  return { data, usage };
}
