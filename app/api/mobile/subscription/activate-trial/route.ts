/**
 * POST /api/mobile/subscription/activate-trial
 *
 * Explicit one-time trial activation. Called when the user taps
 * "Activate 7-Day Trial" on the plan-selection screen.
 *
 * Rules (canActivateTrial in lib/subscription-check.ts, shared with the
 * GET /api/mobile/subscription flag so the button and the route agree):
 *   • Allowed only when there is no subscription row, or the row is a blank
 *     "none" row that never trialled, never paid and never stored a Razorpay
 *     reference. Everything else → 409 TRIAL_ALREADY_USED.
 *   • Never writes over a paid or trialing row.
 *
 * Place at: app/api/mobile/subscription/activate-trial/route.ts
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getMobileUserId } from "@/lib/mobileAuth";
import { canActivateTrial } from "@/lib/subscription-check";

const TRIAL_DAYS = 7;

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

  const existing = await prisma.subscription.findUnique({
    where: { userId },
  });

  // Trial used, paid, or a checkout started — reject. 409 rather than the old
  // 400: the request is well-formed, the account's state is what refuses it.
  if (!canActivateTrial(existing)) {
    return NextResponse.json(
      {
        error: "Trial already used",
        code: "TRIAL_ALREADY_USED",
      },
      { status: 409 },
    );
  }

  const trialEnd = new Date();
  trialEnd.setDate(trialEnd.getDate() + TRIAL_DAYS);

  try {
    if (existing) {
      // A blank "none" row. The where clause repeats the eligibility test so
      // a payment landing between the read above and this write cannot be
      // overwritten with a trial: if the row changed, nothing matches.
      const updated = await prisma.subscription.updateMany({
        where: {
          userId,
          status: "none",
          razorpaySubscriptionId: null,
          currentPeriodEnd: null,
          trialEnd: null,
        },
        data: {
          status: "trialing",
          trialEnd,
          currency: existing.currency ?? "INR",
        },
      });
      if (updated.count === 0) {
        return NextResponse.json(
          { error: "Trial already used", code: "TRIAL_ALREADY_USED" },
          { status: 409 },
        );
      }
    } else {
      // A concurrent create (another tap, the web jwt callback) loses on the
      // unique userId and lands in the catch below as P2002 → 409.
      await prisma.subscription.create({
        data: {
          userId,
          status: "trialing",
          trialEnd,
          currency: "INR",
        },
      });
    }

    console.log(
      `[mobile/activate-trial] user ${userId} trial activated until ${trialEnd.toISOString()}`,
    );

    return NextResponse.json({
      success: true,
      status: "trialing",
      trialEnd: trialEnd.toISOString(),
      daysRemaining: TRIAL_DAYS,
    });
  } catch (err: any) {
    if (err?.code === "P2002") {
      return NextResponse.json(
        { error: "Trial already used", code: "TRIAL_ALREADY_USED" },
        { status: 409 },
      );
    }
    console.error("[mobile/activate-trial] failed:", err);
    return NextResponse.json(
      // Generic to the client, detail to the log: err.message can carry
      // internal or Prisma text.
      { error: "Could not activate trial" },
      { status: 500 },
    );
  }
}