import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { redirect } from "next/navigation";
import LandingPage from "@/components/LandingPage";
import LoginChooser from "@/components/LoginChooser";
import { isReviewLoginEnabled } from "@/lib/review-login";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: { callbackUrl?: string };
}) {
  const session = await getServerSession(authOptions);
  if (session) {
    redirect(searchParams.callbackUrl || "/dashboard");
  }
  // Decided on the server: only while the REVIEW_LOGIN_* env vars are set does
  // /login become a two-option sign-in page (LinkedIn + reviewer form). Otherwise
  // it is the landing page exactly as before, and the chooser's code is never sent.
  if (isReviewLoginEnabled()) {
    return <LoginChooser callbackUrl={searchParams.callbackUrl} />;
  }
  return <LandingPage callbackUrl={searchParams.callbackUrl} />;
}
