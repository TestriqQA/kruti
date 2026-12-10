/**
 * PATCH  /api/mobile/newsletters/[id]  — schedule / status / edit content
 * DELETE /api/mobile/newsletters/[id]  — delete a newsletter
 *
 * Mobile (Bearer-auth) version of app/api/newsletter/[id]/route.ts.
 * Content is stored in Newsletter.body as a JSON string — identical to web,
 * so edits made on mobile show up on web (and email send) in real time.
 *
 * Place at: app/api/mobile/newsletters/[id]/route.ts
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getMobileUserId } from "@/lib/mobileAuth";
import { newsletterScheduleTime } from "@/lib/newsletter-send";
import { checkActiveSubscription } from "@/lib/subscription-check";
import { checkProfileReady } from "@/lib/profile-guard";

// The only statuses a client may set by hand. "sending" and "sent" belong to
// sendNewsletterNow / the send cron; letting the app write them would fake a
// delivery or wedge the row behind the in-flight lock.
const CLIENT_SETTABLE_STATUSES = new Set(["draft", "scheduled"]);

export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } },
) {
  const userId = await getMobileUserId(req);
  if (!userId)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  // Same entitlement gate as the website route. Without it a lapsed account
  // could keep using the app to do what the web paywall already refuses.
  const sub = await checkActiveSubscription(userId);
  if (!sub.allowed) {
    return NextResponse.json(
      { error: sub.reason, subscriptionRequired: true },
      { status: 403 },
    );
  }

  const newsletter = await prisma.newsletter.findUnique({
    where: { id: params.id },
  });
  if (!newsletter || newsletter.userId !== userId) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const body = await req.json();
  const updateData: Record<string, unknown> = {};

  // Echoing the row's CURRENT status back is a no-op, not a transition, so it
  // stays allowed: a client that saves the whole object (title edit on a sent
  // newsletter, say) must not get a 400 for a field it did not change.
  if (
    "status" in body &&
    body.status !== newsletter.status &&
    !CLIENT_SETTABLE_STATUSES.has(body.status)
  ) {
    return NextResponse.json(
      { error: "status must be draft or scheduled" },
      { status: 400 },
    );
  }

  // Scheduling gate, same rule as the website: a newsletter can still be
  // edited and saved, but not handed to the send cron while the profile is
  // incomplete.
  if (body.scheduledAt || body.status === "scheduled") {
    const profile = await checkProfileReady(userId);
    if (!profile.ready) {
      return NextResponse.json(
        { error: profile.message, profileIncomplete: true, gaps: profile.gaps },
        { status: 403 },
      );
    }
  }

  if ("scheduledAt" in body) {
    updateData.scheduledAt = newsletterScheduleTime(body.scheduledAt);
    if (body.scheduledAt) {
      updateData.status = "scheduled";
    } else if (newsletter.status === "scheduled") {
      updateData.status = "draft";
    }
  }

  if ("status" in body) {
    updateData.status = body.status;
  }

  if ("title" in body && typeof body.title === "string") {
    updateData.title = body.title;
  }

  // Newsletter content JSON (same column the web edit + email send use).
  if ("body" in body && typeof body.body === "string") {
    try {
      JSON.parse(body.body);
      updateData.body = body.body;
    } catch {
      return NextResponse.json(
        { error: "body must be valid JSON" },
        { status: 400 },
      );
    }
  }

  const updated = await prisma.newsletter.update({
    where: { id: params.id },
    data: updateData,
  });

  return NextResponse.json({ success: true, newsletter: updated });
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: { id: string } },
) {
  const userId = await getMobileUserId(req);
  if (!userId)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const newsletter = await prisma.newsletter.findUnique({
    where: { id: params.id },
  });
  if (!newsletter || newsletter.userId !== userId) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  await prisma.newsletter.delete({ where: { id: params.id } });
  return NextResponse.json({ success: true });
}