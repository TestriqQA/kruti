/** Posts a paying user may generate per billing cycle. */
export const POST_LIMIT_PER_CYCLE = 30;

/** Posts one "Generate images" run takes, on the website and in the app. */
export const MAX_BULK_IMAGE_POSTS = 10;

/**
 * Text posts a Free-plan user may generate per 30-day cycle.
 *
 * The same number as the paid plan today, kept as its own constant so the two
 * can move apart without touching any caller. What separates the plans is the
 * features (images, uploads, AI rewrites, newsletters), not this count.
 */
export const FREE_POST_LIMIT = 30;

interface QuotaSubscription {
  postsGeneratedThisCycle: number;
  cyclePostsResetAt: Date | null;
  /** free|active|cancel_pending|past_due|canceled|unpaid (older rows: trialing|none). Absent is read as Free. */
  status?: string | null;
}

/**
 * The cap that applies to this subscription.
 *
 * Paid statuses get the paid cap; every other row (and a missing one, which
 * checkActiveSubscription() creates as `free` on first use) gets the Free cap.
 * Judged on the status word alone, as before: a paid row past its period has
 * already lost the paid features through isEntitledNow(), and both caps are
 * the same number today.
 */
export function postLimitFor(subscription: QuotaSubscription | null | undefined): number {
  const status = subscription?.status ?? "free";
  return status === "active" || status === "cancel_pending" ? POST_LIMIT_PER_CYCLE : FREE_POST_LIMIT;
}

/**
 * How many posts are left in the current cycle.
 *
 * Admins are unlimited. The counter is treated as already reset once the 30-day
 * window has elapsed, mirroring the reset the posts pipeline performs when it
 * next runs - so the number shown never lags behind what generation will allow.
 *
 * Never returns a negative number: a counter could sit above the cap if the
 * caps ever differ and a count carries from one plan into the other, and
 * "-3 posts remaining" is not a thing to show anybody.
 */
export function postsRemainingInCycle(
  role: string | null | undefined,
  subscription: QuotaSubscription | null | undefined,
  now: Date = new Date()
): number {
  if (role === "admin") return Infinity;

  const limit = postLimitFor(subscription);
  if (!subscription) return limit;

  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  if (!subscription.cyclePostsResetAt || subscription.cyclePostsResetAt < thirtyDaysAgo) {
    return limit;
  }
  return Math.max(0, limit - subscription.postsGeneratedThisCycle);
}

/**
 * The fields that start a fresh cycle, for an activation write to spread in.
 *
 * A paid month begins with its full allowance. Activation used to leave the
 * counter alone, so a user who had already written posts before subscribing
 * started their first paid month part-way through the count - they paid for 30
 * and got fewer. Every activation path spreads this now, so none of them can
 * forget half of it: zeroing the count without moving cyclePostsResetAt would
 * leave the 30-day window still running from before the payment.
 */
export function startOfCycle(now: Date = new Date()): {
  postsGeneratedThisCycle: number;
  cyclePostsResetAt: Date;
} {
  return { postsGeneratedThisCycle: 0, cyclePostsResetAt: now };
}
