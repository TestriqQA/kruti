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

  // No row yet: the account starts on the Free plan (no trial, no end date).
  if (!sub) {
    try {
      sub = await prisma.subscription.create({
        data: {
          userId: session.user.id,
          status: "free",
          currency: "INR",
        },
      });
    } catch (err) {
      console.error("Failed to auto-create the Free plan row on subscribe page:", err);
    }
  }

  // If already entitled on a paid plan, redirect to dashboard. Status alone is
  // not enough any more: a one-time mobile order keeps status "active" after its
  // period runs out (lib/entitlement.ts), and sending that user to the
  // dashboard would leave them no page to renew from.
  if (sub?.status === "active" && isEntitledNow(sub)) redirect("/dashboard");

  return <SubscriptionGate />;
}
