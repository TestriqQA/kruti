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
          trialEnd: true,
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
  // through whatever the row says - is not told to renew.
  const subscription = user?.subscription
    ? {
        ...user.subscription,
        displayStatus: subscriptionView({ ...user, role: session.user.role }).effectiveStatus,
      }
    : null;

  return <SettingsClient user={user ? { ...user, subscription } : null} />;
}
