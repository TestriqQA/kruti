"use client";

import Link from "next/link";
import { signIn } from "next-auth/react";
import { AlertCircle, ArrowLeft, Linkedin } from "lucide-react";
import ReviewLoginForm from "@/components/ReviewLoginForm";
import { BrandLogo, FOCUS } from "@/components/home/ui";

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
    <div className="relative flex min-h-screen flex-col overflow-hidden bg-kx-page font-kxb text-kx-ink antialiased">
      <div className="kx-aurora pointer-events-none absolute inset-0" aria-hidden="true" />
      <div className="kx-grid-lines pointer-events-none absolute inset-0" aria-hidden="true" />

      {isRedirect && (
        <div className="relative flex items-center justify-center gap-2 border-b border-kx-marigold/40 bg-kx-marigold/15 px-4 py-2.5 text-sm font-medium text-kx-ink">
          <span className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-kx-marigold text-kx-marigold-ink">
            <AlertCircle className="h-3.5 w-3.5" />
          </span>
          Please sign in to access that page.
        </div>
      )}

      <header className="relative">
        <nav aria-label="Main" className="mx-auto flex h-20 w-full max-w-[1200px] items-center justify-between px-5 sm:px-8">
          <Link href="/" className={`rounded-xl ${FOCUS}`} aria-label="Kruti.io home">
            <BrandLogo className="h-12 sm:h-14" />
          </Link>
          <Link
            href="/"
            className={`inline-flex items-center gap-1.5 flex-shrink-0 rounded-full border border-kx-line bg-kx-surface px-4 py-2 text-sm font-semibold text-kx-ink kx-card-shadow transition-colors hover:border-kx-cobalt/50 ${FOCUS}`}
          >
            <ArrowLeft className="h-4 w-4" /> Back to home
          </Link>
        </nav>
      </header>

      <main className="relative flex flex-1 items-center px-5 pb-14 pt-6 sm:px-8 sm:pb-20 sm:pt-10">
        <div className="mx-auto grid w-full max-w-[1100px] grid-cols-1 items-center gap-12 lg:grid-cols-2 lg:gap-16">
          <div className="hidden min-w-0 lg:block">
            <p className="max-w-md font-kxd text-4xl font-semibold leading-[1.08] tracking-[-0.03em] text-kx-head xl:text-5xl">
              Your LinkedIn week, <span className="kx-gradient-text">already handled.</span>
            </p>
            <div className="mt-10 w-full max-w-[380px] -rotate-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/home/quote.webp"
                alt="Sample quote card image made by Kruti.io"
                loading="lazy"
                className="aspect-square w-full rounded-3xl border border-kx-line object-cover kx-float-shadow"
              />
            </div>
          </div>

          <div className="mx-auto w-full min-w-0 max-w-md rounded-3xl border border-kx-line bg-kx-surface/85 p-6 backdrop-blur kx-float-shadow sm:p-9">
            <h1 className="font-kxd text-3xl font-semibold tracking-[-0.03em] text-kx-head">
              Sign in to Kruti.io
            </h1>
            <p className="mt-2 text-[15px] leading-relaxed text-kx-muted">
              Choose how you would like to sign in.
            </p>

            <section aria-labelledby="linkedin-login-title" className="mt-7">
              <h2 id="linkedin-login-title" className="text-[15px] font-semibold text-kx-ink">
                Sign in with LinkedIn
              </h2>
              <p className="mt-1 text-sm leading-relaxed text-kx-muted">
                For all Kruti.io users. New here? This also creates your account and starts you on the Free plan.
              </p>
              <button
                type="button"
                onClick={() => signIn("linkedin", { callbackUrl: callbackUrl || "/dashboard" })}
                className={`mt-4 inline-flex w-full items-center justify-center gap-2.5 rounded-full bg-kx-btn px-7 py-3.5 text-[15px] font-semibold text-white shadow-[0_1px_0_0_rgb(255_255_255/0.25)_inset,0_12px_28px_-10px_rgb(37_99_235/0.65)] transition-all duration-200 hover:-translate-y-0.5 hover:bg-kx-btn-hover ${FOCUS}`}
              >
                <Linkedin className="h-[18px] w-[18px]" />
                Continue with LinkedIn
              </button>
            </section>

            <div className="my-7 flex items-center gap-3" aria-hidden="true">
              <span className="h-px flex-1 bg-kx-line" />
              <span className="text-sm font-medium text-kx-muted">or</span>
              <span className="h-px flex-1 bg-kx-line" />
            </div>

            <ReviewLoginForm />
          </div>
        </div>
      </main>
    </div>
  );
}
