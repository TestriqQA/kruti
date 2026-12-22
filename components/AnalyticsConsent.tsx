"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  CONSENT_STORAGE_KEY,
  GA_MEASUREMENT_ID,
  OPEN_COOKIE_SETTINGS_EVENT,
  openCookieSettings,
  readAnalyticsChoice,
  saveAnalyticsChoice,
  type AnalyticsChoice,
} from "@/lib/analytics-consent";

type GtagWindow = Window & {
  dataLayer?: unknown[];
  gtag?: (...args: unknown[]) => void;
} & Record<string, unknown>;

/** Loads gtag.js once. Nothing from Google is requested before this runs. */
function loadAnalytics(): void {
  const w = window as unknown as GtagWindow;
  w[`ga-disable-${GA_MEASUREMENT_ID}`] = false;
  if (document.getElementById("ga-gtag")) return;
  w.dataLayer = w.dataLayer || [];
  w.gtag = function gtag() {
    // gtag.js reads the arguments object itself, so it must be pushed as is.
    // eslint-disable-next-line prefer-rest-params
    w.dataLayer!.push(arguments);
  };
  w.gtag("js", new Date());
  w.gtag("config", GA_MEASUREMENT_ID);
  const s = document.createElement("script");
  s.id = "ga-gtag";
  s.async = true;
  s.src = `https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`;
  document.head.appendChild(s);
}

/** Stops a loaded gtag from sending and removes the cookies it set. */
function stopAnalytics(): void {
  (window as unknown as GtagWindow)[`ga-disable-${GA_MEASUREMENT_ID}`] = true;
  const parts = window.location.hostname.split(".");
  // GA writes its cookies on the widest domain it can (".kruti.io"), so try
  // every parent of the current host, and the host itself.
  const domains = [""];
  for (let i = 0; i < parts.length - 1; i++) domains.push(`; domain=.${parts.slice(i).join(".")}`);
  for (const c of document.cookie.split(";")) {
    const name = c.split("=")[0].trim();
    if (name !== "_ga" && !name.startsWith("_ga_") && name !== "_gid") continue;
    for (const d of domains) document.cookie = `${name}=; Max-Age=0; path=/${d}`;
  }
}

/**
 * The cookie banner. Shown until the visitor chooses; "Cookie settings"
 * brings it back. Both choices are equally easy, and declining changes
 * nothing about how the product works.
 */
export function AnalyticsConsent() {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState<AnalyticsChoice | null>(null);
  const firstButton = useRef<HTMLButtonElement>(null);
  // Where focus was when "Cookie settings" reopened the banner, to go back to.
  const returnFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const saved = readAnalyticsChoice();
    setCurrent(saved);
    if (saved === "granted") loadAnalytics();
    else setOpen(saved === null);
    const reopen = () => {
      returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setOpen(true);
      // The banner sits at the end of the page: move a keyboard user to it.
      requestAnimationFrame(() => firstButton.current?.focus());
    };
    // A choice made in another tab applies here too, so a withdrawal stops
    // GA in every open tab, not only the one it was made in.
    const onStorage = (e: StorageEvent) => {
      if (e.key !== CONSENT_STORAGE_KEY) return;
      const next = readAnalyticsChoice();
      setCurrent(next);
      if (next === "granted") loadAnalytics();
      else if (next === "denied") stopAnalytics();
      if (next) setOpen(false);
    };
    window.addEventListener(OPEN_COOKIE_SETTINGS_EVENT, reopen);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(OPEN_COOKIE_SETTINGS_EVENT, reopen);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const choose = useCallback((choice: AnalyticsChoice) => {
    saveAnalyticsChoice(choice);
    setCurrent(choice);
    setOpen(false);
    if (choice === "granted") loadAnalytics();
    else stopAnalytics();
    returnFocus.current?.focus();
    returnFocus.current = null;
  }, []);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-labelledby="cookie-consent-title"
      // The expired-subscription paywall (SubscriptionLock) swallows clicks on
      // the dashboard; consent must stay changeable there, so it is exempt.
      data-allow-when-locked=""
      className="fixed inset-x-3 bottom-3 z-[60] mx-auto max-w-xl rounded-2xl border border-gray-200 bg-white p-4 shadow-xl sm:bottom-5 sm:p-5 dark:border-white/10 dark:bg-gray-900"
    >
      <h2 id="cookie-consent-title" className="text-sm font-semibold text-gray-900 dark:text-gray-100">
        Can we use analytics cookies?
      </h2>
      <p className="mt-1.5 text-sm text-gray-600 dark:text-gray-400">
        We would like to use Google Analytics to see which pages people visit, so we can improve
        Kruti.io. It is off unless you allow it. Sign-in and payments use essential cookies only and
        work either way.{" "}
        <Link href="/cookies" className="text-blue-600 hover:underline dark:text-blue-400">
          Cookie Policy
        </Link>
      </p>
      {current && (
        <p className="mt-1.5 text-xs text-gray-500 dark:text-gray-400">
          Your current choice: analytics {current === "granted" ? "allowed" : "declined"}.
        </p>
      )}
      <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button
          ref={firstButton}
          type="button"
          onClick={() => choose("denied")}
          className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-800 transition-colors hover:bg-gray-50 dark:border-white/15 dark:text-gray-100 dark:hover:bg-white/5"
        >
          Decline
        </button>
        <button
          type="button"
          onClick={() => choose("granted")}
          className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-700"
        >
          Allow analytics
        </button>
      </div>
    </div>
  );
}

/** Reopens the cookie banner. For the footer and the Cookie Policy. */
export function CookieSettingsButton({ className }: { className?: string }) {
  return (
    <button
      type="button"
      onClick={openCookieSettings}
      className={className}
      // Must work behind the expired-subscription paywall too (SubscriptionLock).
      data-allow-when-locked=""
    >
      Cookie settings
    </button>
  );
}
