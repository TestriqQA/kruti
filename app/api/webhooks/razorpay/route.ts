import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { razorpay, verifyWebhookSignature } from "@/lib/razorpay";
import { startOfCycle } from "@/lib/post-quota";
import { handleRefundProcessed } from "@/lib/billing";

/**
 * Razorpay Webhook handler.
 *
 * Configure in Razorpay Dashboard → Settings → Webhooks:
 *   URL:    https://your-domain.com/api/webhooks/razorpay
 *   Events: subscription.activated, subscription.charged,
 *           subscription.pending, subscription.halted,
 *           subscription.cancelled, subscription.completed,
 *           refund.processed
 *
 * refund.processed must be ticked in that list too - Razorpay only sends the
 * events selected there, and without it a refund made from the dashboard never
 * reaches handleRefundProcessed (lib/billing.ts) and the refunded app month
 * stays on the user's row.
 */
export async function POST(req: NextRequest) {
  const body = await req.text();
  const signature = req.headers.get("x-razorpay-signature");

  if (!signature) {
    return NextResponse.json(
      { error: "No x-razorpay-signature header" },
      { status: 400 }
    );
  }

  // Verify webhook signature
  if (!verifyWebhookSignature(body, signature)) {
    console.error("Razorpay webhook signature verification failed");
    return NextResponse.json(
      { error: "Invalid signature" },
      { status: 400 }
    );
  }

  let payload: {
    event: string;
    created_at?: number;
    payload: { subscription?: { entity: RazorpaySubscriptionEntity } } & Record<string, unknown>;
  };
  try {
    payload = JSON.parse(body);
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  // Refunds. Matched by name before anything else, so every subscription.*
  // event takes exactly the path it took before. Not subject to the late-event
  // rule below: a refund is final, and the refund-handled claim makes a late
  // or repeated delivery a no-op. A body of the wrong shape is answered 200
  // (a retry would send the same body); only a database failure answers 500,
  // so Razorpay retries it.
  if (payload?.event === "refund.processed") {
    try {
      const { outcome, detail } = await handleRefundProcessed(payload.payload);
      console.log(`[razorpay-webhook] refund.processed ${outcome}: ${detail}`);
    } catch (err) {
      console.error("Error processing Razorpay refund webhook:", err);
      return NextResponse.json({ error: "Webhook processing failed" }, { status: 500 });
    }
    return NextResponse.json({ received: true });
  }

  let event = payload.event;
  let subEntity = payload.payload?.subscription?.entity;

  if (!subEntity?.id) {
    // Not a subscription event we handle
    return NextResponse.json({ received: true });
  }

  const razorpaySubscriptionId = subEntity.id;

  // Late deliveries. This used to answer anything older than 5 minutes with a
  // 400 - but Razorpay RETRIES failed deliveries for up to a day, so one
  // outage or slow deploy meant a payment (charged / activated) was rejected
  // for good and the user stayed locked out after paying.
  //
  // A late event is still signed, so it is genuine - the only risk is that it
  // is stale (an old "activated" arriving after a cancel). So it is not
  // applied as sent: the subscription's live state is read from Razorpay and
  // that is applied instead. A stale replay then can only ever restate the
  // truth. If Razorpay cannot be reached, answer 500 so it retries later.
  let isLate = false;
  if (payload.created_at) {
    const ageMs = Date.now() - payload.created_at * 1000;
    if (ageMs > 5 * 60 * 1000) {
      isLate = true;
      try {
        const live = (await razorpay.subscriptions.fetch(
          razorpaySubscriptionId
        )) as unknown as RazorpaySubscriptionEntity;
        const liveEvent = eventForLiveStatus(live?.status);
        console.warn(
          `Razorpay webhook ${event} arrived late (${Math.round(ageMs / 1000)}s) - applying live status "${live?.status}" instead`
        );
        if (!liveEvent) return NextResponse.json({ received: true });
        event = liveEvent;
        subEntity = { ...live, id: razorpaySubscriptionId };
      } catch (err) {
        console.error("Razorpay webhook: could not fetch live subscription for a late event:", err);
        return NextResponse.json({ error: "Could not verify late webhook" }, { status: 500 });
      }
    }
  }

  try {
    switch (event) {
      case "subscription.activated":
      case "subscription.charged": {
        // Subscription is live & paid
        const currentPeriodEnd = subEntity.current_end
          ? new Date(subEntity.current_end * 1000)
          : null;

        // A paid cycle begins with its full allowance, so the counter resets
        // here - otherwise a Free-plan user who had already written posts and
        // then paid started their first paid month part-way through the count.
        //
        // The guard matters as much as the reset. subscription.charged fires
        // on every renewal and Razorpay RETRIES deliveries, so a redelivered
        // charge would otherwise hand back allowance the user had already
        // spent since. The reset is therefore attempted only on rows that are
        // not already on the cycle this event describes, which a redelivery
        // of an applied charge never matches.
        //
        // Each branch is written as a positive condition on purpose: NOT(...)
        // over a nullable column is SQL-unknown rather than true, and a
        // Free-plan row - the case this exists for - has no currentPeriodEnd.
        // A cancel-at-period-end subscription is still "active" at Razorpay,
        // so a late event must not turn the user's cancel_pending back into
        // active. A fresh activated/charged event is applied as before.
        const keepCancelPending = isLate ? { status: { not: "cancel_pending" } } : {};

        await prisma.subscription.updateMany({
          where: {
            razorpaySubscriptionId,
            ...keepCancelPending,
            OR: [
              { status: { not: "active" } },
              ...(currentPeriodEnd
                ? [
                    { currentPeriodEnd: null },
                    { currentPeriodEnd: { not: currentPeriodEnd } },
                  ]
                : []),
            ],
          },
          data: {
            status: "active",
            ...(currentPeriodEnd && { currentPeriodEnd }),
            trialEnd: null,
            ...startOfCycle(),
          },
        });

        // Whatever the guard skipped is an already-active row on this same
        // cycle; its status and period are still kept current, and only its
        // counter is left alone.
        await prisma.subscription.updateMany({
          where: { razorpaySubscriptionId, ...keepCancelPending },
          data: {
            status: "active",
            ...(currentPeriodEnd && { currentPeriodEnd }),
            trialEnd: null,
          },
        });
        break;
      }

      case "subscription.pending": {
        // Payment is pending (retry period)
        await prisma.subscription.updateMany({
          where: { razorpaySubscriptionId },
          data: { status: "past_due" },
        });
        break;
      }

      case "subscription.halted": {
        // All payment retries exhausted
        await prisma.subscription.updateMany({
          where: { razorpaySubscriptionId },
          data: { status: "unpaid" },
        });
        break;
      }

      case "subscription.cancelled":
      case "subscription.completed": {
        // Subscription ended
        await prisma.subscription.updateMany({
          where: { razorpaySubscriptionId },
          data: { status: "canceled" },
        });
        break;
      }

      default:
        // Ignore unhandled events
        break;
    }
  } catch (err) {
    console.error("Error processing Razorpay webhook:", err);
    return NextResponse.json(
      { error: "Webhook processing failed" },
      { status: 500 }
    );
  }

  return NextResponse.json({ received: true });
}

/**
 * The webhook event a subscription's live Razorpay status corresponds to.
 * "created" / "authenticated" (mandate set up, not yet charged) and
 * "paused" have no handler here, so a late event for them changes nothing.
 */
function eventForLiveStatus(status: string | undefined): string | null {
  switch (status) {
    case "active":
      return "subscription.activated";
    case "pending":
      return "subscription.pending";
    case "halted":
      return "subscription.halted";
    case "cancelled":
    case "completed":
    case "expired":
      return "subscription.cancelled";
    default:
      return null;
  }
}

// ── Type for Razorpay subscription entity ───────────────────────────────────
interface RazorpaySubscriptionEntity {
  id: string;
  plan_id?: string;
  customer_id?: string;
  status?: string;
  current_start?: number;
  current_end?: number;
  ended_at?: number;
  charge_at?: number;
  short_url?: string;
  has_scheduled_changes?: boolean;
  remaining_count?: number;
  paid_count?: number;
  notes?: Record<string, string>;
}
