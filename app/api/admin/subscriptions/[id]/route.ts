import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { prisma } from "@/lib/prisma";
import { isEntitledNow } from "@/lib/subscription-check";
import { stopRecurringBilling, SubscriptionCancelError } from "@/lib/billing";

/**
 * The statuses an admin may SET; anything else was a typo or a bad client.
 *
 * "trialing" is not here: the 7-day trial was removed. Old rows still carry
 * that word and still load (it reads as the Free plan), but nothing writes it.
 * "free" is not here either: the way to end a paid plan is "canceled", which
 * stops the Razorpay subscription first, and a canceled row is on the Free
 * plan already. One path that ends billing is safer than two.
 */
const STATUSES = new Set(["active", "cancel_pending", "past_due", "unpaid", "canceled"]);

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const { error } = await requireAdmin();
  if (error) return error;

  const body = await req.json().catch(() => ({}));

  // Sent only by a page loaded before the trial was removed. Refused before
  // anything else, so a request that also carries a status changes nothing.
  if ("extendTrial" in body || "trialEnd" in body) {
    return NextResponse.json({ error: "The free trial no longer exists" }, { status: 400 });
  }

  const sub = await prisma.subscription.findUnique({ where: { id: params.id } });
  if (!sub) return NextResponse.json({ error: "Subscription not found" }, { status: 404 });

  const updateData: Record<string, unknown> = {};

  if ("status" in body) {
    if (typeof body.status !== "string" || !STATUSES.has(body.status)) {
      return NextResponse.json({ error: "Unknown subscription status" }, { status: 400 });
    }
    updateData.status = body.status;

    // Cancelling here used to change only our row: the user lost the paid plan
    // at once while Razorpay kept charging the card, and the next renewal webhook
    // quietly made the row active again. Stop the Razorpay subscription first;
    // if that fails, change nothing.
    // A cancel_pending subscription is already set to end at Razorpay (cycle
    // end): it charges nothing more, and Razorpay may refuse a second cancel.
    if (body.status === "canceled" && sub.status !== "canceled" && sub.status !== "cancel_pending") {
      try {
        await stopRecurringBilling(sub.userId, "admin/cancel");
      } catch (err) {
        if (err instanceof SubscriptionCancelError) {
          return NextResponse.json(
            { error: "Razorpay did not cancel this subscription, so nothing was changed. Try again, or cancel it in the Razorpay dashboard first." },
            { status: 502 }
          );
        }
        throw err;
      }
    }

    // Gates now read currentPeriodEnd as well as status (lib/entitlement.ts).
    // An admin setting a lapsed row back to a paid status meant "give access"
    // before that change; with the old, past period end left on the row the
    // grant would silently do nothing. Clear the ended period so it means the
    // same as it always did. A running period (or a lifetime 2099) is kept.
    if (body.status === "active" || body.status === "cancel_pending") {
      if (sub.currentPeriodEnd && !isEntitledNow({ status: body.status, currentPeriodEnd: sub.currentPeriodEnd })) {
        updateData.currentPeriodEnd = null;
      }
    }
  }

  if (Object.keys(updateData).length === 0) {
    return NextResponse.json({ error: "Nothing to change" }, { status: 400 });
  }

  const updated = await prisma.subscription.update({
    where: { id: params.id },
    data: updateData,
    include: {
      user: { select: { id: true, name: true, email: true } },
    },
  });

  console.log(`[admin/subscriptions] ${params.id}: ${JSON.stringify(Object.keys(updateData))}`);
  return NextResponse.json(updated);
}
