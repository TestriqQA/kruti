import { COMPANY } from "@/lib/company";
import { Metadata } from "next";
import { absoluteUrl } from "@/lib/site-url";
import LegalContact from "@/components/LegalContact";
import LegalSection from "@/components/LegalSection";
import { CookieSettingsButton } from "@/components/AnalyticsConsent";

export const metadata: Metadata = {
  title: "Cookie Policy | Kruti.io",
  description:
    "Learn about the cookies and similar technologies used by Kruti.io.",
  alternates: { canonical: absoluteUrl("/cookies") },
};

export default function CookiePolicyPage() {
  return (
    <article>
      <div className="mb-8">
        <h1 className="mb-3 font-kxd text-3xl font-semibold tracking-[-0.03em] text-kx-head sm:text-4xl">
          Cookie Policy
        </h1>
        <p className="text-sm text-kx-muted">
          Last Updated: December 23, 2026 &middot; Effective Date: March 10, 2026
        </p>
      </div>

      <LegalSection id="what-are-cookies" title="1. What Are Cookies">
        <p>
          Cookies are small text files that are placed on your device (computer, smartphone,
          or tablet) when you visit a website. They are widely used to make websites work
          efficiently, provide information to site owners, and enhance user experience.
        </p>
        <p>
          This Cookie Policy explains how <strong>Kruti.io</strong>, operated by{" "}
          <strong>{COMPANY.name}</strong> (a {COMPANY.constitution.toLowerCase()}), uses cookies
          and similar technologies on kruti.io.
        </p>
      </LegalSection>

      <LegalSection id="cookies-we-use" title="2. Cookies We Use">
        <p>
          Kruti.io uses <strong>essential cookies</strong> required for the platform to
          function, and, only if you allow it, <strong>analytics cookies</strong> from Google
          Analytics. We do not use advertising or social media tracking cookies.
        </p>
        <p>
          Essential cookies are always on, because sign-in and payments cannot work without them.
          Analytics cookies are off until you choose &ldquo;Allow analytics&rdquo; on the cookie
          banner; until then the Google Analytics script is not loaded at all.
        </p>

        <div data-wide className="mt-4 overflow-x-auto rounded-2xl border border-kx-line">
          <table className="w-full min-w-[560px] text-sm">
            <thead className="bg-kx-wash">
              <tr>
                <th className="px-4 py-3 text-left font-semibold text-kx-ink">Cookie</th>
                <th className="px-4 py-3 text-left font-semibold text-kx-ink">Purpose</th>
                <th className="px-4 py-3 text-left font-semibold text-kx-ink">Type</th>
                <th className="px-4 py-3 text-left font-semibold text-kx-ink">Duration</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-kx-line border-t border-kx-line">
              <tr>
                <td className="px-4 py-3 align-top font-mono text-[13px] text-kx-ink">__Secure-next-auth.session-token</td>
                <td className="px-4 py-3 align-top text-kx-muted">Maintains your authenticated session using a signed JWT</td>
                <td className="px-4 py-3 align-top text-kx-muted">Essential</td>
                <td className="px-4 py-3 align-top text-kx-muted">24 hours</td>
              </tr>
              <tr>
                <td className="px-4 py-3 align-top font-mono text-[13px] text-kx-ink">__Host-next-auth.csrf-token</td>
                <td className="px-4 py-3 align-top text-kx-muted">Protects against cross-site request forgery (CSRF) attacks</td>
                <td className="px-4 py-3 align-top text-kx-muted">Essential</td>
                <td className="px-4 py-3 align-top text-kx-muted">Session</td>
              </tr>
              <tr>
                <td className="px-4 py-3 align-top font-mono text-[13px] text-kx-ink">__Secure-next-auth.callback-url</td>
                <td className="px-4 py-3 align-top text-kx-muted">Stores the redirect URL during the LinkedIn OAuth sign-in flow</td>
                <td className="px-4 py-3 align-top text-kx-muted">Essential</td>
                <td className="px-4 py-3 align-top text-kx-muted">Session</td>
              </tr>
              <tr>
                <td className="px-4 py-3 align-top font-mono text-[13px] text-kx-ink">__Secure-next-auth.state</td>
                <td className="px-4 py-3 align-top text-kx-muted">Guards the LinkedIn OAuth exchange against interception; set on each sign-in attempt</td>
                <td className="px-4 py-3 align-top text-kx-muted">Essential</td>
                <td className="px-4 py-3 align-top text-kx-muted">15 minutes</td>
              </tr>
              <tr>
                <td className="px-4 py-3 align-top font-mono text-[13px] text-kx-ink">site-gate</td>
                <td className="px-4 py-3 align-top text-kx-muted">Remembers that you passed the access gate, where one is enabled on a pre-release build</td>
                <td className="px-4 py-3 align-top text-kx-muted">Essential</td>
                <td className="px-4 py-3 align-top text-kx-muted">Session</td>
              </tr>
              <tr>
                <td className="px-4 py-3 align-top font-mono text-[13px] text-kx-ink">_ga</td>
                <td className="px-4 py-3 align-top text-kx-muted">Google Analytics: tells visits from the same browser apart, so we can count visitors</td>
                <td className="px-4 py-3 align-top text-kx-muted">Analytics (only with your consent)</td>
                <td className="px-4 py-3 align-top text-kx-muted">2 years</td>
              </tr>
              <tr>
                <td className="px-4 py-3 align-top font-mono text-[13px] text-kx-ink">_ga_S7N11CZFK4</td>
                <td className="px-4 py-3 align-top text-kx-muted">Google Analytics: keeps track of the current visit (session)</td>
                <td className="px-4 py-3 align-top text-kx-muted">Analytics (only with your consent)</td>
                <td className="px-4 py-3 align-top text-kx-muted">2 years</td>
              </tr>
            </tbody>
          </table>
        </div>
      </LegalSection>

      <LegalSection id="third-party-cookies" title="3. Third-Party Cookies">
        <p>
          Certain third-party services integrated with Kruti.io may set their own cookies when
          you interact with their features:
        </p>
        <ul className="list-disc pl-5 space-y-2">
          <li>
            <strong>Razorpay (Payment Processing):</strong> Razorpay&rsquo;s checkout script loads
            on dashboard pages where a subscription action is available &mdash; not only once you
            open the payment modal &mdash; and may set cookies for session management, fraud
            detection and payment processing from that point. Loading the script also discloses
            your IP address and browser to Razorpay. These cookies are governed by{" "}
            <a href="https://razorpay.com/privacy/" target="_blank" rel="noopener noreferrer" className="text-kx-cobalt underline-offset-4 hover:underline">
              Razorpay&rsquo;s Privacy Policy
            </a>.
          </li>
          <li>
            <strong>LinkedIn (OAuth Authentication):</strong> During the LinkedIn sign-in flow,
            LinkedIn may set cookies on their domain for authentication and security purposes.
            These are governed by{" "}
            <a href="https://www.linkedin.com/legal/cookie-policy" target="_blank" rel="noopener noreferrer" className="text-kx-cobalt underline-offset-4 hover:underline">
              LinkedIn&rsquo;s Cookie Policy
            </a>.
          </li>
          <li>
            <strong>Google Analytics (only if you allow analytics):</strong> loading it discloses
            your IP address and browser to Google, which uses the cookies above to measure page
            visits on our behalf. This is governed by{" "}
            <a href="https://policies.google.com/technologies/partner-sites" target="_blank" rel="noopener noreferrer" className="text-kx-cobalt underline-offset-4 hover:underline">
              how Google uses information from sites that use its services
            </a>.
          </li>
        </ul>
        <p>
          <strong>Note:</strong> Google AI API calls (Gemini) are made server-side and
          do not result in any client-side cookies being set by Google.
        </p>
      </LegalSection>

      <LegalSection id="local-storage" title="4. Local Storage and Similar Technologies">
        <p>
          In addition to cookies, Kruti.io may use browser local storage for the following:
        </p>
        <ul className="list-disc pl-5 space-y-1.5">
          <li>
            <strong>Theme preference</strong> (<code className="rounded-md bg-kx-wash px-1.5 py-0.5 text-[13px] text-kx-ink">theme</code>): your dark
            or light mode selection, so it persists between visits.
          </li>
          <li>
            <strong>Onboarding draft</strong>: while you are completing onboarding, your answers
            are saved in local storage so you do not lose them if you close the tab. This includes
            the professional details you type &mdash; your headline, industry, summary, skills,
            tone and target audience &mdash; and it is cleared once onboarding is submitted.
          </li>
          <li>
            <strong>Analytics choice</strong> (<code className="rounded-md bg-kx-wash px-1.5 py-0.5 text-[13px] text-kx-ink">kruti-analytics-consent-v1</code>):
            whether you allowed or declined analytics cookies, so we do not ask on every visit.
          </li>
          <li>
            <strong>Trial notice dismissal</strong>: a record that you dismissed the
            trial-ending notice, so it is not shown again the same day.
          </li>
        </ul>
        <p>
          These items are written by your browser and are not themselves transmitted to us.
          Be aware, though, that the onboarding answers held in the draft above are the same
          answers you then submit to us when you finish onboarding, and which we send to
          Google&rsquo;s Gemini API to generate your content. The local copy is a convenience,
          not a guarantee that the information stays on your device.
        </p>
      </LegalSection>

      <LegalSection id="managing-cookies" title="5. How to Manage Cookies">
        <p>
          <strong>Your analytics choice:</strong> you can allow or decline analytics cookies at any
          time. Declining stops Google Analytics and deletes its cookies from this site.
        </p>
        <p>
          <CookieSettingsButton className="rounded-full border border-kx-line bg-kx-surface px-4 py-2 text-sm font-semibold text-kx-ink transition-colors hover:bg-kx-wash focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kx-cobalt" />
        </p>
        <p>
          You can control and manage cookies through your browser settings. Most browsers allow
          you to:
        </p>
        <ul className="list-disc pl-5 space-y-1">
          <li>View what cookies are stored on your device</li>
          <li>Delete individual cookies or all cookies</li>
          <li>Block cookies from specific or all websites</li>
          <li>Set preferences for first-party vs. third-party cookies</li>
        </ul>
        <p className="mt-2">
          <strong>Important:</strong> If you block or delete essential cookies (particularly the{" "}
          <code className="rounded-md bg-kx-wash px-1.5 py-0.5 text-[13px] text-kx-ink">next-auth.session-token</code>),
          you will be unable to stay signed in to Kruti.io and will need to re-authenticate on
          each visit.
        </p>
        <p className="mt-2">
          For instructions on managing cookies in your browser, please refer to your browser&rsquo;s
          help documentation:
        </p>
        <ul className="list-disc pl-5 space-y-1">
          <li>
            <a href="https://support.google.com/chrome/answer/95647" target="_blank" rel="noopener noreferrer" className="text-kx-cobalt underline-offset-4 hover:underline">
              Google Chrome
            </a>
          </li>
          <li>
            <a href="https://support.mozilla.org/en-US/kb/clear-cookies-and-site-data-firefox" target="_blank" rel="noopener noreferrer" className="text-kx-cobalt underline-offset-4 hover:underline">
              Mozilla Firefox
            </a>
          </li>
          <li>
            <a href="https://support.apple.com/guide/safari/manage-cookies-sfri11471/mac" target="_blank" rel="noopener noreferrer" className="text-kx-cobalt underline-offset-4 hover:underline">
              Apple Safari
            </a>
          </li>
          <li>
            <a href="https://support.microsoft.com/en-us/microsoft-edge/delete-cookies-in-microsoft-edge-63947406-40ac-c3b8-57b9-2a946a29ae09" target="_blank" rel="noopener noreferrer" className="text-kx-cobalt underline-offset-4 hover:underline">
              Microsoft Edge
            </a>
          </li>
        </ul>
      </LegalSection>

      <LegalSection id="do-not-track" title="6. Do Not Track Signals">
        <p>
          Kruti.io does not currently respond to &ldquo;Do Not Track&rdquo; (DNT) browser signals.
          We do not use advertising cookies, so your browsing on our platform is not tracked for
          advertising purposes regardless of your DNT setting. Google Analytics runs only if you
          allow it on the cookie banner.
        </p>
      </LegalSection>

      <LegalSection id="changes" title="7. Changes to This Cookie Policy">
        <p>
          We may update this Cookie Policy from time to time to reflect changes in the cookies
          we use or for other operational, legal, or regulatory reasons. We will update the
          &ldquo;Last Updated&rdquo; date at the top of this page when changes are made.
        </p>
      </LegalSection>

      <LegalSection id="contact" title="8. Contact Us">
        <p>
          If you have questions about our use of cookies, please contact us:
        </p>
        <div className="mt-3 space-y-2 rounded-2xl border border-kx-line bg-kx-wash p-5">
          <LegalContact />
          <p>Website: kruti.io</p>
        </div>
      </LegalSection>
    </article>
  );
}
