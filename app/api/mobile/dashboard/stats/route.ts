/**
 * GET /api/mobile/dashboard/stats
 * Returns post counts, subscription/cycle info, and the latest strategy.
 *
 * Place at: app/api/mobile/dashboard/stats/route.ts
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getMobileUserId } from "@/lib/mobileAuth";
import { postsRemainingInCycle, postLimitFor } from "@/lib/post-quota";

export async function GET(req: NextRequest) {
  const userId = await getMobileUserId(req);
  if (!userId)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const [user, plans] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      include: { subscription: true },
    }),
    prisma.contentPlan.findMany({
      where: { userId },
      include: { posts: true },
      orderBy: { weekStart: "desc" },
    }),
  ]);

  if (!user)
    return NextResponse.json({ error: "User not found" }, { status: 404 });

  const allPosts = plans.flatMap((p) => p.posts);
  const now = new Date();
  const weekAgo = new Date(now.getTime() - 7 * 86400000);

  const totalPosts = allPosts.length;
  const postsThisWeek = allPosts.filter(
    (p) => p.createdAt && new Date(p.createdAt) >= weekAgo,
  ).length;
  const ready = allPosts.filter((p) => p.status === "ready").length;
  const published = allPosts.filter(
    (p) => p.postedToLinkedIn || p.status === "published",
  ).length;
  const drafts = allPosts.filter((p) => p.status === "draft").length;

  const sub = user.subscription;
  // Both numbers come from lib/post-quota so the app, the website and the
  // generation route cannot disagree (postLimitFor gives the Free plan its
  // own cap, FREE_POST_LIMIT). It also handles the rollover: a cycle
  // older than 30 days has already rolled, and reporting the stale count here
  // showed "limit reached" for a batch the backend would happily allow.
  const POST_LIMIT_PER_CYCLE = postLimitFor(sub);
  const rawRemaining = postsRemainingInCycle(user.role, sub, now);
  // An admin is unlimited, which postsRemainingInCycle reports as Infinity -
  // and JSON turns that into null. The app expects a number here, so an admin
  // is reported as having a full allowance.
  const postsRemaining = Number.isFinite(rawRemaining) ? rawRemaining : POST_LIMIT_PER_CYCLE;
  const used = Math.max(0, POST_LIMIT_PER_CYCLE - postsRemaining);

  // Posts per generation batch = number of posting days (mirrors web).
  const schedule = user.postingSchedule
    ? (JSON.parse(user.postingSchedule) as { days: string[]; time: string })
    : { days: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"], time: "09:00" };
  const postsPerBatch = Math.max(1, schedule.days.length);

  // Where the next generated batch will start — the day after the last
  // scheduled post (skipping weekends), else today. Mirrors the website so the
  // dashboard can show "Jul 1 - Jul 5" before the user taps Generate.
  const scheduledDates = allPosts
    .filter((p) => p.scheduledAt)
    .map((p) => new Date(p.scheduledAt as Date).getTime());
  const nextStart = new Date();
  nextStart.setHours(0, 0, 0, 0);
  if (scheduledDates.length) {
    nextStart.setTime(Math.max(...scheduledDates));
    nextStart.setDate(nextStart.getDate() + 1);
    nextStart.setHours(0, 0, 0, 0);
    while (nextStart.getDay() === 0 || nextStart.getDay() === 6) {
      nextStart.setDate(nextStart.getDate() + 1);
    }
  }

  // Latest strategy (most recent plan)
  let latestStrategy: string | null = null;
  const latestPlan = plans[0];
  if (latestPlan?.strategy) {
    latestStrategy = latestPlan.strategy;
  }

  return NextResponse.json({
    stats: {
      totalPosts,
      postsThisWeek,
      ready,
      published,
      drafts,
    },
    subscription: {
      status: sub?.status ?? "none",
      // The trial was removed. Key kept for older app builds, always null.
      trialEnd: null,
      currentPeriodEnd: sub?.currentPeriodEnd ?? null,
      postsLimit: POST_LIMIT_PER_CYCLE,
      postsRemaining,
    },
    postsThisCycle: used,
    cycleLimit: POST_LIMIT_PER_CYCLE,
    cycleResetDate: sub?.cyclePostsResetAt ?? null,
    postsPerBatch,
    // For the "next batch covers Jul 1 - Jul 5" range on the dashboard.
    nextStartDate: nextStart.toISOString(),
    postingDays: schedule.days,
    latestStrategy,
    latestPlanWeekStart: latestPlan?.weekStart ?? null,
    // Drives the "complete your profile" hint on the dashboard — generation
    // quality depends on these being filled in.
    profile: {
      headline: user.headline ?? null,
      industry: user.industry ?? null,
    },
  });
}
