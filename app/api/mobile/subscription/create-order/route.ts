/**
 * POST /api/mobile/subscription/create-order
 *
 * Creates a Razorpay ONE-TIME ORDER (not a recurring Subscription) for
 * ₹999 / $19. The user pays once. The verify route then activates the
 * DB subscription for 1 month. After that month, the user must come
 * back and pay again manually — there is NO auto-charge. This matches
 * the product decision: "user khudse renew karega, auto cut nahi hai".
 *
 * Why orders, not subscriptions:
 *   - Razorpay Subscriptions require eMandate / recurring-card setup,
 *     which our test-mode account isn't enabled for and (per product
 *     decision) we don't actually want.
 *   - Razorpay Orders work out of the box on every account, with every
 *     test card, in both test and live mode. No activation needed.
 *
 * Nothing on the user's subscription row changes here. The order is parked
 * in AppSetting ("pending-order:<userId>", lib/billing.ts) and the row is
 * written only by /verify once the payment is confirmed. This route used to set
 * status "none" and store the order id over razorpaySubscriptionId before any
 * money moved, which downgraded a trialing user on a mere tap and detached a
 * live web subscription from its webhooks.
 *
 * Refused with 409 while a web recurring subscription is live (they manage it
 * on kruti.io). An order-based plan may renew early: /verify extends from the
 * current period end.
 *
 * Auth: Bearer JWT (mobile).
 *
 * Place at: app/api/mobile/subscription/create-order/route.ts
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getMobileUserId } from "@/lib/mobileAuth";
import { startOfCycle } from "@/lib/post-quota";
import { ORDER_AMOUNTS, ORDER_PURPOSE, checkCanBuyOrder, savePendingOrder } from "@/lib/billing";
import { PAYMENTS_UNAVAILABLE_MESSAGE, paymentsBypassed, razorpayConfigured } from "@/lib/razorpay";

// Outside production only: production with no keys must never activate for free.
const DEV_MODE = paymentsBypassed();

export async function POST(req: NextRequest) {
  const userId = await getMobileUserId(req);
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Optional currency in body, default INR.
  let currency: "INR" | "USD" = "INR";
  try {
    const body = await req.json();
    if (body?.currency === "USD") currency = "USD";
  } catch {
    /* no body — default INR */
  }

  if (!razorpayConfigured() && !DEV_MODE) {
    console.error("[mobile/create-order] Razorpay keys are not configured in production - order refused");
    return NextResponse.json({ error: PAYMENTS_UNAVAILABLE_MESSAGE }, { status: 503 });
  }

  // ── DEV BYPASS (local development only, no keys) ──
  if (DEV_MODE) {
    const currentPeriodEnd = new Date();
    currentPeriodEnd.setFullYear(currentPeriodEnd.getFullYear() + 1);

    await prisma.subscription.upsert({
      where: { userId },
      update: {
        status: "active",
        trialEnd: null,
        currentPeriodEnd,
        currency,
        ...startOfCycle(),
      },
      create: {
        userId,
        status: "active",
        currentPeriodEnd,
        currency,
        ...startOfCycle(),
      },
    });

    console.log(`[mobile/create-order DEV] activated for user ${userId}`);
    return NextResponse.json({ dev: true, success: true });
  }

  try {
    const { razorpay } = await import("@/lib/razorpay");

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, email: true },
    });

    if (!user) {
      // Stale token (user deleted) — tell the client to re-authenticate.
      return NextResponse.json(
        { error: "Session expired. Please sign in again.", code: "USER_NOT_FOUND" },
        { status: 401 },
      );
    }

    const sub = await prisma.subscription.findUnique({
      where: { userId },
      select: { status: true, razorpaySubscriptionId: true, trialEnd: true, currentPeriodEnd: true },
    });
    const gate = await checkCanBuyOrder(sub);
    if (!gate.ok) {
      return NextResponse.json(gate.body, { status: gate.status });
    }

    const amount = ORDER_AMOUNTS[currency];

    // ── Create a one-time Razorpay Order ──
    // Orders API doesn't need a customer record, doesn't need a plan,
    // doesn't need eMandate. Razorpay just takes a one-shot payment for
    // the amount + currency. This is what makes it work everywhere.
    const order = await razorpay.orders.create({
      amount,
      currency,
      receipt: `kruti_${userId}_${Date.now()}`.slice(0, 40),
      notes: { userId, source: "mobile", purpose: ORDER_PURPOSE },
    } as Parameters<typeof razorpay.orders.create>[0]);

    console.log(
      `[mobile/create-order] order=${order.id} amount=${amount} ${currency} user=${userId}`,
    );

    // The order /verify will accept for this user, and for how much. The
    // subscription row is deliberately left as it is until payment.
    await savePendingOrder(userId, { orderId: order.id, amount, currency });

    return NextResponse.json({
      orderId: order.id,
      keyId: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID,
      amount,
      currency,
      name: user.name ?? "User",
      email: user.email ?? "",
    });
  } catch (err: any) {
    console.error(
      "[mobile/create-order] Razorpay error:",
      err?.message ?? err,
      JSON.stringify(err?.error ?? {}),
    );
    return NextResponse.json(
      {
        // Generic to the client. "details" below is Razorpay's own
        // user-facing description, which is safe and useful; err.message
        // is not, so it stays in the log only.
        error: "Payment checkout failed",
        details: err?.error?.description ?? null,
      },
      { status: 500 },
    );
  }
}