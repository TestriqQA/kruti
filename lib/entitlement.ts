import type { Prisma } from "@prisma/client";

/**
 * "Is this subscription on the paid plan (Content Pro) right now" - the one rule.
 *
 * There is no trial any more. Every account that is not paid is on the Free
 * plan: it may write post text, schedule it and publish it to LinkedIn, and
 * nothing else. "Free" is therefore not a status this file has to recognise -
 * it is simply every row this rule says no to, whatever the row's status word
 * is ("free" on new rows; "trialing", "none", "canceled", "past_due", "unpaid"
 * on older ones, and a paid row whose period ran out).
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
  /** No longer read. Kept so callers that still pass it type-check. */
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
 *   anything else (free, trialing, none, past_due, unpaid, canceled, unknown)
 *     - no: that account is on the Free plan. "trialing" is a status only old
 *     rows carry; the 7-day trial was removed, and trialEnd is no longer read.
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

  return false;
}

/** The two plans an account can be on. */
export type Plan = "free" | "pro";

/**
 * The plan this ROW is on at `now`. Admins and lifetime-free domains are Pro
 * whatever their row says - that is about the user, and lives in
 * lib/subscription-check.ts (planOfUser).
 */
export function planOf(sub: EntitlementFields | null | undefined, now: Date = new Date()): Plan {
  return isEntitledNow(sub, now) ? "pro" : "free";
}

/**
 * The status a user should SEE for this row at `now`.
 *
 * The stored status alone lies once a period is over: a one-time mobile order
 * stays "active" forever (nothing flips it). Gates already ask isEntitledNow(),
 * so the screens showed "Active - Renews <past date>" to a user every paid
 * feature was refusing. This returns the stored status unchanged while a paid
 * row is running, and "expired" when isEntitledNow() says its period is over -
 * the same rule, so a screen can never disagree with the gate.
 *
 * Statuses the webhook already moved (past_due, unpaid, canceled) pass
 * through: they say WHY the account is on the Free plan now, which Settings
 * shows. Everything else - "free", a missing row, "none", and "trialing" rows
 * left from the removed 7-day trial - reads as "free".
 * Admin/lifetime bypasses are about the user, not the row, and stay with the
 * callers - same as isEntitledNow().
 *
 * Display only. Never gate on this; gate on isEntitledNow().
 */
export function displaySubscriptionStatus(
  sub: EntitlementFields | null | undefined,
  now: Date = new Date()
): string {
  const status = sub?.status || "free";
  if ((PAID_STATUSES as readonly string[]).includes(status)) {
    return isEntitledNow(sub, now) ? status : "expired";
  }
  if (status === "past_due" || status === "unpaid" || status === "canceled") return status;
  return "free";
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
 * many PAID users at once (the newsletter cron). Written next to the function
 * so the two cannot drift: same statuses, same NULL handling, same grace.
 */
export function entitledSubscriptionWhere(now: Date = new Date()): Prisma.SubscriptionWhereInput {
  return {
    status: { in: [...PAID_STATUSES] },
    OR: [
      { currentPeriodEnd: null },
      { currentPeriodEnd: { gt: new Date(now.getTime() - PERIOD_GRACE_MS) } },
    ],
  };
}
