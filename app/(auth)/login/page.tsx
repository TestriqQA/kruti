import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { redirect } from "next/navigation";
import LandingPage from "@/components/LandingPage";
import LoginChooser from "@/components/LoginChooser";
import { isReviewLoginEnabled } from "@/lib/review-login";
import AuthErrorNotice from "@/components/AuthErrorNotice";
import { COMPANY } from "@/lib/company";

/**
 * The callbackUrl as a path on this site, or undefined. A signed-in visitor is
 * redirected to it straight from the server, so a full URL here made
 * kruti.io/login?callbackUrl=https://elsewhere an open redirect: a kruti.io
 * link that lands on any site. "//host" and "/\host" are other hosts too.
 */
function sameSitePath(raw: string | undefined): string | undefined {
  if (!raw || raw[0] !== "/" || raw[1] === "/" || raw[1] === "\\") return undefined;
  if (/[\u0000-\u001f\\]/.test(raw)) return undefined;
  return raw;
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: { callbackUrl?: string; error?: string };
}) {
  const callbackUrl = sameSitePath(searchParams.callbackUrl);
  const session = await getServerSession(authOptions);
  if (session) {
    redirect(callbackUrl || "/dashboard");
  }
  // Decided on the server: only while the REVIEW_LOGIN_* env vars are set does
  // /login become a two-option sign-in page (LinkedIn + reviewer form). Otherwise
  // it is the landing page exactly as before, and the chooser's code is never sent.
  // A failed sign-in lands here with ?error=<code> (pages.error): say why.
  const error = typeof searchParams.error === "string" ? searchParams.error.slice(0, 40) : "";
  const notice = error ? <AuthErrorNotice code={error} supportEmail={COMPANY.supportEmail} /> : null;
  if (isReviewLoginEnabled()) {
    return (
      <>
        {notice}
        <LoginChooser callbackUrl={callbackUrl} />
      </>
    );
  }
  return (
    <>
      {notice}
      <LandingPage callbackUrl={callbackUrl} />
    </>
  );
}
