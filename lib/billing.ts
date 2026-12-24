import { prisma } from "@/lib/prisma";
import { PAYMENTS_UNAVAILABLE_MESSAGE, paymentsBypassed, razorpay, razorpayConfigured, verifyOrderSignature } from "@/lib/razorpay";
import { paymentRedeemedBy, redeemPayment } from "@/lib/payment-ledger";
import { startOfCycle } from "@/lib/post-quota";
import { PERIOD_GRACE_MS, isEntitledNow, isPaidPeriodRunning } from "@/lib/entitlement";

/**
 * Payment-proof checks and the mobile one-time-order lifecycle.
 *
 * Everything here exists because of three holes the audit confirmed:
 *
 *   1. Signature swap. Web checkout signs "pay_X|sub_Y" and mobile checkout
 *      signs "order_O|pay_P" with the same secret. A proof from one passed the
 *      other route with the ids swapped, and the ledger - keyed on whatever
 *      arrived in the payment-id field - saw a new key. One real payment, two
 *      activations. Fixed by strict id prefixes, binding the id to what the
 *      server issued to THIS user, and always keying the ledger on the pay_ id.
 *
 *   2. create-order wrote status "none" and the order id over the user's row
 *      before any money moved - overwriting the row's status, and detaching a live web
 *      recurring subscription from its webhooks (they match on
 *      razorpaySubscriptionId). The pending order now lives in AppSetting
 *      under "pending-order:<userId>" and the row is only touched on payment.
 *
 *   3. A one-time order bought "active" forever. Expiry is now enforced by
 *      lib/entitlement.ts; this file makes renewals extend from the current
 *      period end instead of from "now".
 */

// ── Plan amounts (smallest currency unit) ───────────────────────────────────

/** What one month of Content Pro costs as a one-time order. */
export const ORDER_AMOUNTS: Record<"INR" | "USD", number> = {
  INR: 129900, // ₹1,299.00
  USD: 1900, //  $19.00
};

/** The notes.purpose create-order stamps on every order it creates. */
export const ORDER_PURPOSE = "content_pro_monthly";

// ── Id formats ──────────────────────────────────────────────────────────────

const ID_TAIL = /^[A-Za-z0-9]+$/;

/** True when `value` is a Razorpay id of the given kind, e.g. ("pay", "pay_Abc"). */
export function isRazorpayId(value: unknown, prefix: "pay" | "order" | "sub" | "rfnd"): value is string {
  if (typeof value !== "string" || value.length > 64) return false;
  if (!value.startsWith(`${prefix}_`)) return false;
  return ID_TAIL.test(value.slice(prefix.length + 1));
}

// ── Pending orders ──────────────────────────────────────────────────────────

export interface PendingOrder {
  orderId: string;
  amount: number;
  currency: "INR" | "USD";
  createdAt: string;
}

export function pendingOrderKey(userId: string): string {
  return `pending-order:${userId}`;
}

/** Record the order a user is about to pay. One at a time; a new one replaces it. */
export async function savePendingOrder(userId: string, order: Omit<PendingOrder, "createdAt">): Promise<void> {
  const value = JSON.stringify({ ...order, createdAt: new Date().toISOString() });
  await prisma.appSetting.upsert({
    where: { key: pendingOrderKey(userId) },
    create: { key: pendingOrderKey(userId), value },
    update: { value },
  });
}

function parsePendingOrder(raw: string | null | undefined): PendingOrder | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<PendingOrder>;
    if (
      isRazorpayId(v.orderId, "order") &&
      typeof v.amount === "number" &&
      (v.currency === "INR" || v.currency === "USD")
    ) {
      return {
        orderId: v.orderId,
        amount: v.amount,
        currency: v.currency,
        createdAt: typeof v.createdAt === "string" ? v.createdAt : "",
      };
    }
  } catch {
    /* corrupt row reads as no pending order */
  }
  return null;
}

export async function readPendingOrder(userId: string): Promise<PendingOrder | null> {
  const row = await prisma.appSetting.findUnique({ where: { key: pendingOrderKey(userId) } });
  return parsePendingOrder(row?.value);
}

// ── Live web subscription ───────────────────────────────────────────────────

/** Razorpay subscription states in which it can still charge the customer. */
const LIVE_RAZORPAY_SUB_STATES = ["authenticated", "active", "pending"];

type GateResult =
  | { ok: true }
  | { ok: false; status: number; body: Record<string, unknown> };

