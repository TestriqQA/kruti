/**
 * POST /api/mobile/subscription/activate-trial
 *
 * The 7-day trial no longer exists. Every account that is not paid is on the
 * Free plan, for good, and nothing has to be "activated" to use the app.
 *
 * This route is kept only because older app builds still call it from their
 * plan-selection screen ("Activate 7-Day Trial"). A 404 or an error there
 * would leave those users stuck on that screen, so the route keeps answering
 * with success instead:
 *
 *   - authenticates exactly as before;
 *   - makes sure the account has a subscription row (checkActiveSubscription
 *     creates the "free" row when it is missing - the 30-day post counter
 *     lives on it);
 *   - writes NO trial: no "trialing" status, no trialEnd, and an existing row
 *     (paid or not) is never changed;
 *   - answers 200 { success: true, status, plan, trialEnd: null,
 *     daysRemaining: 0 }, where `status` is the row's stored status ("none"
 *     for an admin, who has no row) and `plan` is "free" or "pro".
 *
 * The old 409 TRIAL_ALREADY_USED answer is gone with the trial: calling this
 * any number of times is harmless and always answers the same way.
 *
 * Place at: app/api/mobile/subscription/activate-trial/route.ts
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getMobileUserId } from "@/lib/mobileAuth";
import { checkActiveSubscription } from "@/lib/subscription-check";

export async function POST(req: NextRequest) {
  const userId = await getMobileUserId(req);
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // The token's user may no longer exist (e.g. the row was deleted). Creating
  // a Subscription for a missing user violates the FK — so reject cleanly and
  // tell the client to re-authenticate.
  const userExists = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true },
  });
  if (!userExists) {
    return NextResponse.json(
      { error: "Session expired. Please sign in again.", code: "USER_NOT_FOUND" },
      { status: 401 },
    );
  }

  try {
    // Creates the "free" row if the account has none; changes nothing else.
    const check = await checkActiveSubscription(userId);
    if (!check.allowed) {
      return NextResponse.json(
        { error: check.reason ?? "Could not set up your plan" },
        { status: 500 },
      );
    }

    const sub = await prisma.subscription.findUnique({
      where: { userId },
      select: { status: true },
    });

    return NextResponse.json({
      success: true,
      status: sub?.status ?? "none",
      plan: check.plan,
      // Kept for older app builds, which read both after a successful call.
      trialEnd: null,
      daysRemaining: 0,
    });
  } catch (err) {
    console.error("[mobile/activate-trial] failed:", err);
    return NextResponse.json(
      // Generic to the client, detail to the log: err.message can carry
      // internal or Prisma text.
      { error: "Could not set up your plan" },
      { status: 500 },
    );
  }
}