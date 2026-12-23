import Link from "next/link";
import type { Metadata } from "next";
import { AlertTriangle, Mail, Trash2 } from "lucide-react";
import { COMPANY } from "@/lib/company";
import { absoluteUrl } from "@/lib/site-url";
import PublicHeader, { PageIntro } from "@/components/home/PublicHeader";
import Footer from "@/components/Footer";

/**
 * Public account-deletion page (Google Play data-safety requirement).
 *
 * Play requires a deletion route reachable WITHOUT signing in, and a URL that
 * can be pasted into the store listing. /settings cannot satisfy that - it sits
 * behind the auth middleware - so this page exists to be that public URL.
 *
 * It deliberately does not attempt to delete anything itself: erasure needs an
 * authenticated session, and a form here that accepted an email address would
 * let anyone request deletion of someone else's account. Instead it explains
 * exactly what is removed and gives the two legitimate routes - self-service in
 * Settings, or an emailed request we verify.
 *
 * Public by default: /delete-account is not in APP_ROUTE_PREFIXES, so the
 * middleware hands it straight to Next.
 */

export const metadata: Metadata = {
  title: "Delete your Kruti.io account",
  description:
    "How to permanently delete your Kruti.io account and all associated data, including what is removed and what is kept.",
  alternates: { canonical: absoluteUrl("/delete-account") },
};

const REMOVED = [
  "Your account and profile, including your name, email and the details you entered during onboarding",
  "Every generated post, content plan and newsletter draft",
  "All generated images, carousel frames and uploaded documents",
  "Your support tickets and their replies, including any screenshots you attached",
  "Your subscription record",
  "Your LinkedIn connection and the access tokens held against your account",
];

const KEPT = [
  {
    what: "Posts already published to LinkedIn",
    why: "They live on your LinkedIn profile, not on ours. Delete those from LinkedIn itself.",
  },
  {
    what: "Payment and tax records",
    why: "Razorpay retains transaction records under their own policy and Indian financial regulations. We cannot remove those.",
  },
];

