import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { prisma } from "@/lib/prisma";
import { isEntitledNow } from "@/lib/subscription-check";
import { stopRecurringBilling, SubscriptionCancelError } from "@/lib/billing";

/** The statuses the app knows; anything else was a typo or a bad client. */
const STATUSES = new Set(["trialing", "active", "cancel_pending", "past_due", "unpaid", "canceled"]);
/** Longest single trial extension an admin can give in one step. */
const MAX_EXTEND_DAYS = 90;

/**
 * Whether a row is a paying subscription. Turning such a row into a trial cut
 * the user's allowance to the trial's, added the trial watermark to their
 * posts and locked them when the "trial" ended - while Razorpay kept charging.
 * By status, not by the Razorpay id: checkout writes a sub_ id onto a trial
 * row as soon as Subscribe is clicked, before any payment.
 */
const PAID_STATUSES = new Set(["active", "cancel_pending", "past_due", "unpaid"]);
function isPaid(sub: { status: string }): boolean {
  return PAID_STATUSES.has(sub.status);
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const { error } = await requireAdmin();
  if (error) return error;

  const body = await req.json().catch(() => ({}));
  const sub = await prisma.subscription.findUnique({ where: { id: params.id } });
  if (!sub) return NextResponse.json({ error: "Subscription not found" }, { status: 404 });

  const updateData: Record<string, unknown> = {};

  if ("status" in body) {
    if (typeof body.status !== "string" || !STATUSES.has(body.status)) {
      return NextResponse.json({ error: "Unknown subscription status" }, { status: 400 });
    }
    updateData.status = body.status;

    // Cancelling here used to change only our row: the user was locked out at
    // once while Razorpay kept charging the card, and the next renewal webhook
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

  if ("extendTrial" in body) {
    const days = body.extendTrial;
    if (!Number.isInteger(days) || days < 1 || days > MAX_EXTEND_DAYS) {
      return NextResponse.json({ error: `Trial extension must be 1 to ${MAX_EXTEND_DAYS} days` }, { status: 400 });
    }
    if (isPaid(sub)) {
      return NextResponse.json(
        { error: "This user has a paid subscription. Extending a trial would downgrade them to the trial's limits while they keep paying." },
        { status: 400 }
      );
    }
    // From the later of now and the current trial end: an old, past trial end
    // would otherwise give fewer days than the admin chose.
    const base = sub.trialEnd && sub.trialEnd > new Date() ? sub.trialEnd : new Date();
    const newEnd = new Date(base);
    newEnd.setDate(newEnd.getDate() + days);
    updateData.trialEnd = newEnd;
    if (!("status" in body)) updateData.status = "trialing";
  }

  if ("trialEnd" in body) {
    const at = new Date(body.trialEnd);
    if (Number.isNaN(at.getTime())) {
      return NextResponse.json({ error: "trialEnd is not a date" }, { status: 400 });
    }
    updateData.trialEnd = at;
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
