import { cache } from "react";
import { getSubscriptionState } from "@/lib/subscription-check";

/**
 * getSubscriptionState(), asked once per request.
 *
 * The dashboard layout needs the plan for every page, and the Analytics and
 * Newsletter pages need it again to decide what to render. React's cache()
 * gives the page the answer the layout already fetched, so a Content Pro
 * account pays for the lookup once per page load, as it did before plans
 * existed.
 *
 * Server components only. Routes, cron jobs and scripts call
 * getSubscriptionState() / checkProAccess() directly: cache() only exists
 * inside a React server render.
 */
export const getPlanState = cache(getSubscriptionState);
