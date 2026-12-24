import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const weekStart = searchParams.get("weekStart"); // ISO date string, e.g. "2026-03-09"
  const status = searchParams.get("status");

  // Post text only, for the search box on the Posts page, which loads older
  // posts without it.
  if (searchParams.get("fields") === "text") {
    const texts = await prisma.post.findMany({
      where: { plan: { userId: session.user.id } },
      select: { id: true, body: true },
    });
    return NextResponse.json(texts);
  }

  const plans = await prisma.contentPlan.findMany({
    where: {
      userId: session.user.id,
      ...(weekStart && {
        weekStart: {
          gte: new Date(weekStart),
          lt: new Date(new Date(weekStart).getTime() + 7 * 24 * 60 * 60 * 1000),
        },
      }),
    },
    include: {
      posts: {
        where: status ? { status } : undefined,
        orderBy: { scheduledAt: "asc" },
      },
    },
    orderBy: { weekStart: "desc" },
  });

  return NextResponse.json(plans);
}
