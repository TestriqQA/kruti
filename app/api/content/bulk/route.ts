import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { checkActiveSubscription } from "@/lib/subscription-check";
import { checkProfileReady } from "@/lib/profile-guard";
import { notPublishingNow } from "@/lib/publish-lock";
import { armsInPast } from "@/lib/post-schedule";
import { localTimeToUTC, toZonedDayKey } from "@/lib/timezone";

// POST /api/content/bulk
// Body: { action: "schedule-time" | "status" | "delete", postIds: string[], time?: string, status?: string }
// "schedule-time": time = "HH:MM" in the USER's timezone; keeps each post's local date, updates time only
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const body = await req.json();
  const { action, postIds, time, status } = body as {
    action: string;
    postIds: string[];
    time?: string;      // "HH:MM" for schedule-time
    status?: string;
  };

  if (!action || !Array.isArray(postIds) || postIds.length === 0) {
    return NextResponse.json({ error: "action and postIds are required" }, { status: 400 });
  }

  // Verify all posts belong to this user
  const posts = await prisma.post.findMany({
    where: {
      id: { in: postIds },
      plan: { userId: session.user.id },
    },
    select: { id: true, scheduledAt: true, postedToLinkedIn: true, status: true },
  });

  if (posts.length !== postIds.length) {
    return NextResponse.json({ error: "Some posts not found or unauthorized" }, { status: 403 });
  }

  const validIds = posts.map((p) => p.id);

  // The account check is applied PER ACTION rather than to the whole route.
  // It passes for the Free plan and Content Pro alike (scheduling and status
  // are part of the Free plan); what it still does is refuse an account whose
  // plan row could not be set up.
  //
  // "delete" is deliberately exempt: it used to 403 for a lapsed user, meaning
  // they could not remove their own posts - a direct defect under DPDP s.12(3)
  // (right to erasure). Nothing about an account's plan may stop someone
  // deleting what is already theirs.
  if (action !== "delete") {
    const sub = await checkActiveSubscription(session.user.id);
    if (!sub.allowed) {
      return NextResponse.json(
        { error: sub.reason, subscriptionRequired: true },
        { status: 403 }
      );
    }
  }

  // Scheduling gate - per action, for the same reason the subscription gate
  // above is. "delete" and a move back to "draft" stay open; anything that arms
  // posts for the auto-post cron is blocked while the profile is incomplete.
  const armsSchedule =
    action === "schedule-time" || (action === "status" && status === "ready");
  if (armsSchedule) {
    const profile = await checkProfileReady(session.user.id);
    if (!profile.ready) {
      return NextResponse.json(
        { error: profile.message, profileIncomplete: true, gaps: profile.gaps },
        { status: 403 }
      );
    }
  }

  switch (action) {
    case "schedule-time": {
      const m = /^(\d{1,2}):(\d{2})$/.exec(time ?? "");
      if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) {
        return NextResponse.json({ error: "time is required (format HH:MM)" }, { status: 400 });
      }
      const hhmm = `${m[1].padStart(2, "0")}:${m[2]}`;

      // The time is the user's wall-clock time. The server runs in UTC, so
      // setHours() on a server Date stored 09:00 IST as 09:00 UTC (14:30 IST)
      // and could move a post to the previous day. Each post keeps its day as
      // the USER sees it; a post with no date goes to tomorrow, theirs.
      const user = await prisma.user.findUnique({ where: { id: session.user.id }, select: { timezone: true } });
      const tz = user?.timezone || "Asia/Kolkata";
      const now = Date.now();
      const tomorrow = toZonedDayKey(new Date(now + 24 * 60 * 60 * 1000), tz);
      // Already on LinkedIn: never re-armed, and reported as such.
      const onLinkedIn = posts.filter((p) => p.postedToLinkedIn).length;
      const planned = posts.filter((p) => !p.postedToLinkedIn).map((p) => {
        const day = p.scheduledAt ? toZonedDayKey(p.scheduledAt, tz) : tomorrow;
        return { id: p.id, at: localTimeToUTC(day, hhmm, tz) };
      });
      // A time already gone on that day is left alone rather than armed: the
      // auto-post cron would publish it at once, which is not what was asked.
      const future = planned.filter((p) => p.at.getTime() > now);

      // A post a publish is holding right now is skipped (lib/publish-lock.ts),
      // and so is one already on LinkedIn.
      const results = await prisma.$transaction(
        future.map((p) =>
          prisma.post.updateMany({
            where: { id: p.id, postedToLinkedIn: false, ...notPublishingNow() },
            // Re-arming starts the post fresh - see the PATCH route (postError / retry backoff).
            data: { scheduledAt: p.at, status: "ready", postError: null },
          })
        )
      );
      const updated = results.reduce((n, r) => n + r.count, 0);
      return NextResponse.json({
        updated,
        skippedPublishing: future.length - updated + onLinkedIn,
        skippedPast: planned.length - future.length,
      });
    }

    case "status": {
      // "published" is set only by a publish (see the PATCH route).
      const allowed = ["draft", "ready"];
      if (!status || !allowed.includes(status)) {
        return NextResponse.json({ error: "status must be draft or ready" }, { status: 400 });
      }
      // Marking Ready must not arm a post whose time has already passed: the
      // cron would publish it within a minute (armsInPast).
      const now = new Date();
      const past = new Set(
        posts
          .filter((p) => !p.postedToLinkedIn && armsInPast(p, { status, scheduledAt: p.scheduledAt }, now))
          .map((p) => p.id)
      );
      const result = await prisma.post.updateMany({
        where: {
          id: { in: validIds.filter((id) => !past.has(id)) },
          postedToLinkedIn: false,
          ...notPublishingNow(),
        },
        data: { status, postError: null },
      });
      return NextResponse.json({ updated: result.count, skippedPast: past.size });
    }

    case "delete": {
      const { count } = await prisma.post.deleteMany({
        where: {
          id: { in: validIds },
          postedToLinkedIn: false,
        },
      });
      return NextResponse.json({ deleted: count, skippedPublished: validIds.length - count });
    }

    default:
      return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  }
}
