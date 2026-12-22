/**
 * Analytics consent (client-safe, no server imports).
 *
 * Google Analytics is optional, so it loads only after the visitor says yes on
 * the cookie banner (components/AnalyticsConsent.tsx). The choice lives in
 * local storage on their device; "Cookie settings" (footer, Cookie Policy)
 * reopens the banner so it can be changed at any time.
 */
export const GA_MEASUREMENT_ID = "G-S7N11CZFK4";

/** Bump the suffix if what analytics collects changes, so everyone is asked again. */
export const CONSENT_STORAGE_KEY = "kruti-analytics-consent-v1";

export type AnalyticsChoice = "granted" | "denied";

/** Dispatched on window to reopen the banner. */
export const OPEN_COOKIE_SETTINGS_EVENT = "kruti:open-cookie-settings";

export function readAnalyticsChoice(): AnalyticsChoice | null {
  try {
    const v = window.localStorage.getItem(CONSENT_STORAGE_KEY);
    return v === "granted" || v === "denied" ? v : null;
  } catch {
    // Storage blocked: ask again on each visit rather than assume a yes.
    return null;
  }
}

export function saveAnalyticsChoice(choice: AnalyticsChoice): void {
  try {
    window.localStorage.setItem(CONSENT_STORAGE_KEY, choice);
  } catch {
    // Storage blocked: the choice still holds for this page view.
  }
}

export function openCookieSettings(): void {
  window.dispatchEvent(new Event(OPEN_COOKIE_SETTINGS_EVENT));
}
