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
    <form
      onSubmit={handleSubmit}
      aria-labelledby="review-login-title"
      className="mt-8 w-full max-w-sm rounded-xl border border-dashed border-slate-300 bg-white/70 p-5 dark:border-white/15 dark:bg-white/[0.03]"
    >
      <div className="flex items-center gap-2">
        <KeyRound className="h-4 w-4 text-slate-500 dark:text-slate-400" />
        <h2 id="review-login-title" className="text-sm font-semibold text-slate-900 dark:text-white">
          Reviewer login
        </h2>
      </div>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
        For payment-gateway verification only. Everyone else, use LinkedIn above.
      </p>

      <label htmlFor="review-email" className="mt-4 block text-xs font-medium text-slate-700 dark:text-slate-300">
        Email
      </label>
      <input
        id="review-email"
        type="email"
        autoComplete="username"
        required
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-white/15 dark:bg-white/5 dark:text-white"
      />

      <label htmlFor="review-password" className="mt-3 block text-xs font-medium text-slate-700 dark:text-slate-300">
        Password
      </label>
      <input
        id="review-password"
        type="password"
        autoComplete="current-password"
        required
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-white/15 dark:bg-white/5 dark:text-white"
      />

      {error && (
        <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={busy}
        className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-700 disabled:opacity-60 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200"
      >
        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
        {busy ? "Signing in..." : "Sign in as reviewer"}
      </button>
    </form>
  );
}
