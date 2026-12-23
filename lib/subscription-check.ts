import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { startOfCycle } from "@/lib/post-quota";
import {
  displaySubscriptionStatus,
  entitledSubscriptionWhere,
  isEntitledNow,
  type EntitlementFields,
} from "@/lib/entitlement";

// ── Lifetime Free Email Domains ──────────────────────────────────────────────
// Users with LinkedIn accounts from these email domains get a permanent free
// subscription. They are never charged and never see subscription/trial prompts.
const LIFETIME_FREE_DOMAINS = ["testriq.com", "cinutedigital.com"];

/**
 * Which accounts a background job may act on (see entitledUserFilter below).
 *
 * This has to agree with checkActiveSubscription() below, and for a long time
 * it did not. That function lets an admin through on its FIRST line, before it
 * looks at any subscription - and it never creates a subscription row for them
 * either. The cron jobs meanwhile filtered on the subscription alone. So an
 * admin whose row said "canceled" used the product exactly as normal - posts
 * generated, schedules armed, "Scheduled" badges everywhere - while every
 * background job skipped them in SQL, before any other check could report it.
 *
 * Nothing said so. runAutoPost logs the posts held back by the profile gate
 * and the posts retired by the 72-hour window, but an account filtered out
 * here reaches neither line: the logs show an idle cron and the user sees
 * posts sitting in "Scheduled" forever. It is the same gap in three jobs -
 * unpublished posts, unsent newsletters, and the one that bites days later and
 * looks unrelated: LinkedIn tokens that are never refreshed, which then breaks
 * publishing for real.
 *
 * Lifetime-free domains need no clause of their own - ensureLifetimeSubscription
 * gives them a real row with status "active", so the status test covers them.
 * Admins are the only accounts with no row to test.
 *
 * cancel_pending belongs here because cancelling keeps access until the period
 * ends, which is what the user paid for.
 */
/** Written once so the filter, the test below and the screen cannot drift. */
export const ENTITLED_STATUSES = ["active", "trialing", "cancel_pending"] as const;

// The rule itself lives in lib/entitlement.ts (no prisma import, so middleware
// can share it). Re-exported here so callers keep one import.
export { isEntitledNow, PERIOD_GRACE_MS } from "@/lib/entitlement";

/**
 * Which accounts a background job may act on, at `now`.
 *
 * A function, not a const, since the period-end and trial-end tests need the
 * current time. It used to be a status-only const, so an expired trial or a
 * one-time mobile order that ran out years ago still had posts published,
 * newsletters sent and tokens refreshed. Expired trials drop out here now -
 * that is intended: they could not generate, so they should not publish either.
 */
export function entitledUserFilter(now: Date = new Date()): Prisma.UserWhereInput {
  return {
    OR: [
      { role: "admin" },
      { subscription: entitledSubscriptionWhere(now) },
    ],
  };
}

/**
 * The same question as entitledUserFilter, asked about a user already loaded.
 *
 * The screen needs it to tell someone WHY a post is not going out, which was
 * the whole problem: the cron filtered the account away in SQL and nothing on
 * any screen could say so. It takes the whole subscription (not just status)
 * so the screen and the cron agree about an expired period too.
 */
export function isEntitled(
  user: {
    role?: string | null;
    subscription?: EntitlementFields | null;
  },
  now: Date = new Date()
): boolean {
  if (user.role === "admin") return true;
  return isEntitledNow(user.subscription, now);
}

/**
 * What a status screen should say about this user: the shown status and
 * whether the API will let them in.
 *
 * displaySubscriptionStatus() / isEntitledNow() judge the ROW only, but
 * checkActiveSubscription() lets admins and lifetime-free domains through
 * before it reads any row. Without the same bypass here an admin with a
 * lapsed (or no) row got hasAccess:false and a "Plan expired - Renew" card
 * from the very routes whose gates were letting them in. Pure - the caller
 * passes role/email it already has, so no extra query.
 */
export function subscriptionView(
  user: {
    role?: string | null;
    email?: string | null;
    subscription?: EntitlementFields | null;
  },
  now: Date = new Date()
): { effectiveStatus: string; hasAccess: boolean } {
  if (user.role === "admin" || isLifetimeFreeEmail(user.email)) {
    return { effectiveStatus: user.subscription?.status || "none", hasAccess: true };
  }
  return {
    effectiveStatus: displaySubscriptionStatus(user.subscription, now),
    hasAccess: isEntitledNow(user.subscription, now),
  };
}

// ── One-time trial ───────────────────────────────────────────────────────────