/**
 * May this user buy a one-time mobile order right now?
 *
 * Refused (409) while a web RECURRING subscription is live: Razorpay keeps
 * charging it monthly, so an order on top would double-bill, and recording the
 * order would detach the row from the subscription's webhooks. They manage
 * that plan on the web.
 *
 *   - active / cancel_pending with a sub_ id and a running period → refuse
 *     without asking Razorpay; the row says it all.
 *   - free (or a legacy trialing row) / past_due, or a paid status past its
 *     grace, with a sub_ id →
 *     ambiguous (web checkout stores the sub_ id BEFORE payment, so an
 *     abandoned checkout looks like this too). Razorpay's live state decides;
 *     if it cannot be read, fail closed with 502 rather than risk a double
 *     charge.
 *   - anything else (no sub_ id, canceled, unpaid, an order-based plan) → allowed.
 *     An order-based active plan renewing early is the normal mobile renewal.
 */
export async function checkCanBuyOrder(sub: {
  status: string;
  razorpaySubscriptionId: string | null;
  trialEnd: Date | null;
  currentPeriodEnd: Date | null;
} | null): Promise<GateResult> {
  const refId = sub?.razorpaySubscriptionId;
  if (!sub || !refId || !refId.startsWith("sub_")) return { ok: true };

  const refuse: GateResult = {
    ok: false,
    status: 409,
    body: {
      error: "You already have a monthly subscription from the website. Manage it on kruti.io.",
      code: "WEB_SUBSCRIPTION_ACTIVE",
    },
  };

  const paid = sub.status === "active" || sub.status === "cancel_pending";
  if (paid && isEntitledNow(sub)) return refuse;

  // "free" is what a row is created as now; "trialing" is the same case on a
  // row written before the trial was removed.
  if (paid || sub.status === "free" || sub.status === "trialing" || sub.status === "past_due") {
    try {
      const live = await razorpay.subscriptions.fetch(refId);
      if (LIVE_RAZORPAY_SUB_STATES.includes(String(live?.status))) return refuse;
    } catch (err) {
      console.error(`[billing] could not read subscription ${refId} for create-order:`, err);
      return {
        ok: false,
        status: 502,
        body: { error: "Could not check your existing subscription. Please try again." },
      };
    }
  }

  return { ok: true };
}

/**
 * May this user start a web RECURRING checkout right now? The mirror of
 * checkCanBuyOrder, and pure: it reads only the row create-checkout already
 * loaded, so the gate costs no query and no Razorpay call.
 *
 * Refused (409) while a one-time app plan (order_ id) is still entitled.
 * create-checkout stores the new sub_ id BEFORE any payment, so letting it
 * through overwrote the live order id with an unpaid subscription: the app's
 * renew then answered WEB_SUBSCRIPTION_ACTIVE (checkCanBuyOrder saw a sub_ id
 * on an entitled paid row) and cancel asked Razorpay to cancel a subscription
 * nobody had paid for.
 *
 * The test is isEntitledNow() - grace included - not just the period end, so
 * the two gates agree: a checkout allowed inside the grace would recreate the
 * WEB_SUBSCRIPTION_ACTIVE lock on the app for those days. The date shown is
 * therefore the day checkout opens up again (period end + grace), worded as
 * "from" - not "until", which would contradict the period end the status
 * screens show.
 * Once the plan has lapsed the dead order id is simply replaced.
 *
 * Also refused (409) while a PAID web subscription (sub_ id, active or
 * cancel_pending, still entitled) is on the row - the same overwrite from the
 * other side: the new unpaid sub_ id replaced the paid one, so that
 * subscription's renewals and its cancel webhook no longer found the row, and
 * paying the new one charged the user twice for the same weeks.
 *   - active: they are already subscribed; nothing to buy.
 *   - cancel_pending: Settings and the dashboard send them to /subscribe (it
 *     only redirects "active" rows away), but the cancelled plan still runs to
 *     its period end. A new subscription now would bill on top of that, so
 *     they are told the plan stays active until then and that they can
 *     subscribe again once it ends. The period end shown is the one the status
 *     screens show (not + grace): the grace is a webhook-delay margin, not time
 *     the user is promised.
 * Still allowed: a Free-plan row holding an abandoned checkout's sub_ id,
 * past_due / unpaid / canceled (they need a new subscription), and any paid
 * row past its grace.
 */
