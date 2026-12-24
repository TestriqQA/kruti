/**
 * GET /api/mobile/subscription
 *
 * Returns the current user's subscription status, mirroring the web
 * /api/subscription route but authenticating via Bearer JWT (mobile)
 * instead of next-auth cookies.
 *
 * Also returns the Razorpay public key so the mobile app can hand it
 * straight to the checkout flow without a second round trip.
 *
 * PRIVILEGED DOMAINS: users on @testriq.com / @cinutedigital.com get
 * unlimited access automatically (internal team accounts) — no payment.
 * They still see the "Post by Kruti.io" badge (the app decides that from
 * the email, not from this status).
 *
 * THE TWO PLANS: there is no trial any more. Every account is either on the
 * Free plan or on Content Pro, reported as `plan` ("free" | "pro") and
 * `isPro`. Admins and the privileged domains are always "pro".
 *
 * The trial-era keys are still sent, with fixed values, because older app
 * builds read them: hasAccess is true for everyone (the Free plan uses the
 * app, so the app must not show its paywall), canActivateTrial and
 * trialActive are false, daysRemaining is 0 and trialEnd is null. `status`
 * is still the stored status word ("none" when there is no row).
 *
 * Place at: app/api/mobile/subscription/route.ts
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getMobileUserId } from "@/lib/mobileAuth";
import { planOfUser } from "@/lib/subscription-check";

// Internal team domains that get unlimited access.
const PRIVILEGED_DOMAINS = ["testriq.com", "cinutedigital.com"];

function isPrivilegedEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  const domain = email.split("@")[1]?.toLowerCase().trim();
  return !!domain && PRIVILEGED_DOMAINS.includes(domain);
}

export async function GET(req: NextRequest) {
  const userId = await getMobileUserId(req);
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const keyId = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID ?? null;

  // ── Privileged (internal) accounts → unlimited access ──
  // Checked BEFORE the subscription row so it works even if they never paid.
  // role is read for `plan`: an admin is on Content Pro whatever the row says.
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, role: true },
  });

  if (isPrivilegedEmail(user?.email)) {
    return NextResponse.json({
      status: "active",
      unlimited: true, // flag for the app (e.g. to label as "Team / Unlimited")
      trialEnd: null,
      currentPeriodEnd: null, // null = never expires
      daysRemaining: 0,
      currency: "INR",
      razorpayKeyId: keyId,
      trialActive: false,
      hasAccess: true,
      canActivateTrial: false,
      plan: "pro",
      isPro: true,
    });
  }

  const sub = await prisma.subscription.findUnique({
    where: { userId },
  });

  // Same rule the server gates apply (planOfUser -> lib/entitlement.ts),
  // including the admin bypass and the grace after a paid period ends, so the
  // app never offers a Content Pro feature the API then refuses - or the
  // reverse. A missing row is the Free plan (or Content Pro for an admin).
  const plan = planOfUser({ role: user?.role, email: user?.email, subscription: sub });

  if (!sub) {
    return NextResponse.json({
      status: "none",
      daysRemaining: 0,
      trialEnd: null,
      currentPeriodEnd: null,
      currency: "INR",
      razorpayKeyId: keyId,
      trialActive: false,
      // No row yet is simply the Free plan: the account may use the app, and
      // the first thing it does creates the row (checkActiveSubscription).
      hasAccess: true,
      canActivateTrial: false,
      plan,
      isPro: plan === "pro",
    });
  }

  return NextResponse.json({
    // The stored status word, unchanged ("trialing" on rows left from the
    // removed trial reads as the Free plan - `plan` is what to branch on).
    status: sub.status,
    // Trial-era keys, kept with fixed values for older app builds.
    trialEnd: null,
    currentPeriodEnd: sub.currentPeriodEnd?.toISOString() ?? null,
    daysRemaining: 0,
    razorpayCustomerId: sub.razorpayCustomerId ?? null,
    razorpaySubscriptionId: sub.razorpaySubscriptionId ?? null,
    currency: sub.currency ?? "INR",
    razorpayKeyId: keyId,
    trialActive: false,
    // True for everyone: the Free plan uses the app. What a screen needs in
    // order to hide a Content Pro feature is `plan` / `isPro`.
    hasAccess: true,
    canActivateTrial: false,
    plan,
    isPro: plan === "pro",
  });
}