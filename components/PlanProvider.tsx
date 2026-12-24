"use client";

import { createContext, useContext, type ReactNode } from "react";

export type Plan = "free" | "pro";

/**
 * The account's plan, for client components inside the dashboard.
 *
 * The dashboard layout reads the plan from the database once
 * (getSubscriptionState) and puts it here, so a screen can hide or relabel a
 * paid control without its own request and without the session cookie, whose
 * claims can lag the database.
 *
 * The default is "pro" on purpose: a component rendered outside the provider
 * (admin pages, previews) behaves exactly as it did before plans existed. This
 * is presentation only - every paid route checks the plan again on the server.
 */
const PlanContext = createContext<Plan>("pro");

export function PlanProvider({ plan, children }: { plan: Plan; children: ReactNode }) {
  return <PlanContext.Provider value={plan}>{children}</PlanContext.Provider>;
}

export function usePlan(): { plan: Plan; isPro: boolean; isFree: boolean } {
  const plan = useContext(PlanContext);
  return { plan, isPro: plan === "pro", isFree: plan === "free" };
}