export function checkCanStartWebCheckout(
  sub: {
    status: string;
    razorpaySubscriptionId: string | null;
    trialEnd: Date | null;
    currentPeriodEnd: Date | null;
  } | null,
  timeZone?: string | null,
  now: Date = new Date()
): GateResult {
  const refId = sub?.razorpaySubscriptionId;
  if (!sub || !refId) return { ok: true };
  const isOrder = refId.startsWith("order_");
  const isWebSub = refId.startsWith("sub_");
  if (!isOrder && !isWebSub) return { ok: true };
  const paid = sub.status === "active" || sub.status === "cancel_pending";
  if (!paid || !isEntitledNow(sub, now)) return { ok: true };

  if (isWebSub) {
    if (sub.status === "cancel_pending") {
      const until = sub.currentPeriodEnd ? ` until ${formatPlanDate(sub.currentPeriodEnd, timeZone)}` : "";
      return {
        ok: false,
        status: 409,
        body: {
          error: `Your cancelled monthly plan stays active${until}. You can subscribe again after it ends.`,
          code: "WEB_SUBSCRIPTION_ACTIVE",
        },
      };
    }
    return {
      ok: false,
      status: 409,
      body: {
        error: "You already have an active monthly subscription.",
        code: "WEB_SUBSCRIPTION_ACTIVE",
      },
    };
  }

  const from = sub.currentPeriodEnd
    ? ` from ${formatPlanDate(new Date(sub.currentPeriodEnd.getTime() + PERIOD_GRACE_MS), timeZone)}`
    : "";

  return {
    ok: false,
    status: 409,
    body: {
      error: `You already have an active plan from the app. You can switch to monthly billing${from || " after it ends"}.`,
      code: "APP_PLAN_ACTIVE",
    },
  };
}

/** A plan date as the user reads it, in their zone. */
function formatPlanDate(d: Date, timeZone?: string | null): string {
  const opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "long", year: "numeric" };
  try {
    return d.toLocaleDateString("en-IN", { ...opts, timeZone: timeZone || "Asia/Kolkata" });
  } catch {
    // A bad stored zone must not turn a refusal into a 500.
    return d.toLocaleDateString("en-IN", opts);
  }
}

// ── Web: subscription-id binding ────────────────────────────────────────────

/**
 * Is `subscriptionId` a subscription this server created for `userId`?
 *
 * The stored id is the normal answer. create-checkout deliberately carries on
 * when its DB write fails (so the checkout still opens), which leaves the row
 * without the id; for that case Razorpay's own record decides, via the
 * notes.userId create-checkout stamps on every subscription. If Razorpay cannot
 * be reached the payment is not activated (502) - the webhook still will be,
 * once the id is on the row.
 */
export async function checkWebSubscriptionOwnership(
  userId: string,
  subscriptionId: string
): Promise<GateResult> {
  const sub = await prisma.subscription.findUnique({
    where: { userId },
    select: { razorpaySubscriptionId: true },
  });
  if (sub?.razorpaySubscriptionId === subscriptionId) return { ok: true };

  try {
    const remote = await razorpay.subscriptions.fetch(subscriptionId);
    const owner = (remote?.notes as Record<string, unknown> | undefined)?.userId;
    if (owner === userId) return { ok: true };
  } catch (err) {
    console.error(`[billing] could not fetch subscription ${subscriptionId} for verify:`, err);
    return { ok: false, status: 502, body: { error: "Could not confirm the payment with Razorpay. Please try again." } };
  }

  console.error(`[billing] subscription ${subscriptionId} does not belong to user ${userId}`);
  return {
    ok: false,
    status: 400,
    body: { error: "This payment does not match your checkout.", code: "SUBSCRIPTION_MISMATCH" },
  };
}

// ── Mobile: order verification + activation ─────────────────────────────────

export type OrderVerifyResult =
  | { ok: true; currentPeriodEnd: Date | null; outcome: string }
  | { ok: false; status: number; body: Record<string, unknown> };

function fail(status: number, error: string, code?: string): OrderVerifyResult {
  return { ok: false, status, body: code ? { error, code } : { error } };
}

/** One calendar month after `from`, the same arithmetic the routes always used. */
function plusOneMonth(from: Date): Date {
  const d = new Date(from.getTime());
  d.setMonth(d.getMonth() + 1);
  return d;
}

/**
 * Verify a one-time order payment from the mobile app and activate it.
 *
 * Every check is there for a reason:
 *   - id prefixes: closes the cross-format signature swap (see top of file).
 *   - signature: the proof is genuine.
 *   - ledger read: an app retry after success is answered "already done" -
 *     the pending order it would be checked against is gone by then.
 *   - order binding: the order is the one create-order issued to THIS user
 *     (the pending key; or, for an order the pending key no longer names -
 *     replaced by a second tap, or created before this deploy - Razorpay's
 *     order record with notes.userId = this user).
 *   - payment fetch: Razorpay says this payment is captured/authorized, for
 *     this order, for the plan's amount and currency. Fail closed (502) when
 *     Razorpay cannot be reached: nothing is activated on an unconfirmed
 *     payment, and the app can retry.
 *   - capture: an authorized payment is captured here first, and activation
 *     waits for "captured" - an uncaptured one is auto-refunded by Razorpay.
 * Then one transaction claims the pay_ id and activates.
 */
