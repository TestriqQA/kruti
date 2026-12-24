import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { redirect } from "next/navigation";
import AnalyticsClient from "@/components/AnalyticsClient";
import { buildActivity } from "@/lib/activity-stats";
import ProFeaturePanel from "@/components/ProFeaturePanel";
import { getPlanState } from "@/lib/plan-state";

export default async function AnalyticsPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) redirect("/login");

  // Analytics is part of Content Pro. A Free account gets the page that says
  // so, and none of the queries below run for it.
  const { plan } = await getPlanState(session.user.id);
  if (plan === "free") {
    return (
      <ProFeaturePanel
        title="Analytics"
        description="See how many posts you wrote and published each week, and the days you post most."
      />
    );
  }

  const now = new Date();
  const eightWeeksAgo = new Date(now.getTime() - 8 * 7 * 24 * 60 * 60 * 1000);
  const ninetyDaysAgo = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);

  const userFilter = { plan: { userId: session.user.id } };

  const [
    postsByStatus,
    postsByType,
    linkedinPublished,
    linkedinErrors,
    totalPosts,
    weeklyPosts,
    heatmapPosts,
    engagementPosts,
    user,
  ] = await Promise.all([
    prisma.post.groupBy({
      by: ["status"],
      where: userFilter,
      _count: { _all: true },
    }),
    prisma.post.groupBy({
      by: ["postType"],
      where: userFilter,
      _count: { _all: true },
    }),
    prisma.post.count({ where: { ...userFilter, postedToLinkedIn: true } }),
    prisma.post.count({ where: { ...userFilter, postError: { not: null } } }),
    prisma.post.count({ where: userFilter }),
    prisma.post.findMany({
      where: { ...userFilter, createdAt: { gte: eightWeeksAgo } },
      select: { createdAt: true, postedToLinkedIn: true },
    }),
    prisma.post.findMany({
      where: { ...userFilter, createdAt: { gte: ninetyDaysAgo } },
      select: { createdAt: true },
    }),
    // Engagement data from published posts
    prisma.post.findMany({
      where: { ...userFilter, postedToLinkedIn: true },
      select: {
        id: true,
        title: true,
        postType: true,
        linkedinLikes: true,
        linkedinComments: true,
        linkedinShares: true,
        linkedinImpressions: true,
        engagementSyncedAt: true,
        createdAt: true,
      },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
    prisma.user.findUnique({ where: { id: session.user.id }, select: { timezone: true } }),
  ]);

  // Weeks, days and averages in the user's timezone (shared with the mobile API).
  const { weeklyActivity, calendarHeatmap, postsThisWeek, avgPostsPerWeek } = buildActivity(
    weeklyPosts,
    heatmapPosts,
    user?.timezone || "Asia/Kolkata",
    now
  );

  // Build status map
  const statusMap: Record<string, number> = {};
  postsByStatus.forEach((g) => {
    statusMap[g.status] = g._count._all;
  });

  // Build type map
  const typeMap: Record<string, number> = {};
  postsByType.forEach((g) => {
    typeMap[g.postType] = g._count._all;
  });

  const successRate = linkedinPublished + linkedinErrors > 0
    ? Math.round((linkedinPublished / (linkedinPublished + linkedinErrors)) * 100)
    : 0;

  // Aggregate engagement by post type
  const engagementByType: Record<string, { count: number; likes: number; comments: number; shares: number; impressions: number }> = {};
  engagementPosts.forEach((p) => {
    if (!engagementByType[p.postType]) {
      engagementByType[p.postType] = { count: 0, likes: 0, comments: 0, shares: 0, impressions: 0 };
    }
    const t = engagementByType[p.postType];
    t.count++;
    t.likes += p.linkedinLikes ?? 0;
    t.comments += p.linkedinComments ?? 0;
    t.shares += p.linkedinShares ?? 0;
    t.impressions += p.linkedinImpressions ?? 0;
  });

  // Aggregate engagement metrics
  const engagementTotals = {
    likes: 0,
    comments: 0,
    shares: 0,
    impressions: 0,
    hasSyncedData: false,
  };
  const engagementByPost = engagementPosts.map((p) => {
    const likes = p.linkedinLikes ?? 0;
    const comments = p.linkedinComments ?? 0;
    const shares = p.linkedinShares ?? 0;
    const impressions = p.linkedinImpressions ?? 0;
    engagementTotals.likes += likes;
    engagementTotals.comments += comments;
    engagementTotals.shares += shares;
    engagementTotals.impressions += impressions;
    if (p.engagementSyncedAt) engagementTotals.hasSyncedData = true;
    return {
      id: p.id,
      title: p.title,
      postType: p.postType,
      likes,
      comments,
      shares,
      impressions,
      engagementRate: impressions > 0
        ? Math.round(((likes + comments + shares) / impressions) * 1000) / 10
        : 0,
    };
  });

  return (
    <AnalyticsClient
      stats={{
        totalPosts,
        postsThisWeek,
        linkedinPublished,
        linkedinErrors,
        avgPostsPerWeek,
        successRate,
      }}
      postsByStatus={statusMap}
      postsByType={typeMap}
      weeklyActivity={weeklyActivity}
      calendarHeatmap={calendarHeatmap}
      engagement={{
        totals: engagementTotals,
        byPost: engagementByPost,
        byType: Object.entries(engagementByType).map(([type, data]) => ({
          postType: type,
          ...data,
          avgEngagement: data.impressions > 0
            ? Math.round(((data.likes + data.comments + data.shares) / data.impressions) * 1000) / 10
            : 0,
        })),
      }}
    />
  );
}
