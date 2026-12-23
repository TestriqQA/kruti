import { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  CircleHelp,
  Clock,
  LifeBuoy,
  Mail,
  MapPin,
  Phone,
  ReceiptText,
  Tag,
  UserX,
  type LucideIcon,
} from "lucide-react";
import ContactForm from "@/components/ContactForm";
import Footer from "@/components/Footer";
import PublicHeader, { PageIntro } from "@/components/home/PublicHeader";
import { COMPANY, companyAddressLine, companyNameWithConstitution, companyPostalAddress } from "@/lib/company";
import { absoluteUrl } from "@/lib/site-url";

/**
 * Public contact page. Every detail comes from lib/company.ts (the same
 * values LegalContact and the footer show), so it cannot disagree with them.
 * Server component; the only interactive part is <ContactForm />, which posts
 * to /api/contact (the message is emailed to the support mailbox, not stored).
 * Lives outside the (legal) group, so it brings its own header and footer.
 * Public because /contact is not in middleware.ts APP_ROUTE_PREFIXES.
 */
export const metadata: Metadata = {
  title: "Contact Us | Kruti.io",
  description:
    "Contact Kruti.io, a product of Cinute InfoMedia: registered address, phone and support email.",
  alternates: { canonical: absoluteUrl("/contact") },
};

const FOCUS =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kx-cobalt";
const WRAP = "mx-auto w-full max-w-[1200px] px-5 sm:px-8";
const CARD = "rounded-3xl border border-kx-line bg-kx-surface kx-card-shadow";
const CHIP = "flex h-11 w-11 flex-none items-center justify-center rounded-2xl";
const TEXT_LINK = `rounded font-semibold text-kx-cobalt underline-offset-4 hover:underline ${FOCUS}`;

const HELP_LINKS: readonly { href: string; title: string; line: string; icon: LucideIcon; chip: string }[] = [
  {
    href: "/#faq",
    title: "Frequently asked questions",
    line: "Short answers to what people ask us most often.",
    icon: CircleHelp,
    chip: "bg-kx-cobalt-tint text-kx-cobalt",
  },
  {
    href: "/refund",
    title: "Refunds and cancellation",
    line: "How to cancel, and when a refund applies.",
    icon: ReceiptText,
    chip: "bg-kx-leaf-tint text-kx-leaf",
  },
  {
    href: "/#pricing",
    title: "Pricing",
    line: "What the free trial and the paid plan include.",
    icon: Tag,
    chip: "bg-kx-violet-tint text-kx-violet",
  },
  {
    href: "/delete-account",
    title: "Delete your account",
    line: "How to remove your account and your data.",
    icon: UserX,
    chip: "bg-kx-wash text-kx-navy",
  },
];

const POLICY_LINKS: readonly { href: string; label: string }[] = [
  { href: "/privacy", label: "Privacy" },
  { href: "/terms", label: "Terms" },
  { href: "/refund", label: "Refund" },
  { href: "/shipping", label: "Shipping and delivery" },
  { href: "/cookies", label: "Cookies" },
  { href: "/disclaimer", label: "Disclaimer" },
];