export async function verifyAndActivateOrder(input: {
  userId: string;
  orderId: unknown;
  paymentId: unknown;
  signature: unknown;
}): Promise<OrderVerifyResult> {
  const { userId } = input;
  const { orderId, paymentId, signature } = input;

  if (!isRazorpayId(orderId, "order") || !isRazorpayId(paymentId, "pay") || typeof signature !== "string" || !signature) {
    return fail(400, "Missing or malformed payment verification fields", "INVALID_PAYMENT_FIELDS");
  }

  if (!process.env.RAZORPAY_KEY_SECRET) {
    console.error("[billing] RAZORPAY_KEY_SECRET missing");
    return fail(500, "Server misconfigured");
  }

  if (!verifyOrderSignature({ razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature })) {
    console.error(`[billing] order signature mismatch for user ${userId} order ${orderId}`);
    return fail(400, "Invalid payment signature");
  }

  // Retry after a successful activation.
  const redeemedBy = await paymentRedeemedBy(paymentId);
  if (redeemedBy) {
    if (redeemedBy !== userId) {
      return fail(409, "This payment has already been used on another account.");
    }
    const sub = await prisma.subscription.findUnique({
      where: { userId },
      select: { currentPeriodEnd: true },
    });
    return { ok: true, currentPeriodEnd: sub?.currentPeriodEnd ?? null, outcome: "already-redeemed" };
  }

  // Which order, for how much. The pending key first; Razorpay's order record
  // as the fallback, bound to this user by the notes create-order wrote.
  let expected: { amount: number; currency: "INR" | "USD" } | null = null;
  const pending = await readPendingOrder(userId);
  if (pending?.orderId === orderId) {
    expected = { amount: pending.amount, currency: pending.currency };
  } else {
    try {
      const order = await razorpay.orders.fetch(orderId);
      const notes = (order?.notes ?? {}) as Record<string, unknown>;
      const currency = order?.currency === "USD" ? "USD" : order?.currency === "INR" ? "INR" : null;
      if (notes.userId === userId && notes.purpose === ORDER_PURPOSE && currency) {
        expected = { amount: ORDER_AMOUNTS[currency], currency };
      }
    } catch (err) {
      console.error(`[billing] could not fetch order ${orderId}:`, err);
      return fail(502, "Could not confirm the payment with Razorpay. Please try again.");
    }
    if (!expected) {
      console.error(`[billing] order ${orderId} was not issued to user ${userId}`);
      return fail(400, "This payment does not match your checkout.", "ORDER_MISMATCH");
    }
  }

  // Razorpay's word on the payment itself.
  let paymentStatus: string | undefined;
  try {
    const payment = await razorpay.payments.fetch(paymentId);
    paymentStatus = payment?.status;
    const okStatus = paymentStatus === "captured" || paymentStatus === "authorized";
    const sameOrder = payment?.order_id === orderId;
    const sameAmount = Number(payment?.amount) === expected.amount;
    const sameCurrency = payment?.currency === expected.currency;
    if (!okStatus || !sameOrder || !sameAmount || !sameCurrency) {
      console.error(
        `[billing] payment ${paymentId} refused for user ${userId}: status=${payment?.status} ` +
          `order=${payment?.order_id}/${orderId} amount=${payment?.amount}/${expected.amount} ` +
          `currency=${payment?.currency}/${expected.currency}`
      );
      return fail(400, "This payment could not be confirmed for your plan.", "PAYMENT_MISMATCH");
    }
  } catch (err) {
    console.error(`[billing] could not fetch payment ${paymentId}:`, err);
    return fail(502, "Could not confirm the payment with Razorpay. Please try again.");
  }

  // Only a CAPTURED payment buys a month. An "authorized" one is money held,
  // not taken: if nobody captures it, Razorpay refunds it automatically -
  // and activating on authorized left the user with the month AND the refund.
  // So this server captures it, for exactly the amount and currency checked
  // above, and activates only when Razorpay answers "captured".
  //
  // This branch is the only place the extra Razorpay call happens; a payment
  // already captured (auto-capture on) goes straight through as before. If the
  // capture fails nothing is activated and the ledger is untouched, so the
  // app's retry with the same payload starts clean: by then the payment is
  // either captured (a concurrent retry, or Razorpay's own auto-capture won
  // the race) and passes the fetch above, or this capture is tried again.
  if (paymentStatus === "authorized") {
    let capturedStatus: string | undefined;
    try {
      const captured = await razorpay.payments.capture(paymentId, expected.amount, expected.currency);
      capturedStatus = captured?.status;
    } catch (err) {
      console.error(`[billing] could not capture payment ${paymentId} for user ${userId}:`, err);
    }
    // A failed capture is most often a lost race: account-level auto-capture
    // (or a concurrent retry) took the payment between our fetch and our
    // capture, and Razorpay answers "already captured" with an error. The
    // money is taken then, and answering 502 would leave a paid user without
    // the month unless the app happens to retry - so ask Razorpay once more,
    // in this rare branch only. Order, amount and currency were checked above
    // and do not change on capture; only the status is read here.
    if (capturedStatus !== "captured") {
      try {
        const again = await razorpay.payments.fetch(paymentId);
        capturedStatus = again?.status;
      } catch (err) {
        console.error(`[billing] could not re-read payment ${paymentId} after capture:`, err);
      }
    }
    if (capturedStatus !== "captured") {
      console.error(`[billing] payment ${paymentId} for user ${userId} not captured: status=${capturedStatus}`);
      return fail(502, "Your payment is still being confirmed. Please try again in a moment.", "PAYMENT_NOT_CAPTURED");
    }
  }

  const currency = expected.currency;
  let currentPeriodEnd: Date | null = null;

  const redemption = await redeemPayment(paymentId, userId, async (tx) => {
    const now = new Date();
    const cur = await tx.subscription.findUnique({ where: { userId } });

    // Early renewal extends the running month; a lapsed or first purchase
    // starts from now. A NULL period end on a paid row is "running" with no
    // date to extend from, so it starts from now too.
    const running = isPaidPeriodRunning(cur, now);
    const base =
      running && cur?.currentPeriodEnd && cur.currentPeriodEnd > now ? cur.currentPeriodEnd : now;
    currentPeriodEnd = plusOneMonth(base);

    // The 30-post window resets only when a new paid stretch begins (first
    // purchase from the Free plan, or after the month ran out). An early renewal
    // leaves it alone: the rolling 30-day window gives the next allowance on
    // schedule, and resetting it here would hand out 30 extra posts the
    // moment someone paid a few days early.
    const cycle = running ? {} : startOfCycle(now);

    // A live web subscription keeps its sub_ id so its webhooks still find the
    // row. create-order refuses that case; this covers a web checkout that
    // completed between create-order and here.
    //
    // Only while that row is still entitled. A paid row past its grace is the
    // case create-order let through after Razorpay said the subscription is
    // no longer live (or an abandoned web checkout over a lapsed plan): keeping
    // that dead sub_ id would let a late "cancelled" webhook for it wipe the
    // month just bought here.
    const keepWebRef =
      !!cur?.razorpaySubscriptionId?.startsWith("sub_") &&
      (cur.status === "active" || cur.status === "cancel_pending") &&
      isEntitledNow(cur, now);
    if (keepWebRef) {
      console.warn(`[billing] user ${userId} paid order ${orderId} while a web subscription is live`);
    }

    await tx.subscription.upsert({
      where: { userId },
      create: {
        userId,
        razorpaySubscriptionId: orderId,
        status: "active",
        currency,
        trialEnd: null,
        currentPeriodEnd,
        ...startOfCycle(now),
      },
      update: {
        ...(keepWebRef ? {} : { razorpaySubscriptionId: orderId }),
        status: "active",
        currency,
        trialEnd: null,
        currentPeriodEnd,
        ...cycle,
      },
    });

    // The pending key is spent - unless it already names a newer order.
    const key = pendingOrderKey(userId);
    const row = await tx.appSetting.findUnique({ where: { key } });
    if (!row || parsePendingOrder(row.value)?.orderId === orderId) {
      await tx.appSetting.deleteMany({ where: { key } });
    }
  });

  if (redemption.outcome === "taken") {
    return fail(409, "This payment has already been used on another account.");
  }
  if (redemption.outcome === "already-redeemed") {
    const sub = await prisma.subscription.findUnique({
      where: { userId },
      select: { currentPeriodEnd: true },
    });
    currentPeriodEnd = sub?.currentPeriodEnd ?? null;
  }

  return { ok: true, currentPeriodEnd, outcome: redemption.outcome };
}

