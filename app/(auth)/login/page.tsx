import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { redirect } from "next/navigation";
import LandingPage from "@/components/LandingPage";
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
  // Server-side so the reviewer form is absent from the page entirely unless the
  // REVIEW_LOGIN_* env vars are set.
  return (
    <LandingPage
      callbackUrl={searchParams.callbackUrl}
      reviewLogin={isReviewLoginEnabled()}
    />
  );
}
