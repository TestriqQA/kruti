import { notFound } from "next/navigation";
import BakeoffClient from "@/components/BakeoffClient";

export const dynamic = "force-dynamic";

/**
 * DEV ONLY image bake-off: generate, blind-rate and compare image models on
 * the same prompts. 404s in production for the same reason /render-preview
 * does - it sits outside APP_ROUTE_PREFIXES in middleware.ts, so nothing else
 * would stop it being public. Its API (/api/dev/bakeoff) is guarded the same way.
 */
export default function BakeoffPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <BakeoffClient />;
}