// ── Refunds (webhook refund.processed) ──────────────────────────────────────

/**
 * A refund made from the Razorpay dashboard used to change nothing here: the
 * month an app order bought stayed on the row, so the user kept the product
 * AND the money. This takes the refunded month back.
 *
 *   - Only a FULL refund revokes. A partial refund is a goodwill credit or a
 *     price correction, not "undo this purchase", so it is logged only.
 *   - App one-time orders: currentPeriodEnd moves back one month, never below
 *     now - so refunding an early renewal removes only the month it bought and
 *     the running one stays. When nothing is left (the refunded month was the
 *     only live one) the row becomes "canceled", because a paid row with
 *     end = now would still get PERIOD_GRACE_MS from isEntitledNow() - three
 *     more days on a refunded purchase.
 *   - Web recurring payments are NOT revoked here. A refund does not stop the
 *     Razorpay subscription: it stays "active" and charges again next cycle,
 *     and subscription.charged would put the period straight back. Whether a
 *     refunded charge also ends the plan is the merchant's call, and the way to
 *     make it is to cancel the subscription in the dashboard - which arrives as
 *     subscription.cancelled and is handled already. Guessing here would either
 *     fight that event or cut off a user who was refunded as a courtesy.
 *   - Idempotent: the refund id is claimed as "refund-handled:<rfnd_id>" in
 *     AppSetting (PRIMARY KEY, like the payment ledger) in the SAME
 *     transaction as the update, so a webhook retry cannot subtract twice and
 *     a failed update releases the claim for the retry.
 *
 * Shape problems return a result (the route answers 200 - Razorpay would only
 * retry the same bad body). Database errors throw, so the route answers 500 and
 * Razorpay retries; the claim makes that retry safe.
 */
