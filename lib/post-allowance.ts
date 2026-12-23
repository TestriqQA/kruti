import { prisma } from "@/lib/prisma";
import { postLimitFor } from "@/lib/post-quota";

export type AllowanceClaim =
  | { ok: true; refund: () => Promise<void> }
  | { ok: false; message: string; status: number };

/**
 * Takes `count` posts from the user's allowance for this cycle, in one
 * statement that tests and increments together - the same claim the posts
 * pipeline makes (lib/generation/posts.ts). For paths that create a post
 * outside that pipeline: Duplicate used to make new posts for free, so a user
 * at 7/7 (trial) or 30/30 could duplicate and regenerate without limit, and
 * each copy came with two fresh AI image generations.
 *
 * Admins are not limited. The 30-day window is reset here the way the
 * pipeline resets it. `refund` hands the posts back when the insert fails.
 */
export async function claimPostAllowance(userId: string, count = 1): Promise<AllowanceClaim> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true, subscription: true },
  });
  const none = async () => {};
  if (user?.role === "admin") return { ok: true, refund: none };
  const subscription = user?.subscription;
  if (!subscription) {
    return { ok: false, message: "We could not read your subscription. Please reload and try again.", status: 409 };
  }

  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  if (!subscription.cyclePostsResetAt || subscription.cyclePostsResetAt < thirtyDaysAgo) {
    await prisma.subscription.updateMany({
      where: { id: subscription.id, OR: [{ cyclePostsResetAt: null }, { cyclePostsResetAt: { lt: thirtyDaysAgo } }] },
      data: { postsGeneratedThisCycle: 0, cyclePostsResetAt: new Date() },
    });
  }

  const limit = postLimitFor(subscription);
  const claimed = await prisma.subscription.updateMany({
    where: { id: subscription.id, postsGeneratedThisCycle: { lte: limit - count } },
    data: { postsGeneratedThisCycle: { increment: count } },
  });
  if (claimed.count === 0) {
    return { ok: false, message: `You have used all ${limit} posts for this cycle.`, status: 429 };
  }
  return {
    ok: true,
    refund: async () => {
      try {
        await prisma.subscription.updateMany({
          where: { id: subscription.id, postsGeneratedThisCycle: { gte: count } },
          data: { postsGeneratedThisCycle: { decrement: count } },
        });
      } catch (err) {
        console.error(`[allowance] could not refund ${count} post(s) to subscription ${subscription.id}:`, (err as Error).message);
      }
    },
  };
}
