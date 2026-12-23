"use client";

import { useState } from "react";
import { AlertTriangle, X } from "lucide-react";

/**
 * Why a LinkedIn sign-in did not finish. NextAuth sends every failure to
 * /login?error=<code> (pages.error in lib/auth.ts), and that page showed the
 * marketing page with no word about it: a user who pressed Cancel on LinkedIn,
 * or hit a LinkedIn outage, clicked Sign in again and got the same silent
 * bounce.
 */
const MESSAGES: Record<string, string> = {
  AccessDenied: "LinkedIn sign-in was cancelled. Click Start free or Sign in to try again.",
  OAuthSignin: "We could not start LinkedIn sign-in. Please try again in a moment.",
  // A Cancel on LinkedIn's screen also arrives as Callback: NextAuth 4 does not pass the reason on.
  OAuthCallback: "LinkedIn sign-in was cancelled or did not finish. Please try again. If it keeps happening, try a fresh browser window.",
  Callback: "LinkedIn sign-in was cancelled or did not finish. Please try again. If it keeps happening, try a fresh browser window.",
  OAuthCreateAccount: "We could not create your account. Please try again in a moment.",
  OAuthAccountNotLinked:
    "This email is already on a Kruti.io account that was set up another way, so LinkedIn sign-in could not be linked to it.",
  SessionRequired: "Please sign in to continue.",
};
const GENERIC = "Sign-in did not work. Please try again.";

export default function AuthErrorNotice({ code, supportEmail }: { code: string; supportEmail: string }) {
  const [open, setOpen] = useState(true);
  if (!open) return null;
  // Own keys only: the code comes from the URL, and "__proto__" or
  // "constructor" would otherwise resolve to Object's own members.
  const known = Object.prototype.hasOwnProperty.call(MESSAGES, code);
  const message = known ? MESSAGES[code] : GENERIC;
  const needsSupport = code === "OAuthAccountNotLinked" || !known;

  return (
    // Below the landing header (z-50), so its phone menu opens over this.
    <div role="alert" className="fixed inset-x-0 top-20 z-40 flex justify-center px-4">
      <div className="flex w-full max-w-xl items-start gap-3 rounded-card border border-bad/30 bg-bad-tint p-4 text-sm text-text shadow-lift-lg">
        <AlertTriangle className="mt-0.5 h-5 w-5 flex-shrink-0 text-bad" />
        <p className="min-w-0 flex-1 leading-relaxed">
          {message}
          {needsSupport && (
            <>
              {" "}Write to{" "}
              <a className="font-semibold underline" href={`mailto:${supportEmail}`}>
                {supportEmail}
              </a>{" "}
              and we will sort it out.
            </>
          )}
        </p>
        <button
          onClick={() => setOpen(false)}
          aria-label="Dismiss"
          className="rounded-control p-1 text-text-3 transition-colors hover:text-text"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