export type RefundOutcome =
  | "ignored"
  | "partial"
  | "web-subscription"
  | "unknown-payment"
  | "already-handled"
  | "nothing-to-revoke"
  | "revoked"
  | "ended";

function refundHandledKey(refundId: string): string {
  return `refund-handled:${refundId}`;
}

/** One calendar month before `from` - the inverse of plusOneMonth. */
function minusOneMonth(from: Date): Date {
  const d = new Date(from.getTime());
  d.setMonth(d.getMonth() - 1);
  return d;
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return typeof v === "object" && v !== null ? (v as Record<string, unknown>) : null;
}

/** Thrown inside the transaction when the row moved under us; rolls the claim back. */
class RowChangedError extends Error {}

export async function handleRefundProcessed(
  eventPayload: unknown
): Promise<{ outcome: RefundOutcome; detail: string }> {
  const p = asRecord(eventPayload);
  const refund = asRecord(asRecord(p?.refund)?.entity);
  const payment = asRecord(asRecord(p?.payment)?.entity);

  const refundId = refund?.id;
  const paymentId = refund?.payment_id ?? payment?.id;
  if (!isRazorpayId(refundId, "rfnd") || !isRazorpayId(paymentId, "pay")) {
    return { outcome: "ignored", detail: "missing refund or payment id" };
  }
  // Full-vs-partial needs the payment's amount; without the entity it cannot
  // be told, so nothing is revoked (and it is not mislabelled "partial").
  if (!payment) {
    return { outcome: "ignored", detail: `refund ${refundId} on ${paymentId}: no payment entity in payload` };
  }
  if (payment.id !== undefined && payment.id !== paymentId) {
    return { outcome: "ignored", detail: `refund ${refundId}: payment entity ${String(payment.id)} != ${paymentId}` };
  }

  // Full or partial. The payment's own amount_refunded also catches the last
  // of several partial refunds that together refund everything.
  const paymentAmount = Number(payment?.amount);
  const refundAmount = Number(refund?.amount);
  const amountRefunded = Number(payment?.amount_refunded);
  const full =
    Number.isFinite(paymentAmount) &&
    paymentAmount > 0 &&
    (refundAmount === paymentAmount || (Number.isFinite(amountRefunded) && amountRefunded >= paymentAmount));
  if (!full) {
    return {
      outcome: "partial",
      detail: `refund ${refundId} on ${paymentId}: ${refundAmount}/${paymentAmount} (refunded so far ${amountRefunded}) - not a full refund, access unchanged`,
    };
  }

  // A subscription charge carries its invoice (and subscription) id; an app
  // order payment carries neither. Decided from the payload, so this branch
  // costs no query.
  const invoiceId = payment?.invoice_id;
  const subscriptionId = payment?.subscription_id;
  if (invoiceId || subscriptionId) {
    return {
      outcome: "web-subscription",
      detail: `full refund ${refundId} of subscription payment ${paymentId} (subscription ${String(subscriptionId ?? "?")}, invoice ${String(invoiceId ?? "?")}) - access left to subscription.* events; cancel the subscription in Razorpay to end it`,
    };
  }
  if (!isRazorpayId(payment?.order_id, "order")) {
    return { outcome: "ignored", detail: `refund ${refundId} on ${paymentId}: not an order payment` };
  }

  // Who it was redeemed by. Payments never redeemed here (another product on
  // the same Razorpay account, an order that was never verified) are not ours.
  const userId = await paymentRedeemedBy(paymentId);
  if (!userId) {
    return { outcome: "unknown-payment", detail: `refund ${refundId}: payment ${paymentId} is not in the ledger` };
  }

  try {
    return await prisma.$transaction(async (tx) => {
      // The claim first: on a retry it throws P2002 and nothing below runs.
      await tx.appSetting.create({ data: { key: refundHandledKey(refundId), value: `${paymentId}|${userId}` } });

      const cur = await tx.subscription.findUnique({
        where: { userId },
        select: { status: true, currentPeriodEnd: true, razorpaySubscriptionId: true },
      });
      const paid = cur?.status === "active" || cur?.status === "cancel_pending";
      if (!cur || !paid || !cur.currentPeriodEnd) {
        // Nothing paid to take back (already canceled / expired, or a legacy
        // row with no period end). The claim still commits: handled.
        return {
          outcome: "nothing-to-revoke" as const,
          detail: `refund ${refundId} for user ${userId}: row is ${cur?.status ?? "missing"}, period end ${cur?.currentPeriodEnd?.toISOString() ?? "none"}`,
        };
      }

      const now = new Date();
      const reduced = minusOneMonth(cur.currentPeriodEnd);
      const stillPaid = reduced > now;

      // A web subscription can still be live on this row (an order bought
      // while it ran keeps its sub_ id - see verifyAndActivateOrder). Its own
      // webhooks own the status then, so only the period is pulled back.
      const keepStatus = stillPaid || !!cur.razorpaySubscriptionId?.startsWith("sub_");

      // Guarded on the period just read: a renewal committing at the same
      // moment makes this match nothing, and the throw rolls the claim back so
      // Razorpay's retry recomputes from the new period.
      const updated = await tx.subscription.updateMany({
        where: { userId, currentPeriodEnd: cur.currentPeriodEnd },
        data: {
          currentPeriodEnd: stillPaid ? reduced : now,
          ...(keepStatus ? {} : { status: "canceled" }),
        },
      });
      if (updated.count !== 1) throw new RowChangedError(`subscription for ${userId} changed during refund ${refundId}`);

      return stillPaid
        ? {
            outcome: "revoked" as const,
            detail: `refund ${refundId} for user ${userId}: period end ${cur.currentPeriodEnd.toISOString()} -> ${reduced.toISOString()}`,
          }
        : {
            outcome: "ended" as const,
            detail: `refund ${refundId} for user ${userId}: refunded month was the last one, access ends now${keepStatus ? " (web subscription status kept)" : " (canceled)"}`,
          };
    });
  } catch (err) {
    const code = asRecord(err)?.code;
    if (code === "P2002") {
      return { outcome: "already-handled", detail: `refund ${refundId} was handled before` };
    }
    throw err;
  }
}