/**
 * May this user start the explicit 7-day trial (mobile activate-trial)?
 *
 * The rule used to be "trialEnd is null". But every paid activation clears
 * trialEnd (both verify routes, the webhook, ensureLifetimeSubscription), so
 * anyone who had ever paid looked trial-eligible again - and the route then
 * wrote status "trialing" over whatever was there, including a live paid row.
 *
 * With no schema change there is no "trial used" column, so eligibility is
 * read from every trace an earlier trial or payment leaves behind:
 *   - no row at all, or
 *   - status "none" AND no Razorpay reference ever stored AND no paid period
 *     AND no trial end.
 * Anything else has trialled, paid, or started a checkout, and is refused.
 */
export function canActivateTrial(
  sub: {
    status: string;
    razorpaySubscriptionId: string | null;
    currentPeriodEnd: Date | null;
    trialEnd: Date | null;
  } | null | undefined
): boolean {
  if (!sub) return true;
  return (
    sub.status === "none" &&
    !sub.razorpaySubscriptionId &&
    !sub.currentPeriodEnd &&
    !sub.trialEnd
  );
}

// ── Watermark ────────────────────────────────────────────────────────────────
// Appended to every post for trial users and lifetime-free-domain users.
// Paid subscribers and admins do NOT get the watermark.
// Lives in lib/post-text.ts (client-safe), re-exported for existing imports.
export { WATERMARK_TEXT } from "@/lib/post-text";

/**
 * Check if an email qualifies for lifetime free subscription.
 * Matches @testriq.com and @cinutedigital.com domains (case-insensitive).
 */
export function isLifetimeFreeEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  const domain = email.toLowerCase().split("@")[1];
  return LIFETIME_FREE_DOMAINS.includes(domain);
}

/**
 * Determine if a user's posts should include the Kruti.io watermark.
 *
 * Watermark applies to:
 *   - Trial users (status = "trialing")
 *   - Lifetime free domain users (@testriq.com, @cinutedigital.com)
 *
 * NO watermark for:
 *   - Paid subscribers (status = "active" via Razorpay)
 *   - Admins (role = "admin")
 */
export function shouldShowWatermark({
  subscriptionStatus,
  email,
  role,
}: {
  subscriptionStatus: string | null | undefined;
  email: string | null | undefined;
  role: string | null | undefined;
}): boolean {
  // Admins never get watermark
  if (role === "admin") return false;

  // Lifetime free domain users always get watermark
  if (isLifetimeFreeEmail(email)) return true;

  // Trial users get watermark
  if (subscriptionStatus === "trialing") return true;

  // Paid subscribers (active, cancel_pending) do NOT get watermark
  return false;
}

/**
 * Ensure a qualifying user has an active lifetime subscription.
 * Creates or upgrades their subscription to active with a far-future expiry.
 * Returns true if a subscription was created/upgraded, false if already active.
 */
export async function ensureLifetimeSubscription(userId: string): Promise<boolean> {
  const existing = await prisma.subscription.findUnique({
    where: { userId },
  });

  // Already has an active lifetime subscription - nothing to do
  if (existing?.status === "active" && existing.currentPeriodEnd &&
      existing.currentPeriodEnd >= new Date("2090-01-01")) {
    return false;
  }

  // Create or upgrade to lifetime active subscription
  await prisma.subscription.upsert({
    where: { userId },
    create: {
      userId,
      status: "active",
      currency: "INR",
      currentPeriodEnd: new Date("2099-12-31T23:59:59Z"),
      trialEnd: null,
      trialRemindersSent: "",
      ...startOfCycle(),
    },
    update: {
      status: "active",
      currentPeriodEnd: new Date("2099-12-31T23:59:59Z"),
      trialEnd: null,
      trialRemindersSent: "",
      // Upgrading a trial to lifetime is an activation: full allowance. The
      // early return above means this runs on the transition, once, so it
      // cannot keep handing the counter back on every check.
      ...startOfCycle(),
    },
  });

  console.log(`[Lifetime] Granted lifetime free subscription to user ${userId}`);
  return true;
}

/**
 * Check if a user has an active subscription that allows content generation.
 * Returns allowed: false for expired trials, canceled, unpaid, or missing subscriptions.
 */
