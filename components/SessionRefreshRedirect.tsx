"use client";

import { useEffect, useState } from "react";
import { signOut } from "next-auth/react";
import { Loader2 } from "lucide-react";

/**
 * Re-reads the session, which rewrites the session cookie with fresh claims
 * from the database (lib/auth.ts jwt callback), then goes to `to`.
 *
 * For a server page that knows the cookie is stale but cannot fix it: a
 * server component cannot set cookies. Onboarding finished on another device
 * left this browser's cookie saying "not onboarded", so middleware sent
 * /dashboard to /onboarding and the onboarding page sent it back - an endless
 * redirect. A full navigation after the refresh lets middleware see the new
 * cookie.
 *
 * Navigates only when the refreshed session really says onboarded: if the
 * refresh could not update it (a database error in the jwt callback), going on
 * would loop through full page loads with no limit, so it stops and offers a
 * way out instead.
 */
export default function SessionRefreshRedirect({ to }: { to: string }) {
  const [stuck, setStuck] = useState(false);

  useEffect(() => {
    let live = true;
    fetch("/api/auth/session", { cache: "no-store", credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((session) => {
        if (!live) return;
        if (session?.user?.onboardingCompleted === true) window.location.replace(to);
        else setStuck(true);
      });
    return () => {
      live = false;
    };
  }, [to]);

  if (stuck) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-field px-6 text-center text-text">
        <p className="max-w-sm text-sm text-text-2">
          We could not open your dashboard just now. Reload this page, or sign out and sign in again.
        </p>
        <div className="flex gap-3">
          <button
            onClick={() => window.location.reload()}
            className="rounded-control bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-hover"
          >
            Reload
          </button>
          <button
            onClick={() => signOut({ callbackUrl: "/" })}
            className="rounded-control border border-edge px-4 py-2 text-sm font-semibold text-text hover:bg-card-muted"
          >
            Sign out
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-field text-text-2">
      <Loader2 className="mr-2 h-5 w-5 animate-spin" />
      <span className="text-sm">Opening your dashboard...</span>
    </div>
  );
}
