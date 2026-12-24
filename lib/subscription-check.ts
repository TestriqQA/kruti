import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { startOfCycle } from "@/lib/post-quota";
import {
  displaySubscriptionStatus,
  entitledSubscriptionWhere,
  isEntitledNow,
  type EntitlementFields,
  type Plan,
} from "@/lib/entitlement";

// ── Lifetime Free Email Domains ──────────────────────────────────────────────
// Users with LinkedIn accounts from these email domains get a permanent free
// Content Pro subscription. They are never charged and never see upgrade prompts.
const LIFETIME_FREE_DOMAINS = ["testriq.com", "cinutedigital.com"];

// ── The two plans ────────────────────────────────────────────────────────────
//
// FREE - every signed-in account that is not paid. It may generate post TEXT
//   (FREE_POST_LIMIT per 30-day cycle, lib/post-quota.ts), edit that text,
//   schedule it, and publish / auto-post it to LinkedIn. Nothing else.
// PRO  - "Content Pro": a paid row inside its period (isEntitledNow), an admin,
//   or a lifetime-free domain. Everything.
//
// There is no trial and nothing locks the app any more: a Free user is let in
// everywhere, and each paid feature refuses them on its own (checkProAccess).
// Two questions, two functions - do not merge them back into one:
//   checkActiveSubscription() - "may this account use the app at all" (yes for
//     Free and Pro), and makes sure the row that holds the post counter exists.
//   checkProAccess()          - "may this account use a paid feature".

// The rule itself lives in lib/entitlement.ts (no prisma import, so middleware
// can share it). Re-exported here so callers keep one import.
export { isEntitledNow, PERIOD_GRACE_MS } from "@/lib/entitlement";
export type { Plan } from "@/lib/entitlement";

/** What a paid feature answers a Free account. One sentence, shown as written. */
export function proFeatureMessage(what = "This feature"): string {
  return `${what} is part of Content Pro. Upgrade to Content Pro to use it.`;
}

/**
 * The body of a "paid feature" refusal, for a 403 JSON answer or an NDJSON
 * error event. `subscriptionRequired` is the flag older clients (and the mobile
 * app) already branch on; `proRequired` / `code` are what the web app reads to
 * open the upgrade dialog instead of a red toast.
 */
export function proRequiredBody(reason: string): {
  error: string;
  subscriptionRequired: true;
  proRequired: true;
  code: "PRO_REQUIRED";
} {
  return { error: reason, subscriptionRequired: true, proRequired: true, code: "PRO_REQUIRED" };
}

/**
 * The paid accounts, as a filter for a background job that must only act for
 * Content Pro (sending newsletters).
 *
 * Admins have no row to test (checkProAccess lets them through before it reads
 * one), so they get a clause of their own. Lifetime-free domains need none -
 * ensureLifetimeSubscription gives them a real row with status "active".
 *
 * Publishing and LinkedIn token refresh do NOT use this any more: Free
 * accounts publish too, so those jobs select every account.
 */
export function proUserFilter(now: Date = new Date()): Prisma.UserWhereInput {
  return {
    OR: [
      { role: "admin" },
      { subscription: entitledSubscriptionWhere(now) },
    ],
  };
}

/**
 * The plan of a user already loaded. Pure - the caller passes the role, email
 * and subscription it has, so this costs no query.
 */
export function planOfUser(
  user: {
    role?: string | null;
    email?: string | null;
    subscription?: EntitlementFields | null;
  },
  now: Date = new Date()
): Plan {
  if (user.role === "admin" || isLifetimeFreeEmail(user.email)) return "pro";
  return isEntitledNow(user.subscription, now) ? "pro" : "free";
}

/**
 * What a status screen should say about this user: the shown status, the plan,
 * and whether they may use the app.
 *
 * `hasAccess` is true for everyone now - the Free plan uses the app too, and
 * the mobile app reads this field to decide whether to show its paywall. What
 * a screen needs in order to hide a paid feature is `plan`.
 * Pure - the caller passes role/email it already has, so no extra query.
 */
export function subscriptionView(
  user: {
    role?: string | null;
    email?: string | null;
    subscription?: EntitlementFields | null;
  },
  now: Date = new Date()
): { effectiveStatus: string; hasAccess: boolean; plan: Plan } {
  if (user.role === "admin" || isLifetimeFreeEmail(user.email)) {
    return { effectiveStatus: user.subscription?.status || "none", hasAccess: true, plan: "pro" };
  }
  return {
    effectiveStatus: displaySubscriptionStatus(user.subscription, now),
    hasAccess: true,
    plan: isEntitledNow(user.subscription, now) ? "pro" : "free",
  };
}

// ── Watermark ────────────────────────────────────────────────────────────────
// Appended to every post of Free-plan users and lifetime-free-domain users.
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
 *   - Free-plan users (anyone who is not paid right now)
 *   - Lifetime free domain users (@testriq.com, @cinutedigital.com)
 *
 * NO watermark for:
 *   - Paid subscribers (active / cancel_pending inside the period)
 *   - Admins (role = "admin")
 *
 * It used to key on the literal status "trialing", which is what the Free
 * tier was called then. Pass currentPeriodEnd where the caller has it, so a
 * paid row whose period ran out is judged the way every gate judges it; left
 * out, a paid status counts as paid, which is what this did before.
 */
