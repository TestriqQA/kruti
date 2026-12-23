"use client";

import { useState } from "react";
import { signIn } from "next-auth/react";
import { KeyRound, Loader2 } from "lucide-react";

/**
 * Email + password sign-in for the payment-gateway reviewer only.
 *
 * Rendered by the login page solely when the "review" provider is configured
 * (decided on the server - see lib/review-login.ts), so ordinary visitors never
 * see it. Lands on /subscribe, the page the reviewer actually needs to check.
 */
export default function ReviewLoginForm() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    // redirect:false keeps the error on this page; NextAuth would otherwise
    // bounce to pages.error (/login) and drop the message.
    const res = await signIn("review", {
      email,
      password,
      callbackUrl: "/subscribe",
      redirect: false,
    });
    if (res?.ok && !res.error) {
      // Full navigation, so the server reads the fresh session cookie.
      window.location.assign(res.url ?? "/subscribe");
      return;
    }
    // authorize() throws user-facing messages; "CredentialsSignin" is NextAuth's
    // own code for a bare failure and means nothing to a reader.
    setError(
      res?.error && res.error !== "CredentialsSignin"
        ? res.error
        : "Email or password is incorrect."
    );
    setBusy(false);
  }

  return (
    <form onSubmit={handleSubmit} aria-labelledby="review-login-title" className="w-full">
      <div className="flex items-center gap-2">
        <KeyRound className="h-4 w-4 flex-shrink-0 text-kx-muted" />
        <h2 id="review-login-title" className="text-[15px] font-semibold text-kx-ink">
          Reviewer login
        </h2>
      </div>
      <p className="mt-1 text-sm leading-relaxed text-kx-muted">
        For payment-gateway verification only. Everyone else, continue with LinkedIn.
      </p>

      <label htmlFor="review-email" className="mt-4 block text-sm font-medium text-kx-ink">
        Email
      </label>
      <input
        id="review-email"
        type="email"
        autoComplete="username"
        required
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        className="mt-1.5 w-full rounded-xl border border-kx-line bg-kx-surface px-3.5 py-3 text-base text-kx-ink outline-none transition-colors placeholder:text-kx-muted focus:border-kx-cobalt focus:ring-2 focus:ring-kx-cobalt/25"
      />

      <label htmlFor="review-password" className="mt-3 block text-sm font-medium text-kx-ink">
        Password
      </label>
      <input
        id="review-password"
        type="password"
        autoComplete="current-password"
        required
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        className="mt-1.5 w-full rounded-xl border border-kx-line bg-kx-surface px-3.5 py-3 text-base text-kx-ink outline-none transition-colors placeholder:text-kx-muted focus:border-kx-cobalt focus:ring-2 focus:ring-kx-cobalt/25"
      />

      {error && (
        <p role="alert" className="mt-3 text-sm font-medium text-kx-red">
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={busy}
        className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-full border border-kx-line bg-kx-surface px-7 py-3 text-[15px] font-semibold text-kx-head transition-colors hover:border-kx-cobalt/50 hover:bg-kx-wash disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kx-cobalt"
      >
        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
        {busy ? "Signing in..." : "Sign in as reviewer"}
      </button>
    </form>
  );
}
