"use client";

import { useEffect, useRef, useState } from "react";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import { AlertCircle, Menu, X } from "lucide-react";
import Footer from "@/components/Footer";
import { BrandLogo, FOCUS, PrimaryButton } from "@/components/home/ui";
import { navLinks } from "@/components/home/content";
import Hero from "@/components/home/Hero";
import HowItWorks from "@/components/home/HowItWorks";
import FeatureBento from "@/components/home/FeatureBento";
import { SampleWeek, StyleShowcase } from "@/components/home/StyleShowcase";
import { Compare, Faq, FinalCta, Pricing } from "@/components/home/Closing";

/**
 * The public home page. The sections live in components/home; the words and
 * sample data in components/home/content.ts. This file owns the navigation
 * and the one sign-in action every button on the page shares.
 */
export default function LandingPage({
  callbackUrl,
  reviewLogin = false,
}: {
  callbackUrl?: string;
  /**
   * Payment-gateway reviewer login is on (decided on the server, see
   * lib/review-login.ts). Every sign-in button then opens /login, which offers
   * LinkedIn AND the reviewer form; otherwise they go straight to LinkedIn.
   */
  reviewLogin?: boolean;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const router = useRouter();

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Escape closes the menu and puts focus back on the button that opened it.
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setMenuOpen(false);
      menuButton.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  const handleSignIn = () => {
    if (reviewLogin) {
      router.push(callbackUrl ? `/login?callbackUrl=${encodeURIComponent(callbackUrl)}` : "/login");
      return;
    }
    signIn("linkedin", { callbackUrl: callbackUrl || "/dashboard" });
  };

  const isRedirect = callbackUrl && callbackUrl !== "/dashboard" && callbackUrl !== "/";

  return (
    <div className="min-h-screen bg-kx-page font-kxb text-kx-ink antialiased">
      {isRedirect && (
        <div className="flex items-center justify-center gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-center text-sm font-medium text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-300">
          <AlertCircle className="h-4 w-4" />
          Please sign in to access that page.
        </div>
      )}

      {/* ── Navigation: a floating glass bar ─────────────────────────────── */}
      <header className="sticky top-0 z-50 px-3 pt-3 sm:px-5">
        <nav
          aria-label="Main"
          className={`mx-auto flex h-[68px] max-w-[1200px] items-center justify-between rounded-2xl border pl-4 pr-3 transition-all duration-300 sm:pl-5 ${
            scrolled || menuOpen
              ? "border-kx-line bg-kx-surface/80 backdrop-blur-xl kx-card-shadow"
              : "border-transparent bg-transparent"
          }`}
        >
          <a href="#overview" aria-label="Kruti.io home" className={`rounded-xl ${FOCUS}`}>
            <BrandLogo className="h-12 sm:h-14" />
          </a>

          <div className="hidden items-center gap-1 lg:flex">
            {navLinks.map((l) => (
              <a
                key={l.label}
                href={l.href}
                className={`whitespace-nowrap rounded-full px-2.5 py-2 text-sm font-medium text-kx-muted xl:px-3.5 transition-colors hover:bg-kx-ink/5 hover:text-kx-ink ${FOCUS}`}
              >
                {l.label}
              </a>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleSignIn}
              className={`hidden rounded-full px-4 py-2 text-sm font-semibold text-kx-ink transition-colors hover:bg-kx-ink/5 md:inline-flex ${FOCUS}`}
            >
              Sign in
            </button>
            <span className="hidden sm:inline-flex">
              <PrimaryButton onClick={handleSignIn} size="md">
                Start free
              </PrimaryButton>
            </span>
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-expanded={menuOpen}
              aria-controls="site-menu"
              ref={menuButton}
              className={`inline-flex h-10 items-center gap-2 rounded-full border border-kx-line bg-kx-surface px-3.5 text-sm font-semibold text-kx-ink lg:hidden ${FOCUS}`}
            >
              {menuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
              Menu
            </button>
          </div>
        </nav>

        {menuOpen && (
          <div id="site-menu" className="mx-auto mt-2 max-h-[calc(100dvh-96px)] max-w-[1200px] overflow-y-auto overscroll-contain rounded-2xl border border-kx-line bg-kx-surface p-3 kx-float-shadow lg:hidden">
            <div className="flex flex-col">
              {navLinks.map((l) => (
                <a
                  key={l.label}
                  href={l.href}
                  onClick={() => setMenuOpen(false)}
                  className="rounded-xl px-3 py-3 text-base font-medium text-kx-ink hover:bg-kx-wash"
                >
                  {l.label}
                </a>
              ))}
              <div className="mt-2 border-t border-kx-line pt-3">
                <PrimaryButton onClick={handleSignIn} full />
              </div>
            </div>
          </div>
        )}
      </header>

      <main className="-mt-[76px]">
        <Hero onStart={handleSignIn} />
        <HowItWorks />
        <FeatureBento />
        <StyleShowcase />
        <SampleWeek />
        <Compare />
        <Pricing onStart={handleSignIn} />
        <Faq />
        <FinalCta onStart={handleSignIn} />
      </main>

      {/* The final panel above is already the call to action; a second one in the footer would repeat it. */}
      <Footer reviewLogin={reviewLogin} showCta={false} />
    </div>
  );
}
