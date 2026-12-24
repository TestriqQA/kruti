import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import NewsletterClient from "@/components/NewsletterClient";
import ProFeaturePanel from "@/components/ProFeaturePanel";
import { getPlanState } from "@/lib/plan-state";

export default async function NewsletterPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return null;

  // Newsletters are part of Content Pro. A Free account gets the page that
  // says so, and none of the queries below run for it. Same rule as the
  // newsletter API routes (checkProAccess), so the page never offers what the
  // server will refuse.
  const { plan } = await getPlanState(session.user.id);
  if (plan === "free") {
    return (
      <ProFeaturePanel
        title="Newsletter"
        description="A monthly issue written from your content pillars and profile, which you can edit, schedule and send to yourself by email."
      />
    );
  }

  const newsletters = await prisma.newsletter.findMany({
    where: { userId: session.user.id },
    orderBy: { createdAt: "desc" },
  });

  const now = new Date();
  return (
    <NewsletterClient
      newsletters={newsletters}
      currentMonth={now.getMonth() + 1}
      currentYear={now.getFullYear()}
      loadedAt={now.toISOString()}
    />
  );
}
