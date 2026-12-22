import { COMPANY, companyNameWithConstitution } from "@/lib/company";
import Link from "next/link";
import SignInButton from "@/components/SignInButton";
import { CookieSettingsButton } from "@/components/AnalyticsConsent";

const PRODUCT_LINKS = [
  { href: "/#how", label: "How it works" },
  { href: "/#features", label: "Features" },
  { href: "/#pricing", label: "Pricing" },
  { href: "/#faq", label: "FAQ" },
];

const RESOURCE_LINKS = [
  { href: "/blog", label: "Blog" },
];

const LEGAL_LINKS = [
  { href: "/contact", label: "Contact us" },
  { href: "/privacy", label: "Privacy" },
  { href: "/terms", label: "Terms" },
  { href: "/refund", label: "Refunds" },
  { href: "/shipping", label: "Shipping & delivery" },
  { href: "/cookies", label: "Cookies" },
  { href: "/disclaimer", label: "Disclaimer" },
];

function FooterColumn({
  title,
  links,
  extra,
}: {
  title: string;
  links: { href: string; label: string }[];
  extra?: React.ReactNode;
}) {
  return (
    <div>
      <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">{title}</h3>
      <ul className="mt-4 space-y-3">
        {links.map((l) => (
          <li key={l.href}>
            <Link
              href={l.href}
              className="text-sm text-gray-600 transition-colors hover:text-blue-600 dark:text-gray-400 dark:hover:text-blue-400"
            >
              {l.label}
            </Link>
          </li>
        ))}
        {extra && <li>{extra}</li>}
      </ul>
    </div>
  );
}

// reviewLogin is only ever true from LandingPage (home page, request-time). The
// blog and legal layouts are statically rendered, so they leave it off and their
// "Sign in" keeps going straight to LinkedIn: a build-time flag could outlive the
// REVIEW_LOGIN_* env and add a /login hop for real users. The reviewer starts on
// the home page, where every button is covered.
export default function Footer({ reviewLogin = false }: { reviewLogin?: boolean }) {
  const year = new Date().getFullYear();
  return (
    <footer className="mt-auto border-t border-gray-200 bg-[#F6F8FB] dark:border-white/10 dark:bg-[#0A0E14]">
      <div className="mx-auto max-w-7xl px-6 py-12 lg:py-14">
        <div className="grid grid-cols-2 gap-8 lg:grid-cols-5">
          {/* Brand */}
          <div className="col-span-2">
            <Link href="/" className="inline-flex items-center" aria-label="Kruti.io home">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/logo.png" alt="Kruti.io" className="h-16 w-auto" />
            </Link>
            <p className="mt-4 max-w-xs text-sm leading-relaxed text-gray-500 dark:text-gray-400">
              AI-powered LinkedIn content - 30 strategic posts, professional images, and newsletters
              every month, all in your authentic voice.
            </p>
          </div>

          <FooterColumn title="Product" links={PRODUCT_LINKS} />
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">Resources</h3>
            <ul className="mt-4 space-y-3">
              {RESOURCE_LINKS.map((l) => (
                <li key={l.href}>
                  <Link
                    href={l.href}
                    className="text-sm text-gray-600 transition-colors hover:text-blue-600 dark:text-gray-400 dark:hover:text-blue-400"
                  >
                    {l.label}
                  </Link>
                </li>
              ))}
              <li>
                <SignInButton
                  toLogin={reviewLogin}
                  className="text-sm text-gray-600 transition-colors hover:text-blue-600 dark:text-gray-400 dark:hover:text-blue-400"
                >
                  Sign in
                </SignInButton>
              </li>
            </ul>
          </div>
          <FooterColumn
            title="Legal"
            links={LEGAL_LINKS}
            extra={
              <CookieSettingsButton className="text-sm text-gray-600 transition-colors hover:text-blue-600 dark:text-gray-400 dark:hover:text-blue-400" />
            }
          />
        </div>

        {/* Who operates the service, site-wide. Reads from lib/company.ts so it
            cannot disagree with the legal pages, /contact or the JSON-LD. The
            proprietor's name and the GSTIN are deliberately not shown. */}
        <div className="mt-10 border-t border-gray-200 pt-6 dark:border-white/10">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="max-w-md">
              <p className="text-xs font-medium text-gray-600 dark:text-gray-300">
                Kruti.io is a product of {companyNameWithConstitution()}, {COMPANY.address.district},{" "}
                {COMPANY.address.region}, {COMPANY.address.country}.
              </p>
              <p className="mt-1.5 text-xs text-gray-500 dark:text-gray-400">
                <a
                  href={`mailto:${COMPANY.supportEmail}`}
                  className="transition-colors hover:text-blue-600 dark:hover:text-blue-400"
                >
                  {COMPANY.supportEmail}
                </a>
                {" "}&middot;{" "}
                <a
                  href={`tel:${COMPANY.phoneTel}`}
                  className="transition-colors hover:text-blue-600 dark:hover:text-blue-400"
                >
                  {COMPANY.phone}
                </a>
                {" "}&middot;{" "}
                <Link
                  href="/contact"
                  className="transition-colors hover:text-blue-600 dark:hover:text-blue-400"
                >
                  Contact us
                </Link>
              </p>
            </div>
            <p className="text-xs text-gray-400 dark:text-gray-500 sm:text-right">
              &copy; 2024-{year} {COMPANY.name}. All rights reserved.
            </p>
          </div>
        </div>
      </div>
    </footer>
  );
}
