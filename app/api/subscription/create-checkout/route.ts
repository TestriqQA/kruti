import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { startOfCycle } from "@/lib/post-quota";
import { checkCanStartWebCheckout, ORDER_AMOUNTS } from "@/lib/billing";
import { PAYMENTS_UNAVAILABLE_MESSAGE, paymentsBypassed, razorpayConfigured } from "@/lib/razorpay";

/** Razorpay plan ids whose amount has been checked against the listed price. */
const verifiedPlans = new Set<string>();


export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Parse optional currency from body (default INR)
  let currency: "INR" | "USD" = "INR";
  try {
    const body = await req.json();
    if (body.currency === "USD") currency = "USD";
  } catch {
    // no body → default INR
  }

  // Production with no Razorpay keys: refuse. Never activate without payment.
  if (!razorpayConfigured() && !paymentsBypassed()) {
    console.error("[Checkout] Razorpay keys are not configured in production - checkout refused");
    return NextResponse.json({ error: PAYMENTS_UNAVAILABLE_MESSAGE }, { status: 503 });
  }

  // ── DEV BYPASS ─────────────────────────────────────────────────────────────
  // Local development only (paymentsBypassed): with no Razorpay keys, activate
  // at once so the app flow can be tested without a payment gateway.
  if (paymentsBypassed()) {
    const currentPeriodEnd = new Date();
    currentPeriodEnd.setFullYear(currentPeriodEnd.getFullYear() + 1);

    await prisma.subscription.upsert({
      where: { userId: session.user.id },
      update: {
        status: "active",
        trialEnd: null,
        currentPeriodEnd,
        currency,
        ...startOfCycle(),
      },
      create: {
        userId: session.user.id,
        status: "active",
        currentPeriodEnd,
        currency,
        ...startOfCycle(),
      },
    });

    console.log(`[DEV] Subscription activated for user ${session.user.id}`);
    return NextResponse.json({
      dev: true,
      redirectUrl: `${process.env.NEXTAUTH_URL ?? "http://localhost:3002"}/dashboard?subscribed=true`,
    });
  }
  // ── END DEV BYPASS ─────────────────────────────────────────────────────────

  try {
    const { razorpay, getPlanId, getOrCreateCustomerId } = await import("@/lib/razorpay");

    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      include: { subscription: true },
    });

    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    // A live one-time app plan, or a paid web subscription, must not be
    // overwritten by an unpaid sub_ id (see checkCanStartWebCheckout). Checked
    // before the customer lookup and every write, from the row loaded above -
    // no extra query.
    const gate = checkCanStartWebCheckout(user.subscription, user.timezone);
    if (!gate.ok) {
      return NextResponse.json(gate.body, { status: gate.status });
    }

    // Create or retrieve Razorpay Customer
    let customerId = user.subscription?.razorpayCustomerId;
    if (!customerId) {
      // Reuses the existing Razorpay customer when this email already has
      // one. Creating blindly failed every retry with "Customer already
      // exists for the merchant" - see getOrCreateCustomerId for why the
      // fail_existing flag that was meant to prevent that did nothing.
      customerId = await getOrCreateCustomerId(
        user.name ?? "User",
        user.email ?? undefined,
        session.user.id
      );

      // Upsert subscription row with customer ID
      if (user.subscription) {
        await prisma.subscription.update({
          where: { userId: session.user.id },
          data: { razorpayCustomerId: customerId, currency },
        });
      } else {
        // No row yet: the account is on the Free plan until the payment
        // arrives (verify-payment / the webhook move it to "active").
        await prisma.subscription.create({
          data: {
            userId: session.user.id,
            razorpayCustomerId: customerId,
            status: "free",
            currency,
          },
        });
      }
    }

    // Create Razorpay Subscription
    const planId = getPlanId(currency);

    // The amount charged comes from the Razorpay plan, not from this code, and
    // every page quotes the price in ORDER_AMOUNTS. If the two disagree (the
    // price was changed here but the plan id still points at the old plan, or
    // the other way round) the customer would be shown one amount and charged
    // another. Refuse instead. Checked once per plan per process: a match is
    // remembered, so later checkouts make no extra call. If Razorpay cannot be
    // asked, checkout goes ahead as it always did.
    if (!verifiedPlans.has(planId)) {
      let planAmount: number | null = null;
      try {
        const plan = await razorpay.plans.fetch(planId);
        planAmount = Number((plan as { item?: { amount?: number | string } })?.item?.amount);
      } catch (err) {
        console.error(`[Checkout] could not read plan ${planId} to check its amount:`, (err as Error).message);
      }
      if (planAmount !== null && Number.isFinite(planAmount)) {
        if (planAmount !== ORDER_AMOUNTS[currency]) {
          console.error(
            `[Checkout] plan ${planId} charges ${planAmount} but the listed ${currency} price is ${ORDER_AMOUNTS[currency]} - checkout refused. Point RAZORPAY_PLAN_ID_${currency} at a plan with the listed price.`
          );
          return NextResponse.json({ error: PAYMENTS_UNAVAILABLE_MESSAGE }, { status: 503 });
        }
        verifiedPlans.add(planId);
      }
    }
    console.log(`[Checkout] Creating subscription with planId=${planId}, customerId=${customerId}, currency=${currency}`);

    // customer_id is NOT a valid input to subscriptions.create - Razorpay links the
    // customer when the payer authorises in the checkout modal (it is auto-populated
    // on the subscription afterwards). total_count 120 (10y) is within Razorpay's
    // monthly cap of 1200, so it is fine as-is.
    const subscription = await razorpay.subscriptions.create({
      plan_id: planId,
      total_count: 120, // 10 years of monthly billing (Razorpay monthly cap: 1200)
      customer_notify: 1,
      notes: { userId: session.user.id, currency },
    } as Parameters<typeof razorpay.subscriptions.create>[0]);

    // Store the subscription + plan info. If this DB write fails we must NOT fail the
    // request: the Razorpay subscription already exists, so still return its id and let
    // verify-payment / the webhook reconcile the record. Otherwise a DB hiccup would
    // 500 the route and the checkout modal would never open.
    try {
      await prisma.subscription.update({
        where: { userId: session.user.id },
        data: {
          razorpaySubscriptionId: subscription.id,
          razorpayPlanId: planId,
          currency,
        },
      });
    } catch (dbErr) {
      console.error("[Checkout] Could not persist subscription id (continuing):", dbErr);
    }

    return NextResponse.json({
      subscriptionId: subscription.id,
      keyId: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID,
    });
  } catch (err: any) {
    console.error("[Checkout] Razorpay error:", err?.message ?? err, JSON.stringify(err?.error ?? {}));
    return NextResponse.json(
      { error: err?.message ?? "Payment checkout failed", details: err?.error?.description ?? null },
      { status: 500 }
    );
  }
}