export function shouldShowWatermark({
  subscriptionStatus,
  currentPeriodEnd,
  email,
  role,
}: {
  subscriptionStatus: string | null | undefined;
  currentPeriodEnd?: Date | string | null;
  email: string | null | undefined;
  role: string | null | undefined;
}): boolean {
  // Admins never get watermark
  if (role === "admin") return false;

  // Lifetime free domain users always get watermark
  if (isLifetimeFreeEmail(email)) return true;

  // Paid subscribers do NOT get watermark; everyone else is on the Free plan.
  return !isEntitledNow({ status: subscriptionStatus, currentPeriodEnd });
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
      // Moving a Free row to lifetime is an activation: full allowance. The
      // early return above means this runs on the transition, once, so it
      // cannot keep handing the counter back on every check.
      ...startOfCycle(),
    },
  });

  console.log(`[Lifetime] Granted lifetime free subscription to user ${userId}`);
  return true;
}

/**
 * "May this account use the app" - asked by everything the Free plan includes:
 * writing post text, editing and scheduling it, publishing it.
 *
 * The answer is yes for every account, Free or Pro. What this still does is
 * make sure the subscription row exists, because the 30-day post counter lives
 * on it (lib/generation/posts.ts and lib/post-allowance.ts refuse without one).
 * A new row is written as status "free": no trial, no end date.
 *
 * `plan` comes back so a route that allows Free but must refuse part of a
 * request (a media field on a post save) can tell without a second query.
 * A paid feature asks checkProAccess() instead.
 */
export async function checkActiveSubscription(userId: string): Promise<{
  allowed: boolean;
  reason?: string;
  plan: Plan;
}> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true, email: true },
  });
  // Super admins: Content Pro for life, and no row is ever created for them.
  if (user?.role === "admin") {
    return { allowed: true, plan: "pro" };
  }

  // Lifetime free email domains: Content Pro for life.
  if (isLifetimeFreeEmail(user?.email)) {
    // Ensure they have an active subscription record (auto-fix if somehow missing/expired)
    await ensureLifetimeSubscription(userId);
    return { allowed: true, plan: "pro" };
  }

  let sub = await prisma.subscription.findUnique({
    where: { userId },
  });

  if (!sub) {
    try {
      sub = await prisma.subscription.create({
        data: { userId, status: "free", currency: "INR" },
      });
    } catch (err) {
      // Two requests racing to create it: the other one won, read its row.
      sub = await prisma.subscription.findUnique({ where: { userId } });
      if (!sub) {
        console.error("Failed to create the Free plan subscription row in check:", err);
        return {
          allowed: false,
          reason: "We could not set up your plan. Please try again or contact support.",
          plan: "free",
        };
      }
    }
  }

  return { allowed: true, plan: isEntitledNow(sub) ? "pro" : "free" };
}

/**
 * "May this account use a paid feature" - asked by everything the Free plan
 * does NOT include: images of every kind, uploads, crop, AI rewrites, variants,
 * repurposing, newsletters, analytics, duplicate, export.
 *
 * Same lookups as checkActiveSubscription (it calls it, so the row is created
 * here too), and one rule with it: Pro is an admin, a lifetime-free domain, or
 * a paid row inside its period. `what` names the feature in the refusal, e.g.
 * checkProAccess(id, "Image generation").
 */
export async function checkProAccess(
  userId: string,
  what?: string
): Promise<{ allowed: boolean; reason?: string; plan: Plan }> {
  const base = await checkActiveSubscription(userId);
  if (!base.allowed) return base;
  if (base.plan === "pro") return base;
  return { allowed: false, reason: proFeatureMessage(what), plan: "free" };
}

// ── Plan state for the dashboard shell ───────────────────────────────────────

export interface SubscriptionState {
  /** Which plan the account is on right now. */
  plan: Plan;
  /** The status word on the row ("none" when there is no row). */
  status: string;
  /**
   * True when the account is on Free because a renewal payment failed
   * (past_due / unpaid). The shell shows a notice so they know why paid
   * features stopped; nothing is locked.
   */
  paymentFailed: boolean;
}

/**
 * What the dashboard shell needs to know about the account's plan.
 *
 * Same rule as checkActiveSubscription / checkProAccess, including the admin
 * and lifetime-domain bypasses, so a screen never offers what the API will
 * refuse. Nothing here locks the app: there is no trial to run out, and a
 * lapsed or cancelled subscription simply reads as the Free plan.
 * Read-only apart from the lifetime-domain auto-fix it always had.
 */
export async function getSubscriptionState(userId: string): Promise<SubscriptionState> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true, email: true },
  });

  if (user?.role === "admin") return { plan: "pro", status: "active", paymentFailed: false };
  if (isLifetimeFreeEmail(user?.email)) {
    await ensureLifetimeSubscription(userId);
    return { plan: "pro", status: "active", paymentFailed: false };
  }

  const sub = await prisma.subscription.findUnique({ where: { userId } });
  if (!sub) return { plan: "free", status: "none", paymentFailed: false };

  return {
    plan: isEntitledNow(sub) ? "pro" : "free",
    status: sub.status,
    paymentFailed: sub.status === "past_due" || sub.status === "unpaid",
  };
}
