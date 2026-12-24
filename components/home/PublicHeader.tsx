"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Linkedin, Menu, X } from "lucide-react";
import SignInButton from "@/components/SignInButton";
import { BrandLogo, FOCUS } from "@/components/home/ui";

/**
 * The floating glass navigation for every public page except the home page
 * (which has its own copy wired to its in-page sections and sign-in handler).
 * Same shape and behaviour, with links that lead back to the home sections.
 */
const LINKS = [
  { href: "/#how", label: "How it works" },
  { href: "/#features", label: "Features" },
  { href: "/#pricing", label: "Pricing" },
  { href: "/blog", label: "Blog" },
  { href: "/contact", label: "Contact" },
];

export default function PublicHeader() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);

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

  return (
    <header className="sticky top-0 z-50 px-3 pt-3 font-kxb sm:px-5">
      <nav
        aria-label="Main"
        className={`mx-auto flex h-[68px] max-w-[1200px] items-center justify-between rounded-2xl border pl-4 pr-3 transition-all duration-300 sm:pl-5 ${
          scrolled || menuOpen
            ? "border-kx-line bg-kx-surface/80 backdrop-blur-xl kx-card-shadow"
            : "border-transparent bg-transparent"
        }`}
      >
        <Link href="/" aria-label="Kruti.io home" className={`rounded-xl ${FOCUS}`}>
          <BrandLogo className="h-12 sm:h-14" />
        </Link>

        <div className="hidden items-center gap-1 lg:flex">
          {LINKS.map((l) => (
            <Link
              key={l.label}
              href={l.href}
              className={`whitespace-nowrap rounded-full px-3.5 py-2 text-sm font-medium text-kx-muted transition-colors hover:bg-kx-ink/5 hover:text-kx-ink ${FOCUS}`}
            >
              {l.label}
            </Link>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <SignInButton
            className={`hidden items-center gap-2 rounded-full bg-kx-btn px-5 py-2.5 text-sm font-semibold text-white shadow-[0_1px_0_0_rgb(255_255_255/0.25)_inset,0_12px_28px_-10px_rgb(37_99_235/0.65)] transition-all duration-200 hover:-translate-y-0.5 hover:bg-kx-btn-hover sm:inline-flex ${FOCUS}`}
          >
            <Linkedin className="h-4 w-4" />
            Start free
          </SignInButton>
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
            {LINKS.map((l) => (
              <Link
                key={l.label}
                href={l.href}
                onClick={() => setMenuOpen(false)}
                className="rounded-xl px-3 py-3 text-base font-medium text-kx-ink hover:bg-kx-wash"
              >
                {l.label}
              </Link>
            ))}
            <div className="mt-2 border-t border-kx-line pt-3">
              <SignInButton
                className={`inline-flex w-full items-center justify-center gap-2.5 rounded-full bg-kx-btn px-7 py-3.5 text-[15px] font-semibold text-white hover:bg-kx-btn-hover ${FOCUS}`}
              >
                <Linkedin className="h-[18px] w-[18px]" />
                Start free with LinkedIn
              </SignInButton>
            </div>
          </div>
        </div>
      )}
    </header>
  );
}

/**
 * The band under the header on inner pages: the same aurora as the home hero,
 * smaller. The header floats over it, so it starts with room for the header.
 * Pull it up under the header with the -mt on the wrapper that renders both.
 */
export function PageIntro({
  eyebrow,
  title,
  lead,
  children,
  align = "center",
}: {
  eyebrow?: string;
  title: React.ReactNode;
  lead?: React.ReactNode;
  children?: React.ReactNode;
  align?: "center" | "left";
}) {
  const centered = align === "center";
  return (
    <div className="relative -mt-[80px] overflow-hidden border-b border-kx-line pb-12 pt-32 sm:pb-16 sm:pt-36">
      <div className="kx-aurora pointer-events-none absolute inset-0" aria-hidden="true" />
      <div className="kx-grid-lines pointer-events-none absolute inset-0" aria-hidden="true" />
      <div className={`relative mx-auto w-full max-w-[1200px] px-5 sm:px-8 ${centered ? "text-center" : ""}`}>
        {eyebrow && (
          <span className="inline-flex items-center gap-2 rounded-full border border-kx-line bg-kx-surface px-3.5 py-1.5 text-[13px] font-semibold text-kx-navy kx-card-shadow">
            <span className="h-1.5 w-1.5 rounded-full bg-kx-cobalt" />
            {eyebrow}
          </span>
        )}
        <h1 className={`mt-5 font-kxd text-4xl font-semibold leading-[1.06] tracking-[-0.03em] text-kx-head sm:text-5xl lg:text-6xl ${centered ? "mx-auto max-w-4xl" : "max-w-3xl"}`}>
          {title}
        </h1>
        {lead && (
          <p className={`mt-5 text-[17px] leading-relaxed text-kx-muted sm:text-lg ${centered ? "mx-auto max-w-2xl" : "max-w-2xl"}`}>{lead}</p>
        )}
        {children}
      </div>
    </div>
  );
}
