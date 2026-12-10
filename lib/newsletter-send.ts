import { prisma } from "@/lib/prisma";
import { sendNewsletterEmail, type NewsletterContent } from "@/lib/email";

/**
 * A row left "sending" this long belongs to a send that was killed part way
 * (route timeout, deploy) and may be claimed again - by the cron or by "Send
 * now". Far above one Resend call.
 */
export const NEWSLETTER_SENDING_TIMEOUT_MS = 10 * 60 * 1000;

/** True when a "sending" row is fresh, i.e. a send is genuinely in flight. */
export function isSendInFlight(n: { status: string; updatedAt: Date }, now = new Date()): boolean {
  return n.status === "sending" && now.getTime() - n.updatedAt.getTime() < NEWSLETTER_SENDING_TIMEOUT_MS;
}

// The only statuses a client may set by hand. "sending" and "sent" belong to
// sendNewsletterNow / the send cron; letting a client write them would fake a
// delivery or wedge the row behind the in-flight lock.
const CLIENT_SETTABLE_STATUSES = new Set(["draft", "scheduled"]);

/**
 * Whether a PATCH may write this status, shared by the website and mobile
 * routes. Echoing the row's CURRENT status back is a no-op, not a transition,
 * so it stays allowed: a client that saves the whole object (title edit on a
 * sent newsletter, say) must not get a 400 for a field it did not change.
 */
export function isClientSettableStatus(requested: unknown, currentStatus: string): boolean {
  return (
    requested === currentStatus ||
    (typeof requested === "string" && CLIENT_SETTABLE_STATUSES.has(requested))
  );
}

/**
 * The scheduledAt to store for a time the user picked. A time already in the
 * past (the picker has minute precision, so "now" usually is) is stored as
 * now: it means "send at the next run", and the cron's retry backoff tells a
 * failed send apart from a fresh one by updatedAt being after scheduledAt -
 * which a past time would otherwise look like.
 */
export function newsletterScheduleTime(raw: unknown): Date | null {
  if (!raw) return null;
  const at = new Date(raw as string);
  if (Number.isNaN(at.getTime())) return at;
  const now = new Date();
  return at < now ? now : at;
}

type NewsletterRow = Awaited<ReturnType<typeof prisma.newsletter.update>>;

export const NEWSLETTER_PATCH_CONFLICT =
  "This newsletter changed while you were editing. Reload and try again.";

export type NewsletterPatchResult =
  | { ok: true; newsletter: NewsletterRow }
  | { ok: false; status: 409; error: string; conflict: true };

/**
 * Write a PATCH (web and mobile) as a compare-and-set against the row the
 * route read.
 *
 * Both routes read the row, work out the new fields from it, then wrote with a
 * plain update by id. A send finishing in between was undone: a reschedule
 * read "scheduled", the cron marked it "sent", and the PATCH then wrote
 * "scheduled" back - so the next run emailed it again. Now the write only
 * lands if status and updatedAt are still what was read (any send step, edit
 * or reclaim changes one of them); otherwise the caller gets a 409.
 *
 * It is the same single write the route did before. The response is the read
 * row with the written fields laid over it, not a re-read: updatedAt is set
 * here explicitly so the returned value is exactly what is stored.
 *
 * The caller refuses a send in flight (isSendInFlight) before this. A
 * "sending" row that gets here is a stale one left by a killed send; keeping
 * "sending" with a fresh updatedAt would re-arm the 10-minute lock for an
 * abandoned send, so it is put back the way sendNewsletterNow restores a
 * failed reclaim: "scheduled" if it still has a time, else "draft".
 */
export async function applyNewsletterPatch(
  read: NewsletterRow,
  data: Record<string, unknown>
): Promise<NewsletterPatchResult> {
  const patch: Record<string, unknown> = { ...data };
  if (read.status === "sending" && (patch.status === undefined || patch.status === "sending")) {
    const scheduledAt = "scheduledAt" in patch ? patch.scheduledAt : read.scheduledAt;
    patch.status = scheduledAt ? "scheduled" : "draft";
  }
  const updatedAt = new Date();
  patch.updatedAt = updatedAt;

  const written = await prisma.newsletter.updateMany({
    where: { id: read.id, userId: read.userId, status: read.status, updatedAt: read.updatedAt },
    data: patch,
  });
  if (written.count === 0) {
    return { ok: false, status: 409, error: NEWSLETTER_PATCH_CONFLICT, conflict: true };
  }
  return { ok: true, newsletter: { ...read, ...patch } as NewsletterRow };
}

export type ManualSendResult =
  | { ok: true; newsletter: NewsletterRow }
  | { ok: false; status: number; error: string };

/**
 * "Send now" for one newsletter, shared by the website and mobile routes.
 *
 * The routes used to read the row, check it was not "sent", and then email it.
 * The scheduled-send cron claims a row (status "sending") before it emails, so
 * a press that landed between the route's read and the cron's claim emailed
 * the newsletter twice. The route now claims the row the same way: an
 * updateMany guarded on the status it read, so exactly one of the two wins and
 * the other is told it is already going out.
 *
 * previousStatus is what the caller read ("draft", "scheduled", or a stale
 * "sending" left by a killed send); the row goes back to it if the send fails,
 * so a scheduled newsletter stays scheduled.
 */
export async function sendNewsletterNow(opts: {
  id: string;
  previousStatus: string;
  scheduledAt: Date | null;
  to: string;
  authorName: string;
  content: NewsletterContent;
}): Promise<ManualSendResult> {
  const { id, previousStatus, scheduledAt, to, authorName, content } = opts;

  // A stale "sending" row is reclaimable (only once the timeout has passed),
  // and if this send fails too it falls back to what it was before.
  const reclaiming = previousStatus === "sending";
  const restoreStatus = reclaiming ? (scheduledAt ? "scheduled" : "draft") : previousStatus;
  const claimed = await prisma.newsletter.updateMany({
    where: reclaiming
      ? {
          id,
          status: "sending",
          updatedAt: { lt: new Date(Date.now() - NEWSLETTER_SENDING_TIMEOUT_MS) },
        }
      : { id, status: previousStatus },
    data: { status: "sending" },
  });
  if (claimed.count === 0) {
    return {
      ok: false,
      status: 409,
      error: "This newsletter is already being sent. Refresh to see its status.",
    };
  }

  let emailed = false;
  try {
    const result = await sendNewsletterEmail({ to, authorName, content });
    if (!result.success) {
      await prisma.newsletter.updateMany({
        where: { id, status: "sending" },
        data: { status: restoreStatus },
      });
      return { ok: false, status: 500, error: result.error ?? "Email failed" };
    }
    emailed = true;

    const newsletter = await prisma.newsletter.update({
      where: { id },
      data: { status: "sent", scheduledAt: null },
    });
    return { ok: true, newsletter };
  } catch (err) {
    console.error(`[newsletter] send-now failed for ${id}:`, err);
    // Once the email is out the row must read "sent", or the cron would pick
    // a scheduled one up again; before that, put it back as it was.
    await prisma.newsletter
      .updateMany({
        where: { id, status: "sending" },
        data: emailed ? { status: "sent", scheduledAt: null } : { status: restoreStatus },
      })
      .catch((resetErr) => console.error(`[newsletter] could not reset ${id}:`, resetErr));
    return emailed
      ? { ok: false, status: 500, error: "The newsletter was sent, but its status could not be saved. Refresh to check." }
      : { ok: false, status: 500, error: "Email failed" };
  }
}
