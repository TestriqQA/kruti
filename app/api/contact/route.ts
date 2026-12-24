import { NextRequest, NextResponse } from "next/server";
import { checkRateLimit, isRateLimited } from "@/lib/rate-limit";
import { topicLabel, validateContact } from "@/lib/contact";
import { sendContactEmail } from "@/lib/email";
import { COMPANY } from "@/lib/company";

/**
 * POST /api/contact - the public contact form.
 *
 * Public and unauthenticated on purpose (a visitor who cannot sign in is one
 * of the people who most needs it), so it defends itself:
 *  - JSON only. A cross-site page cannot send application/json without a CORS
 *    preflight, and this route answers none, so another site cannot make a
 *    visitor's browser post here. (No cookie or session is read, so there is
 *    nothing else for a forged request to borrow.)
 *  - body capped at 16 KB, counted in bytes while it is read, so an oversized
 *    upload is dropped part-way instead of being buffered whole;
 *  - 3 attempts per 10 minutes per IP, and 40 per hour across everyone, so
 *    the form cannot be used to flood the support mailbox (the limiter is
 *    in-memory, per instance, like every other limit in lib/rate-limit.ts).
 *    An attempt is counted before the send, so a failed send still spends it:
 *    counting only successes would let parallel requests all pass the check;
 *  - a honeypot field real people never see: when it is filled we answer
 *    "sent" and send nothing, so a bot learns nothing;
 *  - validation shared with the form (lib/contact.ts), repeated here because
 *    the browser's check is only a convenience.
 * Nothing is stored: the message goes to the support mailbox and nowhere else.
 * Nothing a visitor typed is logged.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 16 * 1024;
const PER_IP = { maxRequests: 3, windowSecs: 600 };
const GLOBAL = { maxRequests: 40, windowSecs: 3600 };

const FALLBACK = `Please email us at ${COMPANY.supportEmail} instead.`;
const UNREADABLE = "We could not read your message. Try again.";

/**
 * The limiter key for this caller.
 *
 * The address is whatever the proxy in front of the app reports. Behind the
 * production proxy the first x-forwarded-for entry is the real peer; anywhere
 * the app is reachable directly, a caller can type any value here and so get a
 * fresh per-IP allowance each time. That is why the per-IP limit is only the
 * polite limit and the GLOBAL cap is the one that actually protects the
 * mailbox.
 *
 * The value is reduced to address characters and 64 of them, so a caller
 * cannot plant long or odd strings as keys in the in-memory limiter.
 */
function clientKey(req: NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0] ?? "";
  const raw = forwarded.trim() || req.headers.get("x-real-ip")?.trim() || "";
  const key = raw.replace(/[^0-9a-fA-F.:]/g, "").slice(0, 64);
  return key || "unknown";
}

/** Reads the body as text, giving up as soon as it passes `maxBytes`. */
async function readCapped(req: NextRequest, maxBytes: number): Promise<{ text: string } | { error: "too_large" | "unreadable" }> {
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) return { error: "too_large" };
  if (!req.body) return { error: "unreadable" };

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return { error: "too_large" };
      }
      chunks.push(value);
    }
  } catch {
    return { error: "unreadable" };
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { text: new TextDecoder().decode(bytes) };
}

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function POST(req: NextRequest) {
  if (!(req.headers.get("content-type") ?? "").toLowerCase().includes("application/json")) {
    return NextResponse.json({ error: UNREADABLE }, { status: 415 });
  }

  const read = await readCapped(req, MAX_BODY_BYTES);
  if ("error" in read) {
    return read.error === "too_large"
      ? NextResponse.json({ error: "That message is too long." }, { status: 413 })
      : NextResponse.json({ error: UNREADABLE }, { status: 400 });
  }

  let body: unknown;
  try {
    body = JSON.parse(read.text);
  } catch {
    return NextResponse.json({ error: UNREADABLE }, { status: 400 });
  }
  // null, a number, a string or an array is valid JSON but not a form.
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: UNREADABLE }, { status: 400 });
  }

  // Honeypot: pretend it worked. The wait is roughly what a real send takes,
  // so the answer does not give the trap away by coming back instantly.
  const trap = (body as { company?: unknown }).company;
  if (typeof trap === "string" && trap.trim() !== "") {
    await pause(350 + Math.floor(Math.random() * 500));
    return NextResponse.json({ ok: true });
  }

  const result = validateContact(body);
  if (!result.ok) {
    return NextResponse.json({ error: "Check the highlighted fields and try again.", fields: result.errors }, { status: 400 });
  }

  // Only messages that passed validation are counted, so a typo does not spend
  // the allowance. Order matters:
  //  1. the global cap is looked at first WITHOUT recording anything, so once
  //     the hour's budget is gone no new per-IP entry is created (this is what
  //     bounds the limiter's memory when callers invent addresses);
  //  2. the per-IP limit, so one address can take at most 3 of the 40;
  //  3. only then is the global hit recorded.
  const busy = NextResponse.json.bind(null, { error: `We are receiving a lot of messages right now. ${FALLBACK}` }, { status: 429 });
  if (isRateLimited("all", "contact-global", GLOBAL)) return busy();

  const perIp = checkRateLimit(clientKey(req), "contact", PER_IP);
  if (!perIp.allowed) {
    const minutes = Math.max(1, Math.ceil((perIp.retryAfterSecs ?? 600) / 60));
    return NextResponse.json(
      { error: `Too many attempts from this connection. Try again in about ${minutes} minute${minutes === 1 ? "" : "s"}, or email us at ${COMPANY.supportEmail}.` },
      { status: 429 },
    );
  }
  if (!checkRateLimit("all", "contact-global", GLOBAL).allowed) return busy();

  const { name, email, topic, message } = result.data;
  const sent = await sendContactEmail({ name, email, topic: topicLabel(topic), message });
  if (!sent.success) {
    // sent.error is a short reason with any address removed (see sendContactEmail).
    console.error("[Contact] message not sent:", sent.error);
    return NextResponse.json({ error: `We could not send your message just now. ${FALLBACK}` }, { status: 503 });
  }
  return NextResponse.json({ ok: true });
}
