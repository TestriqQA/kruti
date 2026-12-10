import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { redirect } from "next/navigation";
import SubscriptionGate from "@/components/SubscriptionGate";
import { isEntitledNow } from "@/lib/subscription-check";

export default async function SubscribePage() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) redirect("/login?callbackUrl=/subscribe");

  let sub = await prisma.subscription.findUnique({
    where: { userId: session.user.id },
  });

  if (!sub) {
    const trialEnd = new Date();
    trialEnd.setDate(trialEnd.getDate() + 7);
    try {
      sub = await prisma.subscription.create({
        data: {
          userId: session.user.id,
          status: "trialing",
          trialEnd,
          currency: "INR",
        },
      });
    } catch (err) {
      console.error("Failed to auto-create trial subscription on subscribe page:", err);
    }
  }

  // If already entitled on a paid plan, redirect to dashboard. Status alone is
  // not enough any more: a one-time mobile order keeps status "active" after its
  // period runs out (lib/entitlement.ts), and sending that user to the locked
  // dashboard would leave them no page to renew from.
  if (sub?.status === "active" && isEntitledNow(sub)) redirect("/dashboard");

  const now = new Date();
  const trialExpired =
    !sub || !sub.trialEnd || sub.trialEnd < now || sub.status === "canceled";
  const daysLeft = sub?.trialEnd
    ? Math.max(0, Math.ceil((sub.trialEnd.getTime() - now.getTime()) / 86400000))
    : 0;

  return <SubscriptionGate daysLeft={daysLeft} trialExpired={trialExpired} />;
}
