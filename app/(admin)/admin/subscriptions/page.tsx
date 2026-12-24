import { prisma } from "@/lib/prisma";
import AdminSubscriptionsClient from "@/components/AdminSubscriptionsClient";
import { isEntitledNow } from "@/lib/entitlement";

export default async function AdminSubscriptionsPage() {
  const subscriptions = await prisma.subscription.findMany({
    include: {
      user: { select: { id: true, name: true, email: true, image: true } },
    },
    orderBy: { updatedAt: "desc" },
  });

  const statusCounts = await prisma.subscription.groupBy({
    by: ["status"],
    _count: { _all: true },
  });

  const countsMap: Record<string, number> = {};
  for (const s of statusCounts) {
    countsMap[s.status] = s._count._all;
  }

  // Rows on the Free plan: every row that is not paid right now, whatever its
  // status word. Counted from the rows already loaded above - no extra query.
  const freeCount = subscriptions.filter((s) => !isEntitledNow(s)).length;

  return (
    <AdminSubscriptionsClient
      initialSubscriptions={JSON.parse(JSON.stringify(subscriptions))}
      statusCounts={countsMap}
      freeCount={freeCount}
    />
  );
}