export default function ContactPage() {
  const a = COMPANY.address;
  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(companyAddressLine())}`;

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "ContactPage",
    name: "Contact Kruti.io",
    url: absoluteUrl("/contact"),
    mainEntity: {
      "@type": "Organization",
      name: COMPANY.name,
      url: absoluteUrl("/"),
      email: COMPANY.supportEmail,
      telephone: COMPANY.phoneTel,
      address: companyPostalAddress(),
      contactPoint: {
        "@type": "ContactPoint",
        contactType: "customer support",
        email: COMPANY.supportEmail,
        telephone: COMPANY.phoneTel,
      },
    },
  };

  return (
    <div className="flex min-h-screen flex-col bg-kx-page font-kxb text-kx-ink antialiased">
      <script
        type="application/ld+json"
        // "<" is escaped so no value can close the script tag.
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
      />
      <PublicHeader />
      <main className="flex-1">
        <PageIntro
          eyebrow="Contact"
          title="Talk to the Kruti team"
          lead="Questions about your account, billing or anything else about Kruti.io? Write to us and we will reply within 24 hours on business days."
        />

        <section className={`${WRAP} py-16 sm:py-20`}>
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:gap-10">
            {/* Form: first in the source, so it is first on a phone. */}
            <div className="min-w-0 lg:col-span-7">
              <div className="relative overflow-hidden rounded-3xl border border-kx-line bg-kx-surface p-6 kx-float-shadow sm:p-10">
                <div
                  className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#2563EB] via-[#6D4AE8] to-[#2563EB]"
                  aria-hidden="true"
                />
                <h2 className="font-kxd text-2xl font-semibold tracking-tight text-kx-head sm:text-3xl">
                  Send us a message
                </h2>
                <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-kx-muted">
                  Tell us what you need and where to reach you. Your message goes straight to our support
                  mailbox.
                </p>
                <div className="mt-8">
                  <ContactForm />
                </div>
              </div>
            </div>

            {/* Details */}
            <div className="grid min-w-0 grid-cols-1 content-start gap-6 md:grid-cols-2 lg:col-span-5 lg:grid-cols-1">
              {/* Tablet: this card on the left, the two short cards stacked beside it. */}
              <div className={`${CARD} min-w-0 p-6 sm:p-8 md:row-span-2 lg:row-span-1`}>
                <h2 className="font-kxd text-xl font-semibold tracking-tight text-kx-head">Reach us directly</h2>
                <ul className="mt-6 space-y-6">
                  <li className="flex items-start gap-4">
                    <span className={`${CHIP} bg-kx-cobalt-tint text-kx-cobalt`}>
                      <Mail className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-kx-muted">Email</p>
                      <a
                        href={`mailto:${COMPANY.supportEmail}`}
                        className={`mt-1 inline-block break-all rounded text-[15px] font-semibold text-kx-head transition-colors hover:text-kx-cobalt ${FOCUS}`}
                      >
                        {COMPANY.supportEmail}
                      </a>
                    </div>
                  </li>
                  <li className="flex items-start gap-4">
                    <span className={`${CHIP} bg-kx-leaf-tint text-kx-leaf`}>
                      <Phone className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-kx-muted">Phone</p>
                      <a
                        href={`tel:${COMPANY.phoneTel}`}
                        className={`mt-1 inline-block rounded text-[15px] font-semibold text-kx-head transition-colors hover:text-kx-cobalt ${FOCUS}`}
                      >
                        {COMPANY.phone}
                      </a>
                    </div>
                  </li>
                  <li className="flex items-start gap-4">
                    <span className={`${CHIP} bg-kx-violet-tint text-kx-violet`}>
                      <MapPin className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-kx-muted">Registered address</p>
                      <address className="mt-1 text-[15px] not-italic leading-relaxed text-kx-ink">
                        <span className="font-semibold text-kx-head">{COMPANY.name}</span>
                        <br />
                        {a.line1}
                        <br />
                        {a.line2}
                        <br />
                        {a.locality}, {a.district}
                        <br />
                        {a.region} {a.postalCode}, {a.country}
                      </address>
                      <a
                        href={mapsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`mt-3 inline-flex items-center gap-1.5 text-sm ${TEXT_LINK}`}
                      >
                        Open in Google Maps
                        <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                        <span className="sr-only">(opens in a new tab)</span>
                      </a>
                    </div>
                  </li>
                </ul>
              </div>

              <div className={`${CARD} flex min-w-0 items-start gap-4 p-6 sm:p-8`}>
                <span className={`${CHIP} bg-kx-wash text-kx-navy`}>
                  <Clock className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <h2 className="font-kxd text-lg font-semibold tracking-tight text-kx-head">Response time</h2>
                  <p className="mt-2 text-[15px] leading-relaxed text-kx-muted">
                    We reply within 24 hours on business days. To help us find your account, include the email
                    address of the LinkedIn account you sign in with.
                  </p>
                </div>
              </div>

              <div className="flex min-w-0 items-start gap-4 rounded-3xl border border-kx-cobalt/20 bg-kx-cobalt-tint p-6 sm:p-8">
                <span className={`${CHIP} bg-kx-surface text-kx-cobalt`}>
                  <LifeBuoy className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <h2 className="font-kxd text-lg font-semibold tracking-tight text-kx-head">Already a customer?</h2>
                  <p className="mt-2 text-[15px] leading-relaxed text-kx-ink">
                    When you are signed in, you can raise a ticket from Support in your dashboard. Our replies
                    appear there as well.
                  </p>
                  <Link href="/support" className={`group mt-4 inline-flex items-center gap-1.5 text-[15px] ${TEXT_LINK}`}>
                    Open Support
                    <ArrowRight
                      className="h-4 w-4 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none"
                      aria-hidden="true"
                    />
                  </Link>
                </div>
              </div>

              <p className="px-1 text-sm leading-relaxed text-kx-muted md:col-span-2 lg:col-span-1">
                Kruti.io is a product of {companyNameWithConstitution()}.
              </p>
            </div>
          </div>
        </section>

        <section className="border-y border-kx-line bg-kx-wash" aria-labelledby="before-you-write">
          <div className={`${WRAP} py-16 sm:py-20`}>
            <div className="max-w-2xl">
              <h2
                id="before-you-write"
                className="font-kxd text-3xl font-semibold tracking-tight text-kx-head sm:text-4xl"
              >
                Before you write
              </h2>
              <p className="mt-4 text-[17px] leading-relaxed text-kx-muted">
                Your answer may already be on one of these pages.
              </p>
            </div>
            <ul className="mt-10 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {HELP_LINKS.map(({ href, title, line, icon: Icon, chip }) => (
                <li key={href} className="min-w-0">
                  <Link
                    href={href}
                    className={`group flex h-full flex-col rounded-2xl border border-kx-line bg-kx-surface p-6 kx-card-shadow transition-all duration-200 hover:-translate-y-1 hover:border-kx-cobalt/40 motion-reduce:transition-none motion-reduce:hover:translate-y-0 ${FOCUS}`}
                  >
                    <span className={`${CHIP} ${chip}`}>
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <span className="mt-5 font-kxd text-lg font-semibold tracking-tight text-kx-head">{title}</span>
                    <span className="mt-2 text-[15px] leading-relaxed text-kx-muted">{line}</span>
                    <span className="mt-auto inline-flex items-center gap-1.5 pt-5 text-sm font-semibold text-kx-cobalt">
                      Read
                      <ArrowRight
                        className="h-4 w-4 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none"
                        aria-hidden="true"
                      />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <nav aria-label="Policies" className={`${WRAP} py-10 sm:py-12`}>
          <div className="flex flex-wrap items-center gap-2.5 text-sm">
            <span className="mr-2 font-kxd text-base font-semibold tracking-tight text-kx-head">Policies</span>
            {POLICY_LINKS.map(({ href, label }) => (
              <Link
                key={href}
                href={href}
                className={`rounded-full border border-kx-line bg-kx-surface px-4 py-2 font-medium text-kx-ink transition-colors hover:border-kx-cobalt/50 hover:text-kx-cobalt ${FOCUS}`}
              >
                {label}
              </Link>
            ))}
          </div>
        </nav>
      </main>
      <Footer />
    </div>
  );
}
