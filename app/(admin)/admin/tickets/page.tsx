import { prisma } from "@/lib/prisma";
import AdminTicketsClient from "@/components/AdminTicketsClient";
import { CLOSED_STATUS, replyCutoff } from "@/lib/support";

export default async function AdminTicketsPage() {
  const cutoff = replyCutoff();

  const select = {
    id: true,
    description: true,
    screenshots: true,
    status: true,
    category: true,
    createdAt: true,
    // Drives the "Last updated" column. Prisma maintains it via @updatedAt,
    // so it moves on a status change or an admin reply without us setting it.
    updatedAt: true,
    user: { select: { name: true, email: true, image: true } },
    replies: {
      // Same age filter the user sees, so admins are not looking at a reply
      // the user no longer has.
      where: { createdAt: { gte: cutoff } },
      orderBy: { createdAt: "asc" as const },
      select: { id: true, message: true, createdAt: true, readAt: true, authorRole: true },
    },
  };

  const [active, closed, total, openCount] = await Promise.all([
    // Every ticket that still needs someone, however old: only closed ones may
    // drop off the list.
    prisma.supportTicket.findMany({
      where: { status: { not: CLOSED_STATUS } },
      orderBy: { createdAt: "desc" },
      select,
    }),
    // By last change, so a ticket stays in view right after it is closed.
    prisma.supportTicket.findMany({
      where: { status: CLOSED_STATUS },
      take: 50,
      orderBy: { updatedAt: "desc" },
      select,
    }),
    prisma.supportTicket.count(),
    prisma.supportTicket.count({ where: { status: "open" } }),
  ]);

  const tickets = [...active, ...closed].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

  return (
    <AdminTicketsClient
      initialTickets={tickets.map((t) => ({
        ...t,
        createdAt: t.createdAt.toISOString(),
        updatedAt: t.updatedAt.toISOString(),
        replies: t.replies.map((r) => ({
          ...r,
          createdAt: r.createdAt.toISOString(),
          readAt: r.readAt ? r.readAt.toISOString() : null,
        })),
      }))}
      total={total}
      openCount={openCount}
    />
  );
}
