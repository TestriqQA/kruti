import { COMPANY, companyNameWithConstitution } from "@/lib/company";
import Link from "next/link";
import { Clock, Linkedin, Mail, MapPin, Phone } from "lucide-react";
import SignInButton from "@/components/SignInButton";
import { CookieSettingsButton } from "@/components/AnalyticsConsent";
import { BrandLogo } from "@/components/home/ui";

type FooterLink = { href: string; label: string };

const PRODUCT_LINKS: FooterLink[] = [
  { href: "/#how", label: "How it works" },
  { href: "/#features", label: "Features" },
  { href: "/#styles", label: "Image styles" },
  { href: "/#sample", label: "A sample week" },
  { href: "/#pricing", label: "Pricing" },
  { href: "/#faq", label: "FAQ" },
];

const COMPANY_LINKS_BEFORE_SIGN_IN: FooterLink[] = [
  { href: "/contact", label: "Contact us" },
  { href: "/blog", label: "Blog" },
];

const COMPANY_LINKS_AFTER_SIGN_IN: FooterLink[] = [
  { href: "/support", label: "Support for customers" },
  { href: "/delete-account", label: "Delete your account" },
];

const LEGAL_LINKS: FooterLink[] = [
  { href: "/privacy", label: "Privacy" },
  { href: "/terms", label: "Terms" },
  { href: "/refund", label: "Refunds" },
  { href: "/shipping", label: "Shipping & delivery" },
  { href: "/cookies", label: "Cookies" },
  { href: "/disclaimer", label: "Disclaimer" },
];

// Written out here (not imported from components/home/ui.tsx): that module is
// "use client", so its string constants are not usable in this server component.
const FOCUS =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kx-cobalt";
/** One footer link. 32px tall so it is easy to tap on a phone. */
const LINK = `inline-flex min-h-[32px] items-center rounded-md text-left text-sm text-kx-muted transition-colors hover:text-kx-cobalt ${FOCUS}`;
const HEADING = "font-kxd text-[15px] font-semibold tracking-tight text-kx-head";
const CHIP =
  "flex h-9 w-9 flex-none items-center justify-center rounded-xl border border-kx-line bg-kx-surface text-kx-cobalt";
const CONTACT_LINK = `inline-block py-1.5 [overflow-wrap:anywhere] rounded-md text-kx-ink underline-offset-4 transition-colors hover:text-kx-cobalt hover:underline ${FOCUS}`;

function FooterLinks({ links }: { links: FooterLink[] }) {
  return (
    <>
      {links.map((l) => (
        <li key={l.href} className="min-w-0">
          <Link href={l.href} className={LINK}>
            {l.label}
          </Link>
        </li>
      ))}
    </>
  );
}

