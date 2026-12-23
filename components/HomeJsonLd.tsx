import { absoluteUrl } from "@/lib/site-url";
import { COMPANY, companyPostalAddress } from "@/lib/company";

/**
 * Organization, WebSite and SoftwareApplication JSON-LD for the homepage
 * (D-05, spec S-03).
 *
 * A server component with no "use client", so the markup is in view-source
 * rather than injected after hydration - S-03 requires it to be server-rendered,
 * and a crawler that does not run JavaScript must still see it.
 *
 * The FAQPage block is NOT here. It is emitted by Faq() in
 * components/home/Closing.tsx, built from the same `faqs` array
 * (components/home/content.ts, five questions) the page renders, because S-03
 * requires the schema to match the visible FAQ word for word. Generating it from
 * S-09's 13 questions while the page shows these five would be a mismatch, and
 * replacing the visible FAQ is D-09, which is blocked on F-03/F-04/F-05/F-07.
 *
 * The operating entity (legalName, registered address, email, telephone) comes
 * from lib/company.ts, so it matches the footer, /contact and the legal pages.
 * Kruti.io is a product of Cinute InfoMedia, a sole proprietorship.
 *
 * Deliberately omitted, per S-03:
 *   - Organization.sameAs: waits on the LinkedIn company page, YouTube, Product
 *     Hunt and G2 profiles existing. S-03: "Do not add placeholder links."
 *   - aggregateRating / review: S-03 forbids these until real, verifiable
 *     reviews exist, because Google treats invented ratings as spam.
 */

const BRAND_LINE =
  "Kruti.io is an AI LinkedIn content platform by Cinute InfoMedia, India. It generates 30 posts, images and newsletter drafts a month, which you review and publish through LinkedIn's official API.";

const organization = {
  "@context": "https://schema.org",
  "@type": "Organization",
  name: "Kruti.io",
  legalName: COMPANY.name,
  url: absoluteUrl("/"),
  logo: absoluteUrl("/logo.png"),
  description: BRAND_LINE,
  address: companyPostalAddress(),
  email: COMPANY.supportEmail,
  telephone: COMPANY.phoneTel,
  contactPoint: {
    "@type": "ContactPoint",
    contactType: "customer support",
    email: COMPANY.supportEmail,
    telephone: COMPANY.phoneTel,
    url: absoluteUrl("/contact"),
  },
  // Disambiguates the brand from the unrelated entities that dominate the
  // "kruti" SERP - Ola Krutrim's Kruti assistant and the Kruti Dev font.
  // These are descriptive facts, not links, so no placeholder URLs are invented.
  alternateName: "Kruti.io - AI LinkedIn content platform",
};

const website = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  name: "Kruti.io",
  url: absoluteUrl("/"),
  publisher: { "@type": "Organization", name: "Kruti.io" },
};

const softwareApplication = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: "Kruti.io",
  applicationCategory: "BusinessApplication",
  operatingSystem: "Web",
  url: absoluteUrl("/"),
  description:
    "AI tool that plans, writes, schedules and publishes LinkedIn posts, images and newsletter drafts.",
  publisher: { "@type": "Organization", name: "Kruti.io", legalName: COMPANY.name },
  // The trial plus the one paid plan, in both currencies the homepage shows
  // (₹999 and $19, from hooks/useCheckout.ts PRICE). Keep in step with `trial`
  // and `pro` in components/home/content.ts (rendered by Pricing() in
  // components/home/Closing.tsx).
  offers: [
    {
      "@type": "Offer",
      name: "7-day free trial",
      price: "0",
      priceCurrency: "INR",
      description:
        "7-day free trial with no credit card: personalized content strategy, up to 7 AI-generated posts, images and carousels, and automatic publishing to LinkedIn.",
    },
    {
      "@type": "Offer",
      name: "Content Pro (India)",
      price: "999",
      priceCurrency: "INR",
      description:
        "Monthly subscription: up to 30 AI-generated posts every 30 days, content strategy, images and carousels, scheduling and automatic publishing, and newsletter drafts.",
    },
    {
      "@type": "Offer",
      name: "Content Pro (international)",
      price: "19",
      priceCurrency: "USD",
      description:
        "Monthly subscription for customers outside India: up to 30 AI-generated posts every 30 days, content strategy, images and carousels, scheduling and automatic publishing, and newsletter drafts.",
    },
  ],
};

export default function HomeJsonLd() {
  return (
    <>
      {[organization, website, softwareApplication].map((block, i) => (
        <script
          // Each block gets its own <script> tag, as S-03 specifies.
          key={i}
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(block) }}
        />
      ))}
    </>
  );
}
