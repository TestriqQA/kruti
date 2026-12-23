"use client";

import { useEffect } from "react";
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
 */
export default function SessionRefreshRedirect({ to }: { to: string }) {
  useEffect(() => {
    fetch("/api/auth/session", { cache: "no-store", credentials: "same-origin" })
      .catch(() => null)
      .finally(() => window.location.replace(to));
  }, [to]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-field text-text-2">
      <Loader2 className="mr-2 h-5 w-5 animate-spin" />
      <span className="text-sm">Opening your dashboard...</span>
    </div>
  );
}
