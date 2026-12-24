import { COMPANY } from "@/lib/company";
import { Metadata } from "next";
import Link from "next/link";
import LegalContact from "@/components/LegalContact";
import LegalSection from "@/components/LegalSection";
import { absoluteUrl } from "@/lib/site-url";

/**
 * Shipping & Delivery Policy. Kruti.io is online software, so this page says
 * how access is delivered, not how goods are shipped. Static server component;
 * public because /shipping is not in middleware.ts APP_ROUTE_PREFIXES.
 */
export const metadata: Metadata = {
  title: "Shipping & Delivery Policy | Kruti.io",
  description:
    "Kruti.io is an online software service. Nothing physical is shipped; access is delivered online immediately after sign-up and payment.",
  alternates: { canonical: absoluteUrl("/shipping") },
};

export default function ShippingPolicyPage() {
  return (
    <article>
      <div className="mb-8">
        <h1 className="mb-3 font-kxd text-3xl font-semibold tracking-[-0.03em] text-kx-head sm:text-4xl">
          Shipping &amp; Delivery Policy
        </h1>
        <p className="text-sm text-kx-muted">
          Last Updated: December 11, 2026 &middot; Effective Date: December 11, 2026
        </p>
      </div>

      <LegalSection id="online-service" title="1. Online Service, Nothing Shipped">
        <p>
          <strong>Kruti.io</strong>, a product of <strong>{COMPANY.name}</strong> (a{" "}
          {COMPANY.constitution.toLowerCase()}), is an online software service used in a web
          browser. We do not sell or ship any physical goods, so no shipping charges apply and
          there is nothing to deliver to a postal address.
        </p>
      </LegalSection>

      <LegalSection id="delivery" title="2. How Access Is Delivered">
        <ul className="list-disc pl-5 space-y-1.5">
          <li>
            <strong>Free trial:</strong> your 7-day free trial starts as soon as you sign in to
            kruti.io with LinkedIn for the first time. No payment is needed.
          </li>
          <li>
            <strong>Paid subscription:</strong> Content Pro access is activated online
            immediately after your payment succeeds.
          </li>
          <li>
            Access is delivered to the Kruti.io account you signed in with (your LinkedIn
            sign-in). A payment confirmation is shown on screen, and Razorpay may also send you a
            receipt.
          </li>
          <li>
            Your subscription renews monthly. Each renewal continues your access without any
            further action from you, until you cancel.
          </li>
        </ul>
      </LegalSection>

      <LegalSection id="not-activated" title="3. If Access Is Not Activated">
        <p>
          If your access has not been activated within <strong>24 hours</strong> of a successful
          payment, please contact us with the email address of your account and the payment
          reference, and we will resolve it:
        </p>
        <div className="mt-3 space-y-2 rounded-2xl border border-kx-line bg-kx-wash p-5">
          <LegalContact />
        </div>
      </LegalSection>

      <LegalSection id="related" title="4. Related Policies">
        <p>
          For cancellations and refunds, see our{" "}
          <Link href="/refund" className="text-kx-cobalt underline-offset-4 hover:underline">Refund Policy</Link>.
          For the full terms of the service, see our{" "}
          <Link href="/terms" className="text-kx-cobalt underline-offset-4 hover:underline">Terms of Use</Link>.
        </p>
      </LegalSection>
    </article>
  );
}
