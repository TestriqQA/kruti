import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { prisma } from "@/lib/prisma";
import { entitledSubscriptionWhere } from "@/lib/entitlement";

export async function GET(req: NextRequest) {
  const { error } = await requireAdmin();
  if (error) return error;

  const { searchParams } = new URL(req.url);
  const status = searchParams.get("status");

  // "free" is a plan, not one status word: every row that is not paid right
  // now (free, trialing, none, canceled, past_due, unpaid, and a paid row whose
  // period ended). The opposite of the rule every gate uses, so the Free tab
  // cannot disagree with what the account can actually do.
  const where =
    status === "free"
      ? { NOT: entitledSubscriptionWhere() }
      : status
        ? { status }
        : {};

  const subscriptions = await prisma.subscription.findMany({
    where,
    include: {
      user: { select: { id: true, name: true, email: true, image: true } },
    },
    orderBy: { updatedAt: "desc" },
  });

  return NextResponse.json({ subscriptions });
}
