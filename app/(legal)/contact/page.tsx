import { COMPANY } from "@/lib/company";
import { Metadata } from "next";
import Link from "next/link";
import LegalContact from "@/components/LegalContact";
import LegalSection from "@/components/LegalSection";
import { absoluteUrl } from "@/lib/site-url";

/**
 * Public contact page. Every detail comes from lib/company.ts (through
 * LegalContact), so it cannot disagree with the footer or the legal pages.
 * Static server component: no form, no fetch. Public because /contact is not
 * in middleware.ts APP_ROUTE_PREFIXES.
 */
export const metadata: Metadata = {
  title: "Contact Us | Kruti.io",
  description:
    "Contact Kruti.io, a product of Cinute InfoMedia: registered address, phone and support email.",
  alternates: { canonical: absoluteUrl("/contact") },
};

export default function ContactPage() {
  return (
    <article>
      <div className="mb-10">
        <h1 className="text-3xl font-bold text-gray-900 dark:text-gray-100 mb-2">
          Contact Us
        </h1>
        <p className="text-sm text-gray-500 dark:text-gray-400">
          Kruti.io is a product of {COMPANY.name} ({COMPANY.constitution.toLowerCase()}).
        </p>
      </div>

      <LegalSection id="get-in-touch" title="1. Get in Touch">
        <p>
          For questions about your account, billing, refunds, cancellations or anything else
          about Kruti.io, contact us using the details below.
        </p>
        <div className="bg-gray-50 dark:bg-gray-800/50 rounded-xl p-4 mt-2 space-y-1.5">
          <LegalContact />
          <p>Website: kruti.io</p>
        </div>
      </LegalSection>

      <LegalSection id="response-time" title="2. Response Time">
        <p>
          We reply within <strong>24 hours on business days</strong>. Please include the email
          address of the LinkedIn account you sign in with, so we can find your account quickly.
        </p>
        <p>
          If you are signed in, you can also raise a ticket from <strong>Support</strong> in your
          Kruti.io dashboard. Replies appear there as well.
        </p>
      </LegalSection>

      <LegalSection id="policies" title="3. Policies">
        <p>
          Billing and refunds are covered by our{" "}
          <Link href="/refund" className="text-[#0A66C2] dark:text-blue-400 hover:underline">Refund Policy</Link>{" "}
          and{" "}
          <Link href="/shipping" className="text-[#0A66C2] dark:text-blue-400 hover:underline">Shipping &amp; Delivery Policy</Link>,
          and use of the service by our{" "}
          <Link href="/terms" className="text-[#0A66C2] dark:text-blue-400 hover:underline">Terms of Use</Link>{" "}
          and{" "}
          <Link href="/privacy" className="text-[#0A66C2] dark:text-blue-400 hover:underline">Privacy Policy</Link>.
        </p>
      </LegalSection>
    </article>
  );
}
