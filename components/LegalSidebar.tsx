"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import {
  Shield,
  FileText,
  CreditCard,
  Cookie,
  AlertTriangle,
  Mail,
  Truck,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { FOCUS } from "@/components/home/ui";

const LEGAL_PAGES = [
  { href: "/privacy", label: "Privacy Policy", icon: Shield },
  { href: "/terms", label: "Terms of Use", icon: FileText },
  { href: "/refund", label: "Refund Policy", icon: CreditCard },
  { href: "/shipping", label: "Shipping & Delivery", icon: Truck },
  { href: "/cookies", label: "Cookie Policy", icon: Cookie },
  { href: "/disclaimer", label: "Disclaimer", icon: AlertTriangle },
  { href: "/contact", label: "Contact Us", icon: Mail },
];

export default function LegalSidebar() {
  const pathname = usePathname();
  const stripRef = useRef<HTMLElement>(null);

  // Phones: bring the current page's pill into view. Seven pills do not fit
  // on a phone, so the later ones (Disclaimer, Contact Us) would otherwise be
  // highlighted off screen. Only the strip scrolls, never the page.
  useEffect(() => {
    const strip = stripRef.current;
    const pill = strip?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!strip || !pill) return;
    strip.scrollLeft = pill.offsetLeft - (strip.clientWidth - pill.offsetWidth) / 2;
  }, [pathname]);

  return (
    <>
      {/* Desktop sidebar */}
      <nav
        aria-label="Legal and contact pages"
        className="sticky top-28 hidden w-60 flex-shrink-0 self-start rounded-3xl border border-kx-line bg-kx-surface p-3 kx-card-shadow md:block"
      >
        <div className="space-y-1">
          {LEGAL_PAGES.map(({ href, label, icon: Icon }) => {
            const active = pathname === href;
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors",
                  FOCUS,
                  active
                    ? "bg-kx-cobalt-tint font-semibold text-kx-cobalt"
                    : "font-medium text-kx-muted hover:bg-kx-wash hover:text-kx-ink"
                )}
              >
                <Icon className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
                {label}
              </Link>
            );
          })}
        </div>
      </nav>

      {/* Mobile horizontal nav. It scrolls inside its own container, so the
          seven pills never make the page itself wider than the screen. */}
      <nav
        ref={stripRef}
        aria-label="Legal and contact pages"
        className="relative -mx-5 mb-4 overflow-x-auto px-5 pb-2 pt-1 sm:-mx-8 sm:px-8 md:hidden"
      >
        <div className="flex min-w-max gap-2">
          {LEGAL_PAGES.map(({ href, label, icon: Icon }) => {
            const active = pathname === href;
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 py-2 text-[13px] font-medium transition-colors",
                  FOCUS,
                  active
                    ? "border-kx-btn bg-kx-btn font-semibold text-white"
                    : "border-kx-line bg-kx-surface text-kx-muted hover:text-kx-ink"
                )}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                {label}
              </Link>
            );
          })}
        </div>
      </nav>
    </>
  );
}
