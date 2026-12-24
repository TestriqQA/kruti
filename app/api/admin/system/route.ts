import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import nextPackage from "next/package.json";
import { prisma } from "@/lib/prisma";
import { cleanupOldImages } from "@/lib/image-cleanup";

export async function GET() {
  const { error } = await requireAdmin();
  if (error) return error;

  const [
    userCount,
    accountCount,
    subscriptionCount,
    contentPlanCount,
    postCount,
    newsletterCount,
    recentErrors,
  ] = await Promise.all([
    prisma.user.count(),
    prisma.account.count(),
    prisma.subscription.count(),
    prisma.contentPlan.count(),
    prisma.post.count(),
    prisma.newsletter.count(),
    prisma.post.findMany({
      where: { postError: { not: null } },
      select: { id: true, title: true, postError: true, updatedAt: true },
      orderBy: { updatedAt: "desc" },
      take: 20,
    }),
  ]);

  return NextResponse.json({
    counts: {
      users: userCount,
      accounts: accountCount,
      subscriptions: subscriptionCount,
      contentPlans: contentPlanCount,
      posts: postCount,
      newsletters: newsletterCount,
    },
    recentErrors,
    environment: {
      nodeVersion: process.version,
      nextVersion: nextPackage.version,
      database: "PostgreSQL",
    },
  });
}

// Manual image cleanup trigger (admin only)
export async function POST() {
  const { error } = await requireAdmin();
  if (error) return error;

  const result = await cleanupOldImages();
  return NextResponse.json({
    message: result.skipped
      ? "Cleanup is turned off on this deployment (IMAGE_CLEANUP_ENABLED)"
      : result.refused
      ? `Cleanup deleted nothing: ${result.refused}`
      : `Cleanup complete: ${result.deleted} unused files deleted, ${result.errors} errors`,
    ...result,
  });
}
