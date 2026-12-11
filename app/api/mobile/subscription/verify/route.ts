/**
 * POST /api/mobile/subscription/verify
 *
 * Verifies a Razorpay ORDER payment (not a subscription payment).
 * Razorpay signs `${order_id}|${payment_id}` with the key secret;
 * we recompute that HMAC and compare. If it matches, we activate the
 * user's DB subscription for one month (from the current period end when
 * renewing early).
 *
 * Body:
 *   razorpay_order_id     — required
 *   razorpay_payment_id   — required
 *   razorpay_signature    — required
 *
 *   (We also accept razorpay_subscription_id as an alias for
 *   razorpay_order_id, so older clients don't break during rollout. It must
 *   still be an order_ id.)
 *
 * Auth: Bearer JWT (mobile).
 *
 * Place at: app/api/mobile/subscription/verify/route.ts
 */

import { NextRequest, NextResponse } from "next/server";
import { getMobileUserId } from "@/lib/mobileAuth";
import { verifyAndActivateOrder } from "@/lib/billing";

export async function POST(req: NextRequest) {
  const userId = await getMobileUserId(req);
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) ?? {};
  } catch {
    /* falls through to the missing-fields answer */
  }

  // All checks and the activation live in lib/billing.ts: id prefixes, the
  // signature, binding to the order create-order issued to THIS user, a
  // Razorpay payment fetch (status, order, amount, currency - 502 when
  // Razorpay cannot be reached), then one ledger transaction keyed on the
  // pay_ id. A renewal extends from the current period end.
  const result = await verifyAndActivateOrder({
    userId,
    orderId: body.razorpay_order_id || body.razorpay_subscription_id,
    paymentId: body.razorpay_payment_id,
    signature: body.razorpay_signature,
  });

  if (!result.ok) {
    return NextResponse.json(result.body, { status: result.status });
  }

  console.log(
    `[mobile/verify] activated user=${userId} until=${result.currentPeriodEnd?.toISOString() ?? "null"} (${result.outcome})`,
  );
  return NextResponse.json({
    success: true,
    currentPeriodEnd: result.currentPeriodEnd?.toISOString() ?? null,
  });
}
