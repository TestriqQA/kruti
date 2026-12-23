"use client";

import { useCallback, useEffect, useState } from "react";
import { Lock, Loader2, X, Check, Sparkles, Gift } from "lucide-react";
import { useCheckout, PRICE, type Currency } from "@/hooks/useCheckout";
import { cn } from "@/lib/utils";

/** Same wording as the plans on the landing page and /subscribe. */
const INCLUDED = [
  "30 AI-generated posts every 30 days",
  "AI images and carousels for every post",
  "Scheduling and auto-publishing to LinkedIn",
  "Monthly newsletters",
];

/**
 * The trial, shown beside the paid plan as on the landing page and /subscribe.
 * Anyone who sees this lock has already had it - one trial per account - so it
 * is information, not an option.
 */
const TRIAL_INCLUDED = [
  "Up to 7 AI-generated posts",
  "AI images and carousels",
  "Scheduling and auto-publishing",
  "No credit card needed",
];

/**
 * Attribute that opts an element out of the lock. Anything inside a node marked
 * with it still works normally - used for the sign-out control and for this
 * dialog's own buttons.
 */
export const ALLOW_WHEN_LOCKED = "data-allow-when-locked";

const INTERACTIVE = 'a, button, input, select, textarea, [role="button"], [role="link"]';

/**
 * Paywall for users whose trial ran out (or whose subscription lapsed).
 *
 * The dashboard stays visible and scrollable - the user can look at what they
 * built - but it is inert in practice: clicking any link or button is swallowed
 * and this dialog comes up instead. Closing it returns to the dashboard, and the
 * next interaction brings it straight back.
 *
 * Signing out is deliberately exempt (see ALLOW_WHEN_LOCKED on the sidebar
 * button), so the user is never trapped.
 *
 * This is UX, not security: the listener can be removed from devtools, so every
 * route that writes checks the subscription server-side too.
 */
export default function SubscriptionLock({ reason }: { reason: string }) {
  const { loading, currency, setCurrency, subscribe } = useCheckout();
  const [open, setOpen] = useState(false);

  const block = useCallback((e: Event) => {
    const target = e.target as Element | null;
    if (!target || typeof target.closest !== "function") return;

    // Explicitly allowed (sign out, this dialog) - let it through untouched.
    if (target.closest(`[${ALLOW_WHEN_LOCKED}]`)) return;

    // Only intercept things the user can actually act on; plain text is harmless.
    if (e.type === "click" && !target.closest(INTERACTIVE)) return;

    e.preventDefault();
    // Capture-phase on window runs BEFORE the document-level listeners (notably
    // NavigationProgress), so stopping here also prevents the loading bar firing
    // for a navigation that is never going to happen.
    e.stopPropagation();
    setOpen(true);
  }, []);

  useEffect(() => {
    window.addEventListener("click", block, true);
    window.addEventListener("submit", block, true);
    return () => {
      window.removeEventListener("click", block, true);
      window.removeEventListener("submit", block, true);
    };
  }, [block]);

  // Only lock scrolling while the dialog is actually up.
  useEffect(() => {
    if (!open) return;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      {...{ [ALLOW_WHEN_LOCKED]: "" }}
      className="fixed inset-0 z-[200] flex items-center justify-center overflow-y-auto bg-slate-900/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="paywall-title"
      onClick={() => setOpen(false)}
    >
      <div
        className="my-auto w-full max-w-2xl rounded-card border border-edge bg-white p-5 shadow-lift-lg sm:p-6 dark:bg-[#0D131F]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between">
          <div className="flex h-11 w-11 items-center justify-center rounded-control bg-blue-50 text-blue-600 dark:bg-brand/10 dark:text-blue-400">
            <Lock className="h-5 w-5" />
          </div>
          <button
            onClick={() => setOpen(false)}
            aria-label="Close"
            className="rounded-control p-2 text-text-3 transition-colors hover:bg-slate-100 hover:text-text-2 dark:hover:text-text-3"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <h2
          id="paywall-title"
          className="mt-4 font-display text-xl font-bold text-text"
        >
          Subscribe to continue
        </h2>
        <p className="mt-1.5 text-sm leading-relaxed text-text-2">
          {reason}
        </p>

        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          {/* The trial: already used, so a card to read, not a button to press. */}
          <div className="flex flex-col rounded-card border border-edge bg-slate-50 p-4 dark:bg-white/[0.03]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Gift className="h-4 w-4 text-text-3" />
                <h3 className="text-sm font-semibold text-text">7-day free trial</h3>
              </div>
              <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-semibold text-text-2 dark:bg-white/[0.08]">
                Used
              </span>
            </div>
            <div className="mt-3 flex items-baseline gap-1.5">
              <span className="font-display text-2xl font-bold text-text">Free</span>
              <span className="text-sm text-text-2">for 7 days</span>
            </div>
            <ul className="mt-3 space-y-2">
              {TRIAL_INCLUDED.map((item) => (
                <li key={item} className="flex items-start gap-2 text-sm text-text-2">
                  <Check className="mt-0.5 h-4 w-4 flex-shrink-0 text-text-3" />
                  {item}
                </li>
              ))}
            </ul>
            <p className="mt-auto pt-4 text-xs leading-relaxed text-text-3">
              Each account gets one free trial, and this one has been used.
            </p>
          </div>

          {/* The paid plan. */}
          <div className="flex flex-col rounded-card border-2 border-brand p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-brand" />
                <h3 className="text-sm font-semibold text-text">Content Pro</h3>
              </div>
              <div className="inline-flex rounded-control border border-edge p-0.5">
                {(["INR", "USD"] as Currency[]).map((c) => (
                  <button
                    key={c}
                    onClick={() => setCurrency(c)}
                    aria-pressed={currency === c}
                    className={cn(
                      "rounded-md px-2.5 py-0.5 text-[11px] font-semibold transition-colors",
                      currency === c
                        ? "bg-brand text-white"
                        : "text-text-2 hover:text-text dark:hover:text-slate-200"
                    )}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>
            <div className="mt-3 flex items-baseline gap-1.5">
              <span className="font-display text-2xl font-bold text-text">
                {PRICE[currency].symbol}
                {PRICE[currency].amount}
              </span>
              <span className="text-sm text-text-2">/month</span>
            </div>
            <ul className="mt-3 space-y-2 sm:mb-4">
              {INCLUDED.map((item) => (
                <li key={item} className="flex items-start gap-2 text-sm text-text-2">
                  <Check className="mt-0.5 h-4 w-4 flex-shrink-0 text-emerald-500" />
                  {item}
                </li>
              ))}
            </ul>
            <button
              onClick={subscribe}
              disabled={loading}
              className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-control bg-brand px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-brand-hover disabled:opacity-60 sm:mt-auto"
            >
              {loading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
              {loading ? "Opening payment..." : "Subscribe now"}
            </button>
          </div>
        </div>

        <p className="mt-3 text-center text-xs text-text-3">
          Secure payment via Razorpay. Cancel anytime.
        </p>
      </div>
    </div>
  );
}
