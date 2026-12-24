"use client";

import { useEffect, useState } from "react";
import { Lock, Loader2, X, Check, Sparkles, Gift } from "lucide-react";
import { useCheckout, PRICE, type Currency } from "@/hooks/useCheckout";
import { PRO_REQUIRED_EVENT } from "@/lib/pro-gate";
import { cn } from "@/lib/utils";

/** Same wording as the plans on the landing page and /subscribe. */
const INCLUDED = [
  "30 AI-generated posts every 30 days",
  "AI images and carousels for every post",
  "Scheduling and auto-publishing to LinkedIn",
  "Monthly newsletters",
];

/**
 * The Free plan, shown beside the paid plan as on /subscribe. Anyone who sees
 * this dialog is on it, so it is information, not an option.
 */
const FREE_INCLUDED = [
  "30 AI-written text posts every 30 days",
  "Edit every post before it goes out",
  "Scheduling and auto-publishing to LinkedIn",
  "No credit card needed",
];

/**
 * The upgrade dialog: the Free plan and Content Pro side by side.
 *
 * It locks nothing and intercepts nothing. It renders nothing at all until a
 * Content Pro feature is reached for on a Free account - a click on a paid
 * control, or a server refusal run through raiseProGate() - which arrives here
 * as the PRO_REQUIRED_EVENT window event (lib/pro-gate.ts). Closing it returns
 * the user to exactly where they were.
 *
 * Mounted once, in the dashboard layout, inside PlanProvider. An account that
 * is already on Content Pro never sees it, whatever raises the event.
 *
 * This is UX, not security: every Content Pro route checks the plan on the
 * server (checkProAccess).
 */
export default function UpgradeDialog() {
  const [open, setOpen] = useState(false);
  // The feature the user reached for, named in the first line when known.
  const [what, setWhat] = useState<string | null>(null);

  useEffect(() => {
    // Always listening, whatever plan the page was loaded with. The plan in
    // PlanProvider is read once per page load, so a tab left open while a
    // subscription ends still says "pro" - and the server's refusal must still
    // be shown, or the button the user pressed would simply do nothing. A real
    // Content Pro account never raises this event: the screens only call
    // openUpgradeDialog() for a Free account, and the server never refuses Pro.
    const onProRequired = (e: Event) => {
      const detail = (e as CustomEvent<{ what?: string | null }>).detail;
      setWhat(typeof detail?.what === "string" && detail.what.trim() ? detail.what.trim() : null);
      setOpen(true);
    };
    window.addEventListener(PRO_REQUIRED_EVENT, onProRequired);
    return () => window.removeEventListener(PRO_REQUIRED_EVENT, onProRequired);
  }, []);

  // Only lock scrolling while the dialog is actually up.
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  // Escape closes it, like the X and the backdrop.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  if (!open) return null;

  return <UpgradeDialogBody what={what} onClose={() => setOpen(false)} />;
}

/**
 * The dialog itself. Its own component so that useCheckout - which loads the
 * Razorpay script - only runs once the dialog is actually open, not on every
 * dashboard page for every account.
 */
function UpgradeDialogBody({ what, onClose }: { what: string | null; onClose: () => void }) {
  const { loading, currency, setCurrency, subscribe } = useCheckout();

  return (
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center overflow-y-auto bg-slate-900/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="upgrade-title"
      onClick={onClose}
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
            onClick={onClose}
            aria-label="Close"
            autoFocus
            className="rounded-control p-2 text-text-3 transition-colors hover:bg-slate-100 hover:text-text-2 dark:hover:text-text-3"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <h2
          id="upgrade-title"
          className="mt-4 font-display text-xl font-bold text-text"
        >
          Upgrade to Content Pro
        </h2>
        <p className="mt-1.5 text-sm leading-relaxed text-text-2">
          {what ? `${what} is part of Content Pro.` : "This is a Content Pro feature."}{" "}
          Your account is on the Free plan. Subscribe to Content Pro to use it.
        </p>

        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          {/* The Free plan: what the account has now. A card to read, not a
              button to press. */}
          <div className="flex flex-col rounded-card border border-edge bg-slate-50 p-4 dark:bg-white/[0.03]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Gift className="h-4 w-4 text-text-3" />
                <h3 className="text-sm font-semibold text-text">Free plan</h3>
              </div>
              <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-semibold text-text-2 dark:bg-white/[0.08]">
                Your current plan
              </span>
            </div>
            <div className="mt-3 flex items-baseline gap-1.5">
              <span className="font-display text-2xl font-bold text-text">Free</span>
            </div>
            <ul className="mt-3 space-y-2">
              {FREE_INCLUDED.map((item) => (
                <li key={item} className="flex items-start gap-2 text-sm text-text-2">
                  <Check className="mt-0.5 h-4 w-4 flex-shrink-0 text-text-3" />
                  {item}
                </li>
              ))}
            </ul>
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
                {PRICE[currency].amount.toLocaleString("en-IN")}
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
          Secure payment via Razorpay. Cancel anytime. This is the current price; it may change in the future.
        </p>
      </div>
    </div>
  );
}
