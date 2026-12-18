import { isBrowserRenderEnabled } from "@/lib/image-categories";

/**
 * The app's side of the image-renderer service (docker/image-renderer.mjs).
 *
 * Server-only. Every failure - service not configured, down, busy, slow, bad
 * answer - throws, and the caller draws the image with satori instead. So the
 * worst this can do to a user is the image they would have got before.
 */

/** One element's text as the browser laid it out (see collectTexts in the service). */
export interface BrowserTextBox {
  text: string;
  left: number;
  top: number;
  width: number;
  height: number;
  fontSize: number | null;
  /** Computed CSS colour, rgb()/rgba(). */
  color: string;
  /** Computed background colours from the element outwards, up to the first picture. */
  backgrounds: string[];
  /** A gradient or picture sits behind the text: contrast cannot be computed. */
  backgroundImage: boolean;
  /** Product of the element's and its ancestors' opacity. */
  opacity: number;
  hidden: boolean;
  /** The text is wider or taller than its own box. */
  overflows: boolean;
  /** A clipping ancestor cuts part of the text off. */
  clipped: boolean;
}

export interface BrowserRender {
  buffer: Buffer;
  texts: BrowserTextBox[];
  ms: number;
}

/**
 * After the service fails to answer at all, skip it for a short while: a
 * dead service should cost the next images nothing, not a connect attempt each.
 */
const DOWN_BACKOFF_MS = 30_000;
/**
 * After a timeout or a "busy": the service is up but behind. A short pause
 * lets its queue drain instead of every next image waiting its full timeout.
 */
const BUSY_BACKOFF_MS = 10_000;
let downUntil = 0;

export function browserRendererUrl(): string | null {
  if (!isBrowserRenderEnabled()) return null;
  return (process.env.IMAGE_RENDERER_URL || "").trim().replace(/\/+$/, "") || null;
}

/** True when a render is worth attempting right now. */
export function browserRendererAvailable(): boolean {
  return browserRendererUrl() !== null && Date.now() >= downUntil;
}

export async function renderHtmlInBrowser(
  htmlDoc: string,
  size: { width: number; height: number },
  opts: { timeoutMs: number; signal?: AbortSignal }
): Promise<BrowserRender> {
  const base = browserRendererUrl();
  if (!base) throw new Error("browser renderer is off");
  if (Date.now() < downUntil) throw new Error("browser renderer recently unreachable");

  const timeout = AbortSignal.timeout(Math.max(500, opts.timeoutMs));
  const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout;
  let res: Response;
  try {
    res = await fetch(`${base}/render`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      // The service gets a little less than our own timeout, so it stops the
      // page itself and answers instead of being cut off mid-response.
      body: JSON.stringify({ html: htmlDoc, width: size.width, height: size.height, timeoutMs: Math.max(1_000, opts.timeoutMs - 500) }),
      signal,
      cache: "no-store",
    });
  } catch (err) {
    // Refused / reset / DNS: the service is not there. A timeout is the
    // service being behind - a shorter pause. The caller's cancel is neither.
    if (!opts.signal?.aborted) downUntil = Date.now() + (timeout.aborted ? BUSY_BACKOFF_MS : DOWN_BACKOFF_MS);
    throw new Error(`browser renderer unreachable: ${(err as Error).message}`);
  }

  const body = (await res.json().catch(() => null)) as { png?: string; texts?: BrowserTextBox[]; ms?: number; error?: string } | null;
  if (res.status === 503) downUntil = Date.now() + BUSY_BACKOFF_MS;
  if (!res.ok || !body?.png || !Array.isArray(body.texts)) {
    throw new Error(`browser renderer answered ${res.status}: ${body?.error ?? "no image"}`);
  }
  return { buffer: Buffer.from(body.png, "base64"), texts: body.texts, ms: Number(body.ms) || 0 };
}
