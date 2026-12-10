import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { cancelAtPeriodEnd } from "@/lib/billing";

/**
 * Cancel a Razorpay subscription (at end of current billing cycle).
 * Cancels at the end of the current billing cycle.
 */
export async function POST() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Shared with mobile - see lib/billing.ts. Only a paid row can be
  // cancelled, and an order_ plan bought in the app is not sent to Razorpay's
  // subscription API (it would 500 there).
  const result = await cancelAtPeriodEnd(session.user.id, "subscription/cancel");
  if (!result.ok) {
    return NextResponse.json(result.body, { status: result.status });
  }

  return NextResponse.json({ success: true });
}
