import { notFound } from "next/navigation";
import LoginChooser from "@/components/LoginChooser";
import AuthErrorNotice from "@/components/AuthErrorNotice";
import { COMPANY } from "@/lib/company";

/**
 * Dev-only: the /login chooser and the sign-in error notice, viewable while
 * signed in (the real /login redirects a signed-in visitor). 404 in production.
 */
export default function LoginPreview({ searchParams }: { searchParams: { error?: string } }) {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <>
      {searchParams.error ? <AuthErrorNotice code={searchParams.error.slice(0, 40)} supportEmail={COMPANY.supportEmail} /> : null}
      <LoginChooser />
    </>
  );
}