export async function checkActiveSubscription(userId: string): Promise<{
  allowed: boolean;
  reason?: string;
}> {
  // Super admins get lifetime access - bypass all subscription checks
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true, email: true },
  });
  if (user?.role === "admin") {
    return { allowed: true };
  }

  // Lifetime free email domains - bypass all subscription checks
  if (isLifetimeFreeEmail(user?.email)) {
    // Ensure they have an active subscription record (auto-fix if somehow missing/expired)
    await ensureLifetimeSubscription(userId);
    return { allowed: true };
  }

  let sub = await prisma.subscription.findUnique({
    where: { userId },
  });

  if (!sub) {
    const trialEnd = new Date();
    trialEnd.setDate(trialEnd.getDate() + 7);
    try {
      sub = await prisma.subscription.create({
        data: {
          userId,
          status: "trialing",
          trialEnd,
          currency: "INR",
        },
      });
    } catch (err) {
      console.error("Failed to auto-create trial subscription in check:", err);
      return { allowed: false, reason: "No subscription found and failed to create one. Please try again or contact support." };
    }
  }

  // One rule with the crons and the dashboard - see lib/entitlement.ts. A
  // trial with no end date still counts as running, as it always has here.
  if (isEntitledNow(sub)) {
    return { allowed: true };
  }

  if (sub.status === "trialing") {
    return {
      allowed: false,
      reason: "Your free trial has ended. Subscribe to continue creating content.",
    };
  }

  // Paid status, but the period (plus grace) is over. Only one-time mobile
  // orders reach this in practice - recurring subscriptions change status on
  // the webhook - so the message is about renewing, not about a failed charge.
  if (sub.status === "active" || sub.status === "cancel_pending") {
    return {
      allowed: false,
      reason: "Your subscription period has ended. Renew to continue creating content.",
    };
  }

  return { allowed: false, reason: "Your subscription is not active. Please subscribe to continue." };
}

// ── Entitlement state ────────────────────────────────────────────────────────

export interface SubscriptionState {
  /** True when the user may use the app. */
  entitled: boolean;
  /** True when the dashboard should be locked behind the paywall. */
  locked: boolean;
  status: string;
  trialEnd: Date | null;
  /** Whole days left on the trial (ceil), or null when not trialing. */
  daysLeft: number | null;
  /** Trialing with under 24h left - the final-day nudge. */
  isLastDay: boolean;
}

/**
 * The single source of truth for "can this user use the app right now".
 *
 * The dashboard layout, the paywall and the API guards all read this, so the
 * rule lives in ONE place instead of being re-implemented per surface (which is
 * how admins ended up seeing "trial expired" banners).
 *
 * Mirrors checkActiveSubscription, including the admin and lifetime-domain
 * bypasses, and adds the trial countdown the UI needs.
 */
export async function getSubscriptionState(userId: string): Promise<SubscriptionState> {
  const base = {
    entitled: true,
    locked: false,
    status: "active",
    trialEnd: null as Date | null,
    daysLeft: null as number | null,
    isLastDay: false,
  };

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true, email: true },
  });

  // Admins and lifetime-free domains are never gated.
  if (user?.role === "admin") return base;
  if (isLifetimeFreeEmail(user?.email)) {
    await ensureLifetimeSubscription(userId);
    return base;
  }

  const sub = await prisma.subscription.findUnique({ where: { userId } });
  if (!sub) {
    // No record at all. This is an anomaly - the jwt callback creates a trial at
    // sign-in - so do NOT paywall them: checkActiveSubscription creates the trial
    // on the first real action. Locking here would strand a legitimate new user,
    // and this read path deliberately has no side effects.
    return { ...base, status: "none" };
  }

  // Paid, or cancelled but still inside the paid period (plus grace). Past
  // that it falls through to the locked answer at the bottom, status intact.
  if ((sub.status === "active" || sub.status === "cancel_pending") && isEntitledNow(sub)) {
    return { ...base, status: sub.status, trialEnd: sub.trialEnd };
  }

  if (sub.status === "trialing") {
    // No end date = running, the same as checkActiveSubscription. This used to
    // lock such a row while the API guards let it through.
    if (!sub.trialEnd) {
      return { ...base, status: "trialing", trialEnd: null };
    }
    const now = Date.now();
    const endMs = sub.trialEnd.getTime();
    const msLeft = endMs - now;
    if (msLeft > 0) {
      return {
        entitled: true,
        locked: false,
        status: "trialing",
        trialEnd: sub.trialEnd,
        daysLeft: Math.ceil(msLeft / 86400000),
        // Final-day nudge fires inside the last 24 hours.
        isLastDay: msLeft <= 86400000,
      };
    }
    // Trial ran out.
    return {
      entitled: false,
      locked: true,
      status: "trialing",
      trialEnd: sub.trialEnd,
      daysLeft: 0,
      isLastDay: false,
    };
  }

  // canceled | past_due | unpaid | expired paid period | unknown - not entitled.
  return {
    ...base,
    entitled: false,
    locked: true,
    status: sub.status,
    trialEnd: sub.trialEnd,
  };
}