export default function DeleteAccountPage() {
  return (
    <div className="flex min-h-screen flex-col bg-kx-page font-kxb text-kx-ink antialiased">
      <PublicHeader />
      <PageIntro
        title="Delete your account"
        lead={
          <>
            You can permanently delete your Kruti.io account and the data we hold about you. This
            page explains exactly what happens and how to do it, from the app or the website.
          </>
        }
      />

      <main className="flex-1 px-5 py-12 sm:px-8 sm:py-16">
        <div className="mx-auto w-full max-w-3xl space-y-6">
          <div className="flex items-start gap-3.5 rounded-3xl border border-kx-red/30 bg-kx-red/[0.07] p-5 sm:px-8 sm:py-6">
            <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-kx-red/10 text-kx-red">
              <AlertTriangle className="h-[18px] w-[18px]" />
            </span>
            <p className="min-w-0 max-w-[68ch] self-center text-base leading-relaxed text-kx-ink">
              Deletion is immediate and cannot be undone. We cannot recover anything afterwards, so
              export anything you want to keep first.
            </p>
          </div>

          {/* ── How ──────────────────────────────────────────────── */}
          <section className="rounded-3xl border border-kx-line bg-kx-surface p-6 kx-card-shadow sm:p-8">
            <h2 className="font-kxd text-2xl font-semibold tracking-tight text-kx-head">
              How to delete it
            </h2>

            <div className="mt-6 grid grid-cols-1 gap-4">
              <div className="min-w-0 rounded-2xl border border-kx-line bg-kx-wash p-5 sm:p-6">
                <div className="flex items-center gap-3">
                  <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-kx-cobalt-tint text-kx-cobalt">
                    <Trash2 className="h-[18px] w-[18px]" />
                  </span>
                  <h3 className="font-kxd text-lg font-semibold tracking-tight text-kx-head">
                    Yourself, in Settings
                  </h3>
                </div>
                <ol className="mt-4 max-w-[68ch] list-decimal space-y-2 pl-5 text-base leading-relaxed text-kx-ink marker:text-kx-muted">
                  <li>Sign in to Kruti.io, in the mobile app or on the website.</li>
                  <li>
                    Open <strong>Settings</strong>.
                  </li>
                  <li>
                    Scroll to <strong>Delete your account</strong>, type{" "}
                    <code className="rounded-md border border-kx-line bg-kx-surface px-1.5 py-0.5 font-mono text-sm text-kx-ink">
                      DELETE MY ACCOUNT
                    </code>{" "}
                    and confirm.
                  </li>
                </ol>
                <p className="mt-4 text-[15px] leading-relaxed text-kx-muted">
                  You do not need an active subscription to do this.
                </p>
                <Link
                  href="/login?callbackUrl=%2Fsettings"
                  className="mt-5 inline-flex items-center justify-center rounded-full bg-kx-btn px-6 py-3 text-[15px] font-semibold text-white shadow-[0_1px_0_0_rgb(255_255_255/0.25)_inset,0_12px_28px_-10px_rgb(37_99_235/0.65)] transition-all duration-200 hover:-translate-y-0.5 hover:bg-kx-btn-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kx-cobalt"
                >
                  Sign in to Settings
                </Link>
              </div>

              <div className="min-w-0 rounded-2xl border border-kx-line bg-kx-wash p-5 sm:p-6">
                <div className="flex items-center gap-3">
                  <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-kx-violet-tint text-kx-violet">
                    <Mail className="h-[18px] w-[18px]" />
                  </span>
                  <h3 className="font-kxd text-lg font-semibold tracking-tight text-kx-head">
                    Or ask us to do it
                  </h3>
                </div>
                <p className="mt-4 max-w-[68ch] text-base leading-relaxed text-kx-ink">
                  Email{" "}
                  <a
                    href={`mailto:${COMPANY.supportEmail}?subject=Account%20deletion%20request`}
                    className="break-words font-medium text-kx-cobalt underline-offset-4 hover:underline"
                  >
                    {COMPANY.supportEmail}
                  </a>{" "}
                  from the address on your account, with the subject &ldquo;Account deletion
                  request&rdquo;. We verify the request comes from the account holder before acting on
                  it, and confirm in writing once it is done.
                </p>
              </div>
            </div>
          </section>

          {/* ── What goes ────────────────────────────────────────── */}
          <section className="rounded-3xl border border-kx-line bg-kx-surface p-6 kx-card-shadow sm:p-8">
            <h2 className="font-kxd text-2xl font-semibold tracking-tight text-kx-head">
              What is deleted
            </h2>
            <ul className="mt-5 max-w-[68ch] list-disc space-y-2 pl-5 text-base leading-relaxed text-kx-ink marker:text-kx-cobalt">
              {REMOVED.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </section>

          <section className="rounded-3xl border border-kx-line bg-kx-surface p-6 kx-card-shadow sm:p-8">
            <h2 className="font-kxd text-2xl font-semibold tracking-tight text-kx-head">
              What is not deleted
            </h2>
            <dl className="mt-5 max-w-[68ch] space-y-5">
              {KEPT.map((item) => (
                <div key={item.what}>
                  <dt className="text-base font-semibold text-kx-ink">
                    {item.what}
                  </dt>
                  <dd className="mt-1 text-base leading-relaxed text-kx-muted">
                    {item.why}
                  </dd>
                </div>
              ))}
            </dl>
          </section>

          <p className="px-1 pt-2 text-[15px] leading-relaxed text-kx-muted">
            For how we handle your data generally, see our{" "}
            <Link href="/privacy" className="font-medium text-kx-cobalt underline-offset-4 hover:underline">
              Privacy Policy
            </Link>
            .
          </p>
        </div>
      </main>

      <Footer />
    </div>
  );
}
