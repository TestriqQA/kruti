"use client";

import Link from "next/link";
import { signIn } from "next-auth/react";
import { AlertCircle, ArrowLeft, Linkedin } from "lucide-react";
import ReviewLoginForm from "@/components/ReviewLoginForm";

/**
 * The /login page while the payment-gateway reviewer login is on.
 *
 * The server page renders this ONLY when isReviewLoginEnabled() is true, so
 * normal visitors never download it. Two clearly separate options: LinkedIn for
 * everyone, and the reviewer email + password form.
 */
export default function LoginChooser({ callbackUrl }: { callbackUrl?: string }) {
  // Same rule as LandingPage: a real protected page sent the visitor here.
  const isRedirect = callbackUrl && callbackUrl !== "/dashboard" && callbackUrl !== "/";

  return (
    <div className="flex min-h-screen flex-col bg-[#F6F8FB] text-slate-900 antialiased dark:bg-[#0A0E14] dark:text-slate-100">
      {isRedirect && (
        <div className="flex items-center justify-center gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-center text-sm font-medium text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-300">
          <AlertCircle className="h-4 w-4" />
          Please sign in to access that page.
        </div>
      )}

      <header className="border-b border-slate-200/70 dark:border-white/10">
        <nav className="mx-auto flex h-20 max-w-7xl items-center justify-between px-5 sm:px-8">
          <Link href="/" className="flex items-center" aria-label="Kruti.io home">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo.png" alt="Kruti.io" className="h-16 w-auto" />
          </Link>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:border-blue-300 hover:text-blue-600 dark:border-white/10 dark:bg-white/5 dark:text-slate-200 dark:hover:text-blue-400"
          >
            <ArrowLeft className="h-4 w-4" /> Back to home
          </Link>
        </nav>
      </header>

      <main className="flex flex-1 items-start justify-center px-5 py-12 sm:py-16">
        <div className="w-full max-w-md">
          <h1 className="text-center font-display text-3xl font-bold tracking-tight">
            Sign in to Kruti.io
          </h1>
          <p className="mt-2 text-center text-[15px] text-slate-600 dark:text-slate-400">
            Choose how you would like to sign in.
          </p>

          <section
            aria-labelledby="linkedin-login-title"
            className="mt-8 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-white/10 dark:bg-white/[0.03]"
          >
            <h2 id="linkedin-login-title" className="text-sm font-semibold text-slate-900 dark:text-white">
              Sign in with LinkedIn
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              For all Kruti.io users. New here? This also creates your account and starts a 7-day free trial.
            </p>
            <button
              type="button"
              onClick={() => signIn("linkedin", { callbackUrl: callbackUrl || "/dashboard" })}
              className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-400"
            >
              <Linkedin className="h-4 w-4" />
              Continue with LinkedIn
            </button>
          </section>

          <div className="my-6 flex items-center gap-3" aria-hidden="true">
            <span className="h-px flex-1 bg-slate-200 dark:bg-white/10" />
            <span className="text-xs font-medium uppercase tracking-wider text-slate-400 dark:text-slate-500">or</span>
            <span className="h-px flex-1 bg-slate-200 dark:bg-white/10" />
          </div>

          <ReviewLoginForm />
        </div>
      </main>
    </div>
  );
}
