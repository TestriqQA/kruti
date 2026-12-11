import { COMPANY } from "@/lib/company";

/**
 * The operating entity's identity and contact block, shared by the legal
 * pages and /contact.
 *
 * One component rather than copies because these pages name the CONTRACTING
 * PARTY - when that drifts between Terms and Privacy it is ambiguity about who
 * the user actually agreed with. Everything here reads from lib/company.ts.
 *
 * The proprietor's personal name and the GSTIN are deliberately left out; see
 * the header of lib/company.ts.
 */
export default function LegalContact() {
  const a = COMPANY.address;

  return (
    <>
      <p>
        <strong>{COMPANY.name}</strong>
        <br />
        <span className="text-sm text-gray-500 dark:text-gray-400">
          {COMPANY.constitution} &middot; Operator of Kruti.io
        </span>
      </p>

      <address className="not-italic leading-relaxed">
        {a.line1},<br />
        {a.line2},<br />
        {a.locality}, {a.district}, {a.region} {a.postalCode}, {a.country}
      </address>

      <p>
        Email:{" "}
        <a
          href={`mailto:${COMPANY.supportEmail}`}
          className="text-[#0A66C2] dark:text-blue-400 hover:underline"
        >
          {COMPANY.supportEmail}
        </a>
        <br />
        Phone:{" "}
        <a
          href={`tel:${COMPANY.phoneTel}`}
          className="text-[#0A66C2] dark:text-blue-400 hover:underline"
        >
          {COMPANY.phone}
        </a>
      </p>
    </>
  );
}
