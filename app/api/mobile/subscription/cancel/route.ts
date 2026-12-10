import { NextRequest, NextResponse } from "next/server";
import { getMobileUserId } from "@/lib/mobileAuth";
import { cancelAtPeriodEnd } from "@/lib/billing";

/**
 * POST /api/mobile/subscription/cancel
 *
 * Cancels at the end of the current billing cycle, exactly as the website's
 * /api/subscription/cancel does - the user keeps access until the period ends,
 * and the status only becomes "cancelled" when Razorpay's webhook fires.
 */
export async function POST(req: NextRequest) {
  try {
    const userId = await getMobileUserId(req);
    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // Shared with the website's cancel - see lib/billing.ts. A one-time order
    // (order_ id) has nothing at Razorpay to cancel: it just will not be
    // renewed, and access ends with currentPeriodEnd.
    const result = await cancelAtPeriodEnd(userId, "mobile/subscription/cancel");
    if (!result.ok) {
      return NextResponse.json(result.body, { status: result.status });
    }

    return NextResponse.json({ success: true, oneTime: !!result.oneTime });
  } catch (err) {
    console.error("[mobile/subscription/cancel] failed:", err);
    return NextResponse.json({ error: "Could not cancel subscription" }, { status: 500 });
  }
}
