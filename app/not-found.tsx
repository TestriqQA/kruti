import Link from "next/link";
import type { Metadata } from "next";
import NotFoundReporter from "@/components/NotFoundReporter";
import { BrandLogo } from "@/components/home/ui";

/**
 * The friendly 404 page (D-03).
 *
 * Reached whenever Next cannot route a URL. Before D-03 an unknown public URL
 * never got this far - the auth middleware answered it with a 307 to sign-in -
 * so this file had nothing to render and did not exist.
 *
 * noindex so the 404 body itself never competes in search results. The 404
 * status code is set by Next, not here.
 */
export const metadata: Metadata = {
  title: "Page not found | Kruti.io",
  robots: { index: false, follow: true },
};

const LINKS = [
  { href: "/", label: "Home" },
  { href: "/blog", label: "Blog" },
  { href: "/login", label: "Sign in" },
];

export default function NotFound() {
  return (
    <main className="relative flex min-h-screen flex-col items-center overflow-hidden bg-kx-page px-5 py-10 font-kxb text-kx-ink antialiased sm:px-8">
      <div className="kx-aurora pointer-events-none absolute inset-0" aria-hidden="true" />
      <div className="kx-grid-lines pointer-events-none absolute inset-0" aria-hidden="true" />
      {/* D-19. Must be a client component that reports on mount: Next builds
          this page's element as a prop of the NotFoundBoundary on EVERY page
          render, so anything logged in the server render body fires for
          successful pages too and fills the log with false 404s. */}
      <NotFoundReporter />
      <Link href="/" aria-label="Kruti.io home" className="relative rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kx-cobalt">
        <BrandLogo className="h-12 sm:h-14" />
      </Link>

      <div className="relative flex w-full max-w-xl flex-1 flex-col items-center justify-center py-12 text-center">
        <p aria-hidden="true" className="kx-gradient-text font-kxd text-[7rem] font-semibold leading-none tracking-[-0.04em] sm:text-[11rem]">
          404
        </p>
        <h1 className="mt-4 font-kxd text-3xl font-semibold tracking-[-0.03em] text-kx-head sm:text-4xl">
          We could not find that page
        </h1>
        <p className="mx-auto mt-4 max-w-md text-base leading-relaxed text-kx-muted sm:text-[17px]">
          The link may be out of date, or the address may have a typo in it. Nothing is wrong with
          your account.
        </p>

        <nav aria-label="Helpful links" className="mt-9 flex flex-wrap items-center justify-center gap-3">
          {LINKS.map((link, i) => (
            <Link
              key={link.href}
              href={link.href}
              className={`inline-flex items-center justify-center rounded-full px-6 py-3 text-[15px] font-semibold transition-all duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kx-cobalt ${
                i === 0
                  ? "bg-kx-btn text-white shadow-[0_1px_0_0_rgb(255_255_255/0.25)_inset,0_12px_28px_-10px_rgb(37_99_235/0.65)] hover:-translate-y-0.5 hover:bg-kx-btn-hover"
                  : "border border-kx-line bg-kx-surface text-kx-head kx-card-shadow hover:border-kx-cobalt/50"
              }`}
            >
              {link.label}
            </Link>
          ))}
        </nav>
      </div>
    </main>
  );
}
