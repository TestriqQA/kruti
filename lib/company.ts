/**
 * The operating entity and contact details every public page shows.
 *
 * Kruti.io is a product of Cinute InfoMedia, a SOLE PROPRIETORSHIP registered
 * in Maharashtra, India. It is not a private limited company or an LLP - never
 * write "Pvt. Ltd.", "Private Limited" or "LLP" after the name anywhere.
 * (Cinute Digital Private Limited is a different, unrelated legal entity.)
 *
 * Single source of truth: the footer, the five legal pages, /contact,
 * /shipping, the Organization JSON-LD and llms.txt all read from here, so the
 * name, address and contact details cannot disagree between them. Change a
 * value HERE, never in a page.
 *
 * Why it is shown: India's DPDP Act 2023 requires a Data Fiduciary to be
 * identifiable and contactable, and Razorpay's website verification expects
 * the operating entity, its address and working contact details to appear on
 * the merchant's site. The entity was removed from the site on 26 Oct 2026
 * (commit c0db951) and restored, with the owner's approval, for that review.
 *
 * Deliberately NOT shown on public pages: the proprietor's personal name and
 * the GSTIN. The owner removed both earlier and has not asked for them back;
 * they are in git history (c0db951^) if that changes. Add them here, not in a
 * page.
 *
 * The support email is a real, monitored mailbox. support@kruti.io does not
 * exist - do not reintroduce it.
 */

export const COMPANY = {
  /** Trading name, as it should appear to users. */
  name: "Cinute InfoMedia",
  /** Legal constitution - a sole proprietorship, not a company or an LLP. */
  constitution: "Sole proprietorship",

  /** Registered address, as on the GST registration certificate. */
  address: {
    line1: "2nd Floor, Shop No. 3, Ashley Tower",
    line2: "St Jalaram Bapa Marg, Mira Road East",
    locality: "Mira Bhayandar",
    district: "Thane",
    region: "Maharashtra",
    postalCode: "401107",
    country: "India",
    countryCode: "IN",
  },

  /** Display form. */
  phone: "+91 90049 88859",
  /** E.164 form, for tel: links and schema.org telephone. */
  phoneTel: "+919004988859",

  supportEmail: "support@cinuteinfomedia.com",
} as const;

/** "Cinute InfoMedia (sole proprietorship)" - the name with its constitution. */
export function companyNameWithConstitution(): string {
  return `${COMPANY.name} (${COMPANY.constitution.toLowerCase()})`;
}

/** One-line registered address. */
export function companyAddressLine(): string {
  const a = COMPANY.address;
  return `${a.line1}, ${a.line2}, ${a.locality}, ${a.district}, ${a.region} ${a.postalCode}, ${a.country}`;
}

/** schema.org PostalAddress, for the Organization JSON-LD. */
export function companyPostalAddress() {
  const a = COMPANY.address;
  return {
    "@type": "PostalAddress",
    streetAddress: `${a.line1}, ${a.line2}`,
    addressLocality: a.locality,
    addressRegion: a.region,
    postalCode: a.postalCode,
    addressCountry: a.countryCode,
  };
}
