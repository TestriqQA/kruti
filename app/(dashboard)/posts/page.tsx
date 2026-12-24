import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import PostsClient from "@/components/PostsClient";
import { format } from "date-fns";
import { postsRemainingInCycle } from "@/lib/post-quota";
import { sortPostsForDisplay } from "@/lib/post-sort";

/**
 * Every post is listed, but only the newest batches arrive with their text.
 * The list itself never shows the text; it is there for search, and by far the
 * largest part of a post. PostsClient fetches the rest on the first search.
 */
const BATCHES_WITH_TEXT = 8;

/** The values of the Status filter a link may open the page with. */
const STATUS_FILTERS = ["draft", "ready", "published", "attention"];

export default async function PostsPage({ searchParams }: { searchParams: { status?: string | string[] } }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return null;

  const [plans, recentPlans, user, subscription] = await Promise.all([
    // Only what the list shows: a full row also carries the image history,
    // prompts and signature, which would all be sent to the browser.
    prisma.contentPlan.findMany({
      where: { userId: session.user.id },
      select: {
        weekStart: true,
        posts: {
          orderBy: { scheduledAt: "asc" },
          select: {
            id: true,
            title: true,
            postType: true,
            style: true,
            scheduledAt: true,
            status: true,
            imageUrl: true,
            postedToLinkedIn: true,
            linkedinPostId: true,
            postError: true,
            createdAt: true,
          },
        },
      },
      orderBy: { weekStart: "desc" },
    }),
    prisma.contentPlan.findMany({
      where: { userId: session.user.id },
      select: { weekStart: true, strategy: true, posts: { select: { id: true, body: true } } },
      orderBy: { weekStart: "desc" },
      take: BATCHES_WITH_TEXT,
    }),
    // Both needed by the "Generate Posts" button in the header.
    prisma.user.findUnique({
      where: { id: session.user.id },
      select: { role: true },
    }),
    prisma.subscription.findUnique({
      where: { userId: session.user.id },
      select: { postsGeneratedThisCycle: true, cyclePostsResetAt: true, status: true },
    }),
  ]);

  // Flattened across plans, then re-sorted: generation day first, schedule
  // second. The query's own order (plan.weekStart desc, then scheduledAt asc)
  // cannot express this, because weekStart is the week a plan covers rather
  // than when it was generated - a batch generated today for a future week
  // sorted by that future week and could sit below an older batch.
  const bodyById = new Map(recentPlans.flatMap((p) => p.posts.map((post) => [post.id, post.body] as const)));
  const allPosts = sortPostsForDisplay(
    plans.flatMap((p) =>
      p.posts.map((post) => ({
        ...post,
        body: bodyById.get(post.id),
        weekLabel: `Posts from ${format(new Date(p.weekStart), "MMM d, yyyy")}`,
      }))
    )
  );

  // recentPlans is sorted weekStart desc, so the first is the current strategy.
  const recentPlan = recentPlans[0]
    ? { strategy: recentPlans[0].strategy, weekStart: recentPlans[0].weekStart }
    : null;

  const initialStatus =
    typeof searchParams.status === "string" && STATUS_FILTERS.includes(searchParams.status)
      ? searchParams.status
      : "all";

  return (
    <PostsClient
      // A new filter in the link starts the list afresh; so does going back to /posts.
      key={initialStatus}
      initialStatus={initialStatus}
      posts={allPosts}
      recentPlan={recentPlan}
      postsRemaining={postsRemainingInCycle(user?.role, subscription)}
    />
  );
}
