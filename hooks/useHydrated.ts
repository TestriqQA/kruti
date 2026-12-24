"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/**
 * False on the server and during the hydration render, true on every render
 * after that (including the first render of a client-side navigation).
 *
 * Use it for text that depends on the browser (timezone, locale, clock): render
 * a value the server can also produce while this is false, and the browser's
 * own value once it is true. Server HTML and the hydration render then match,
 * and what the user sees after load is exactly the browser value.
 *
 * Do not reach for suppressHydrationWarning instead: with the React build Next
 * 14 ships, a suppressed text mismatch keeps the server text on screen.
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(subscribe, () => true, () => false);
}
