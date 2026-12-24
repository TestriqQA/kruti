import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import CalendarClient from "@/components/CalendarClient";

export default async function CalendarPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return null;

  // Fetch user timezone
  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { timezone: true },
  });

  // Every post, so earlier months are never empty. Only the columns the calendar
  // shows: a full row also carries the text, prompts and image history.
  const plans = await prisma.contentPlan.findMany({
    where: { userId: session.user.id },
    select: {
      posts: {
        orderBy: { scheduledAt: "asc" },
        select: {
          id: true,
          title: true,
          style: true,
          scheduledAt: true,
          status: true,
          postedToLinkedIn: true,
          postError: true,
        },
      },
    },
    orderBy: { weekStart: "desc" },
  });
  const allPosts = plans.flatMap((p) => p.posts);

  return (
    <CalendarClient
      posts={allPosts}
      userTimezone={user?.timezone ?? "Asia/Kolkata"}
      nowIso={new Date().toISOString()}
    />
  );
}
