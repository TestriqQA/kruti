import { notFound } from "next/navigation";
import LandingPage from "@/components/LandingPage";

/**
 * Dev-only: the public home page, viewable while signed in. The real "/"
 * redirects a signed-in visitor to /dashboard, so there is no other way to
 * look at the landing page without signing out. 404 in production.
 */
export default function HomePreview() {
  if (process.env.NODE_ENV === "production") notFound();
  return <LandingPage />;
}
