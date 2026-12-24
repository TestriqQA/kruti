import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { subscriptionView } from "@/lib/subscription-check";

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const sub = await prisma.subscription.findUnique({
    where: { userId: session.user.id },
  });

  if (!sub) {
    // No row yet: the Free plan (subscriptionView adds `plan`).
    return NextResponse.json({ status: "none", ...subscriptionView(session.user), daysRemaining: 0 });
  }

  const now = new Date();

  return NextResponse.json({
    // `status` stays the stored value for existing readers; effectiveStatus /
    // hasAccess / plan apply the gate's rule (a lapsed paid row reads
    // "expired", and its plan is "free").
    status: sub.status,
    // role/email come from the session - no extra query for the bypass.
    ...subscriptionView({ ...session.user, subscription: sub }, now),
    // Kept for older clients only. Nothing counts down any more: every account
    // that is not paid is on the Free plan, which has no end date.
    trialEnd: null,
    currentPeriodEnd: sub.currentPeriodEnd?.toISOString() ?? null,
    daysRemaining: 0,
    razorpayCustomerId: sub.razorpayCustomerId ?? null,
    razorpaySubscriptionId: sub.razorpaySubscriptionId ?? null,
    currency: sub.currency ?? "INR",
  });
}