// ── Cancel ──────────────────────────────────────────────────────────────────

/**
 * Cancel at the end of the current period - shared by web and mobile.
 *
 *   - Only a paid row (active / cancel_pending) can be cancelled. Cancelling
 *     used to work on any row with a Razorpay reference, and cancel_pending
 *     with no period end is entitled - so a Free-plan user with an abandoned
 *     checkout, or a "none" row from an unpaid order, could "cancel" their way
 *     into open-ended access.
 *   - sub_ ids are cancelled at Razorpay (cancel_at_cycle_end); the webhook
 *     moves the row to canceled when the cycle ends.
 *   - order_ ids have nothing at Razorpay to cancel: a one-time order never
 *     renews. The row becomes cancel_pending and access ends with
 *     currentPeriodEnd (lib/entitlement.ts), with no webhook needed.
 *   - past_due / unpaid sub_ rows (failed renewal) are cancelled immediately
 *     and become canceled - see the branch below.
 */
export async function cancelAtPeriodEnd(userId: string, logTag: string): Promise<GateResult & { oneTime?: boolean }> {
  const sub = await prisma.subscription.findUnique({
    where: { userId },
    select: { razorpaySubscriptionId: true, status: true },
  });

  const refId = sub?.razorpaySubscriptionId;

  const hasKeys = razorpayConfigured();
  // Production with no keys: a cancel that cannot reach Razorpay must not be
  // recorded as done - the card would keep being charged.
  if (!hasKeys && !paymentsBypassed() && refId?.startsWith("sub_") && sub?.status !== "cancel_pending") {
    console.error(`[${logTag}] Razorpay keys are not configured in production - cancel refused`);
    return { ok: false, status: 503, body: { error: PAYMENTS_UNAVAILABLE_MESSAGE } };
  }

  // A failed web renewal (past_due = Razorpay still retrying the card,
  // unpaid = halted, can resume if the card is fixed) is still a live
  // subscription at Razorpay. The user must be able to stop it - refusing
  // here would leave them being charged with no way out. There is no paid
  // period left to run out, so it is cancelled immediately and the row goes
  // straight to canceled: never cancel_pending, which would grant access.
  if (sub && refId?.startsWith("sub_") && (sub.status === "past_due" || sub.status === "unpaid")) {
    if (hasKeys) {
      try {
        // Second argument false = cancel now, not at cycle end.
        await razorpay.subscriptions.cancel(refId, false);
      } catch (err) {
        console.error(`[${logTag}] Razorpay cancel error:`, err);
        return { ok: false, status: 500, body: { error: "Failed to cancel subscription with Razorpay" } };
      }
    }
    await prisma.subscription.updateMany({
      where: { userId, status: sub.status },
      data: { status: "canceled" },
    });
    console.log(`[${logTag}] cancelled failed-renewal subscription for user ${userId} (${sub.status})`);
    return { ok: true, oneTime: false };
  }

  if (!sub || !refId || (sub.status !== "active" && sub.status !== "cancel_pending")) {
    return { ok: false, status: 400, body: { error: "No active Razorpay subscription found" } };
  }

  const oneTime = !refId.startsWith("sub_");

  // Already cancelled: a second tap is success, not a second Razorpay call
  // (which Razorpay may reject for a subscription already set to end).
  if (sub.status === "cancel_pending") return { ok: true, oneTime };

  if (hasKeys && !oneTime) {
    try {
      // Second argument = cancel_at_cycle_end.
      await razorpay.subscriptions.cancel(refId, true);
    } catch (err) {
      console.error(`[${logTag}] Razorpay cancel error:`, err);
      return { ok: false, status: 500, body: { error: "Failed to cancel subscription with Razorpay" } };
    }
  }

  await prisma.subscription.update({
    where: { userId },
    data: { status: "cancel_pending" },
  });

  console.log(`[${logTag}] cancel requested for user ${userId} (${oneTime ? "one-time order" : "recurring"})`);
  return { ok: true, oneTime };
}

