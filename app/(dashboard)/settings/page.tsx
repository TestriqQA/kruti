import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { redirect } from "next/navigation";
import SettingsClient from "@/components/SettingsClient";
import { subscriptionView } from "@/lib/subscription-check";

export default async function SettingsPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) redirect("/login");

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: {
      id: true,
      name: true,
      email: true,
      image: true,
      headline: true,
      summary: true,
      skills: true,
      industry: true,
      tonePrefs: true,
      positioning: true,
      contentGoals: true,
      contentStyles: true,
      targetAudience: true,
      humanMode: true,
      postingSchedule: true,
      postSignature: true,
      timezone: true,
      subscription: {
        select: {
          status: true,
          currentPeriodEnd: true,
          razorpayCustomerId: true,
          razorpaySubscriptionId: true,
          currency: true,
        },
      },
    },
  });

  // Resolved here, on the server clock, so the badge, the renewal line and the
  // Subscribe button all follow the gate's rule (lib/entitlement.ts) instead of
  // the stored status, which stays "active" after a one-time period ends.
  // Role comes from the session (no query) so an admin - whom the gates let
  // through whatever the row says - is not told to renew. The plan goes along
  // for the same reason: an admin or lifetime account is on Content Pro even
  // with no paid row, and must not be shown the Free plan card.
  const view = user ? subscriptionView({ ...user, role: session.user.role }) : null;
  const subscription =
    user?.subscription && view
      ? {
          ...user.subscription,
          displayStatus: view.effectiveStatus,
        }
      : null;

  return (
    <SettingsClient
      user={user && view ? { ...user, subscription, plan: view.plan } : null}
    />
  );
}
