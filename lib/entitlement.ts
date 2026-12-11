import type { Prisma } from "@prisma/client";

/**
 * "May this subscription use the paid product right now" - the one rule.
 *
 * Kept in its own module, with no prisma import, because middleware runs on the
 * edge and has to ask the same question from cookie claims. Everything else
 * (checkActiveSubscription, getSubscriptionState, isEntitled, the cron filter)
 * reaches it through lib/subscription-check.ts.
 *
 * Why the period end matters now. For a long time every gate looked at status
 * alone. That was safe while the only paid path was a Razorpay recurring
 * subscription: when a renewal fails, the webhook moves the row to
 * past_due/unpaid/canceled. The mobile app pays with one-time ORDERS, which send
 * no subscription webhooks and nothing ever flips the row back - so one Rs 999
 * payment stayed "active" for good, with a fresh 30 posts every 30 days.
 * currentPeriodEnd is the only thing that knows the month is over.
 */

/**
 * How long past currentPeriodEnd a paid row stays entitled.
 *
 * Web renewals move currentPeriodEnd forward only when subscription.charged
 * arrives, and Razorpay charges, retries and redelivers on its own clock. Without
 * a margin a paying web user would be locked out for the hours between their
 * period end and a late webhook. Three days covers a failed delivery plus
 * Razorpay's retry window; a renewal that genuinely fails arrives as
 * pending/halted and the status itself ends access.
 */
export const PERIOD_GRACE_MS = 3 * 24 * 60 * 60 * 1000;

/** Statuses that are paid (or cancelled but inside the paid period). */
export const PAID_STATUSES = ["active", "cancel_pending"] as const;

export interface EntitlementFields {
  status: string | null | undefined;
  trialEnd?: Date | string | null;
  currentPeriodEnd?: Date | string | null;
}

function toMs(d: Date | string | null | undefined): number | null {
  if (d === null || d === undefined || d === "") return null;
  const ms = typeof d === "string" ? Date.parse(d) : d.getTime();
  return Number.isNaN(ms) ? null : ms;
}

/**
 * True when the subscription grants access at `now`.
 *
 *   active / cancel_pending - until currentPeriodEnd + PERIOD_GRACE_MS. A NULL
 *     period end is treated as live: legacy rows were written without one, and
 *     lifetime rows carry 2099 anyway, so neither is touched by this.
 *   trialing - until trialEnd. A NULL trialEnd is treated as running, which is
 *     what checkActiveSubscription has always done (and middleware too).
 *   anything else (none, past_due, unpaid, canceled, unknown) - no.
 *
 * Admin and lifetime-domain bypasses are NOT here: they are about the user, not
 * the row, and stay where they were.
 */
export function isEntitledNow(
  sub: EntitlementFields | null | undefined,
  now: Date = new Date()
): boolean {
  if (!sub) return false;
  const nowMs = now.getTime();

  if ((PAID_STATUSES as readonly string[]).includes(sub.status ?? "")) {
    const end = toMs(sub.currentPeriodEnd);
    return end === null || end + PERIOD_GRACE_MS > nowMs;
  }

  if (sub.status === "trialing") {
    const end = toMs(sub.trialEnd);
    return end === null || end > nowMs;
  }

  return false;
}

/**
 * The status a user should SEE for this row at `now`.
 *
 * The stored status alone lies once a period is over: a one-time mobile order
 * stays "active" forever (nothing flips it), and a trial row stays "trialing"
 * after trialEnd. Gates already ask isEntitledNow(), so the screens showed
 * "Active - Renews <past date>" to a user every API call was refusing. This
 * returns the stored status unchanged while the row is entitled, and
 * "expired" when it is a paid or trial row that isEntitledNow() says is over -
 * the same rule, so a screen can never disagree with the gate.
 *
 * Statuses the webhook already moved (past_due, unpaid, canceled, none) pass
 * through: they are already honest. Admin/lifetime bypasses are about the user,
 * not the row, and stay with the callers - same as isEntitledNow().
 *
 * Display only. Never gate on this; gate on isEntitledNow().
 */
export function displaySubscriptionStatus(
  sub: EntitlementFields | null | undefined,
  now: Date = new Date()
): string {
  const status = sub?.status || "none";
  const timed = status === "trialing" || (PAID_STATUSES as readonly string[]).includes(status);
  if (timed && !isEntitledNow(sub, now)) return "expired";
  return status;
}

/**
 * True when a paid row's period is still running (no grace) - "is this an
 * early renewal or a fresh start". Used by the mobile order flow to decide
 * whether a payment extends the current month or starts a new one.
 */
export function isPaidPeriodRunning(
  sub: EntitlementFields | null | undefined,
  now: Date = new Date()
): boolean {
  if (!sub || !(PAID_STATUSES as readonly string[]).includes(sub.status ?? "")) return false;
  const end = toMs(sub.currentPeriodEnd);
  return end === null || end > now.getTime();
}

/**
 * isEntitledNow() as a Prisma `subscription` filter, for queries that select
 * many users at once (the crons). Written next to the function so the two
 * cannot drift: same statuses, same NULL handling, same grace.
 */
export function entitledSubscriptionWhere(now: Date = new Date()): Prisma.SubscriptionWhereInput {
  return {
    OR: [
      {
        status: { in: [...PAID_STATUSES] },
        OR: [
          { currentPeriodEnd: null },
          { currentPeriodEnd: { gt: new Date(now.getTime() - PERIOD_GRACE_MS) } },
        ],
      },
      {
        status: "trialing",
        OR: [{ trialEnd: null }, { trialEnd: { gt: now } }],
      },
    ],
  };
}