/** Deleting the account was refused because its subscription could not be stopped first. */
export class SubscriptionCancelError extends Error {}

/** Razorpay states in which a subscription can never charge the card again. */
const STOPPED_AT_RAZORPAY = new Set(["cancelled", "completed", "expired", "created"]);

/**
 * Stops a user's recurring Razorpay subscription for good, before their
 * account is erased. Deleting our rows does not touch Razorpay: without this a
 * deleted user (or a Free-plan user whose card was authorised at checkout) would
 * keep being charged, with no account left to cancel from.
 *
 * Cancels immediately, not at cycle end: there is no account left to use the
 * rest of the period. A subscription Razorpay already shows as stopped counts
 * as done (a second cancel is rejected there). Any other failure throws
 * SubscriptionCancelError, and the caller must not erase: an account that
 * still exists can be retried, a charge with no account cannot be undone.
 * One-time orders (order ids, not sub_) never renew and are left alone.
 */
export async function stopRecurringBilling(userId: string, logTag: string): Promise<void> {
  const sub = await prisma.subscription.findUnique({
    where: { userId },
    select: { razorpaySubscriptionId: true, status: true },
  });
  const refId = sub?.razorpaySubscriptionId;
  // A row we show as "canceled" is still asked about: an admin cancel used to
  // change only our row, so Razorpay can still be charging a canceled user.
  // Razorpay reports an ended subscription as stopped, which counts as done.
  if (!sub || !refId?.startsWith("sub_")) return;

  if (!razorpayConfigured()) {
    // Production: erasing now would leave a subscription charging a card with
    // no account to cancel it from. Refuse, like any other failed cancel.
    if (!paymentsBypassed()) {
      throw new SubscriptionCancelError(`Razorpay keys are not configured - subscription ${refId} of user ${userId} could not be cancelled`);
    }
    console.warn(`[${logTag}] no Razorpay keys configured - subscription ${refId} of user ${userId} not cancelled`);
    return;
  }

  try {
    await razorpay.subscriptions.cancel(refId, false);
    console.log(`[${logTag}] cancelled subscription for user ${userId} before erasure`);
    return;
  } catch (err) {
    // Already ended at Razorpay (or never started): nothing left to charge.
    let state = "";
    try {
      state = String((await razorpay.subscriptions.fetch(refId)).status ?? "");
    } catch (fetchErr) {
      // Razorpay does not know this id under the current keys (a test-mode
      // subscription on a shared database, another account): it cannot charge
      // anyone through these keys, and refusing would block the erasure for
      // good. A network or server error is different and still refuses.
      const e = fetchErr as { statusCode?: number; error?: { description?: string } };
      if ((e?.statusCode === 400 || e?.statusCode === 404) && /does not exist/i.test(e?.error?.description ?? "")) {
        console.warn(`[${logTag}] subscription ${refId} of user ${userId} is unknown to Razorpay - erasing anyway`);
        return;
      }
      console.error(`[${logTag}] Razorpay fetch error:`, fetchErr);
    }
    if (STOPPED_AT_RAZORPAY.has(state)) {
      console.log(`[${logTag}] subscription of user ${userId} already ${state} at Razorpay`);
      return;
    }
    console.error(`[${logTag}] Razorpay cancel error (state "${state}"):`, err);
    throw new SubscriptionCancelError("Could not cancel the subscription with Razorpay");
  }
}