// reviewLogin is only ever true from LandingPage (home page, request-time). The
// blog and legal layouts are statically rendered, so they leave it off and their
// "Sign in" keeps going straight to LinkedIn: a build-time flag could outlive the
// REVIEW_LOGIN_* env and add a /login hop for real users. The reviewer starts on
// the home page, where every button is covered.
//
// showCta: the slim call-to-action card at the top. A page that already ends in
// its own call to action (the home page's final panel) can pass false so the two
// do not sit back to back.
export default function Footer({
  reviewLogin = false,
  showCta = true,
}: {
  reviewLogin?: boolean;
  showCta?: boolean;
}) {
  const year = new Date().getFullYear();
  const a = COMPANY.address;
  return (
    <footer className="relative mt-auto overflow-hidden border-t border-kx-line bg-kx-wash font-kxb text-kx-ink">
      {/* A light surface on purpose: the logo has navy lettering, and on the old
          dark footer it had to sit on a white plate. */}
      <div aria-hidden="true" className="kx-aurora pointer-events-none absolute inset-0 opacity-50" />

      <div className="relative mx-auto w-full max-w-[1200px] px-5 py-14 sm:px-8 lg:py-16">
        {showCta && (
          <div className="mb-14 flex flex-col gap-6 rounded-3xl border border-kx-line bg-kx-surface p-6 kx-card-shadow sm:p-8 lg:flex-row lg:items-center lg:justify-between lg:gap-10 lg:px-10">
            <h2 className="min-w-0 text-balance font-kxd text-2xl font-semibold leading-tight tracking-tight text-kx-head sm:text-[1.75rem]">
              Ready to put your LinkedIn on schedule?
            </h2>
            <div className="flex flex-none flex-col items-start gap-3 sm:flex-row sm:items-center sm:gap-5 lg:flex-col lg:items-center lg:gap-2.5">
              <SignInButton
                toLogin={reviewLogin}
                className={`inline-flex items-center justify-center gap-2.5 rounded-full bg-kx-btn px-6 py-3 text-[15px] font-semibold text-white shadow-[0_1px_0_0_rgb(255_255_255/0.25)_inset,0_12px_28px_-10px_rgb(37_99_235/0.65)] transition-all duration-200 hover:-translate-y-0.5 hover:bg-kx-btn-hover motion-reduce:transform-none ${FOCUS}`}
              >
                <Linkedin className="h-[18px] w-[18px]" aria-hidden="true" />
                Start free with LinkedIn
              </SignInButton>
              <p className="text-sm text-kx-muted">7 days free. No credit card needed.</p>
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-x-6 gap-y-12 sm:grid-cols-3 lg:grid-cols-12 lg:gap-x-8">
          {/* Brand and contact. Every detail reads from lib/company.ts so it
              cannot disagree with the legal pages, /contact or the JSON-LD. The
              proprietor's name and the GSTIN are deliberately not shown. */}
          <div className="col-span-2 grid min-w-0 grid-cols-1 content-start gap-y-7 sm:col-span-3 sm:grid-cols-2 sm:gap-x-10 lg:col-span-5 lg:grid-cols-1 lg:pr-10">
            <div className="min-w-0">
              <Link href="/" aria-label="Kruti.io home" className={`inline-flex items-center rounded-xl ${FOCUS}`}>
                <BrandLogo className="h-14" />
              </Link>
              <p className="mt-5 font-kxd text-xl font-semibold tracking-tight text-kx-head">
                Generate. Schedule. Forget.
              </p>
              <p className="mt-2 max-w-sm text-sm leading-relaxed text-kx-muted">
                LinkedIn posts, images and newsletters written in your voice and published on your schedule.
              </p>
            </div>

            <ul className="min-w-0 space-y-4 text-sm">
              <li className="flex items-start gap-3">
                <span className={CHIP} aria-hidden="true">
                  <MapPin className="h-4 w-4" />
                </span>
                <address className="min-w-0 not-italic leading-relaxed text-kx-ink">
                  <span className="block font-semibold text-kx-head">{COMPANY.name}</span>
                  <span className="block">{a.line1},</span>
                  <span className="block">{a.line2},</span>
                  <span className="block">
                    {a.locality}, {a.district}, {a.region} {a.postalCode}, {a.country}
                  </span>
                </address>
              </li>
              <li className="flex items-center gap-3">
                <span className={CHIP} aria-hidden="true">
                  <Phone className="h-4 w-4" />
                </span>
                <a href={`tel:${COMPANY.phoneTel}`} className={`min-w-0 tabular-nums ${CONTACT_LINK}`}>
                  {COMPANY.phone}
                </a>
              </li>
              <li className="flex items-center gap-3">
                <span className={CHIP} aria-hidden="true">
                  <Mail className="h-4 w-4" />
                </span>
                <a href={`mailto:${COMPANY.supportEmail}`} className={`min-w-0 ${CONTACT_LINK}`}>
                  {COMPANY.supportEmail}
                </a>
              </li>
              <li className="flex items-center gap-3">
                <span className={CHIP} aria-hidden="true">
                  <Clock className="h-4 w-4" />
                </span>
                <p className="min-w-0 text-kx-muted">We reply within 24 hours on business days.</p>
              </li>
            </ul>
          </div>

          <nav aria-label="Product" className="min-w-0 lg:col-span-2">
            <h2 className={HEADING}>Product</h2>
            <ul className="mt-3 space-y-1">
              <FooterLinks links={PRODUCT_LINKS} />
            </ul>
          </nav>

          <nav aria-label="Company" className="min-w-0 lg:col-span-3">
            <h2 className={HEADING}>Company</h2>
            <ul className="mt-3 space-y-1">
              <FooterLinks links={COMPANY_LINKS_BEFORE_SIGN_IN} />
              <li className="min-w-0">
                <SignInButton toLogin={reviewLogin} className={LINK}>
                  Sign in
                </SignInButton>
              </li>
              <FooterLinks links={COMPANY_LINKS_AFTER_SIGN_IN} />
            </ul>
          </nav>

          {/* Two columns of links on a phone, where this block takes the full row. */}
          <nav aria-label="Legal" className="col-span-2 min-w-0 sm:col-span-1 lg:col-span-2">
            <h2 className={HEADING}>Legal</h2>
            <ul className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1 sm:grid-cols-1">
              <FooterLinks links={LEGAL_LINKS} />
              <li className="min-w-0">
                <CookieSettingsButton className={LINK} />
              </li>
            </ul>
          </nav>
        </div>

        {/* Who operates the service, site-wide. Reads from lib/company.ts so it
            cannot disagree with the legal pages, /contact or the JSON-LD. */}
        <div className="mt-14 border-t border-kx-line pt-6">
          <div className="flex flex-col gap-2 text-[13px] leading-relaxed sm:flex-row sm:items-start sm:justify-between sm:gap-8">
            <div className="min-w-0">
              <p className="text-kx-ink">
                Kruti.io is a product of {companyNameWithConstitution()}, {a.district}, {a.region}, {a.country}.
              </p>
              <p className="mt-1 text-kx-muted">Payments are processed securely by Razorpay.</p>
            </div>
            <p className="text-kx-muted sm:flex-none sm:text-right">
              &copy; 2024-{year} {COMPANY.name}. All rights reserved.
            </p>
          </div>
        </div>
      </div>
    </footer>
  );
}
