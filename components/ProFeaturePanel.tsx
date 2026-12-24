import Link from "next/link";
import { Lock } from "lucide-react";

/**
 * Shown in place of a page that is part of Content Pro (Analytics, Newsletter)
 * when the account is on the Free plan.
 *
 * The page's server component decides - it reads the plan from the database
 * and renders this instead of its client component, so none of the page's own
 * queries run. Nothing here is interactive beyond two links, so it needs no
 * client code and no plan context.
 */
export default function ProFeaturePanel({
  title,
  description,
}: {
  /** The page's name as the sidebar shows it, e.g. "Analytics". */
  title: string;
  /** One or two sentences on what the page does on Content Pro. */
  description: string;
}) {
  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <div className="card w-full max-w-md p-8 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-control bg-brand-tint text-brand">
          <Lock className="h-5 w-5" aria-hidden="true" />
        </div>
        <h1 className="mt-4 font-display text-xl font-bold text-text">
          {title} is part of Content Pro
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-text-2">{description}</p>
        <p className="mt-2 text-sm leading-relaxed text-text-2">
          Your account is on the Free plan.
        </p>
        <div className="mt-6 flex flex-col items-center justify-center gap-2 sm:flex-row">
          <Link
            href="/subscribe"
            className="btn-brand ring-focus inline-flex h-11 w-full items-center justify-center rounded-control px-5 text-[14px] font-semibold sm:w-auto"
          >
            See plans
          </Link>
          <Link
            href="/dashboard"
            className="ring-focus inline-flex h-11 w-full items-center justify-center rounded-control border border-edge px-5 text-[14px] font-medium text-text-2 transition-colors hover:border-brand-edge hover:text-text sm:w-auto"
          >
            Back to dashboard
          </Link>
        </div>
      </div>
    </div>
  );
}
