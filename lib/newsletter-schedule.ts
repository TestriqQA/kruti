/**
 * Whether a scheduled newsletter is late, shared by the send job
 * (lib/scheduler.ts) and the Newsletter page.
 *
 * A failed send goes back to "scheduled" and is tried again, so on screen a
 * newsletter that could not be sent looked the same as one waiting for its
 * time, for good. There is no error column to read; its time having passed is
 * enough to tell the user.
 *
 * Client-safe: no server imports.
 */

/** Past this the job stops trying, rather than surprise a reader days late. */
export const NEWSLETTER_STALE_MS = 72 * 60 * 60 * 1000;

/** The job runs every 15 minutes; a little more than that means a send failed. */
const NEWSLETTER_LATE_MS = 20 * 60 * 1000;

export function newsletterDelay(
  newsletter: { status: string; scheduledAt: Date | string | null },
  now: Date = new Date()
): "late" | "missed" | null {
  if (newsletter.status !== "scheduled" || !newsletter.scheduledAt) return null;
  const overdue = now.getTime() - new Date(newsletter.scheduledAt).getTime();
  if (overdue > NEWSLETTER_STALE_MS) return "missed";
  return overdue > NEWSLETTER_LATE_MS ? "late" : null;
}
