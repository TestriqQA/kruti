/**
 * PATCH  /api/mobile/newsletters/[id]  — schedule / status / edit content
 *        (Content Pro only)
 * DELETE /api/mobile/newsletters/[id]  — delete a newsletter (open to the
 *        Free plan too: removing your own content is never a paid feature)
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
import {
  applyNewsletterPatch,
  isClientSettableStatus,
  isSendInFlight,
  newsletterScheduleTime,
} from "@/lib/newsletter-send";
import { checkProAccess, proRequiredBody } from "@/lib/subscription-check";
import { checkProfileReady } from "@/lib/profile-guard";

export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } },
) {
  const userId = await getMobileUserId(req);
  if (!userId)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  // Same gate as the website route: newsletters are a Content Pro feature, so
  // the Free plan cannot edit or schedule one from the app either.
  const sub = await checkProAccess(userId, "Newsletters");
  if (!sub.allowed) {
    return NextResponse.json(proRequiredBody(sub.reason!), { status: 403 });
  }

  const newsletter = await prisma.newsletter.findUnique({
    where: { id: params.id },
  });
  if (!newsletter || newsletter.userId !== userId) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  // A send (cron or "Send now") has claimed this row and is emailing it. Any
  // write now would bump updatedAt and re-arm its lock, or put it back in the
  // queue mid-send; refuse, same as the send route does.
  if (isSendInFlight(newsletter)) {
    return NextResponse.json(
      { error: "This newsletter is being sent right now" },
      { status: 409 },
    );
  }

  const body = await req.json();
  const updateData: Record<string, unknown> = {};

  if ("status" in body && !isClientSettableStatus(body.status, newsletter.status)) {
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

  // Compare-and-set against the row read above, so a send that finished in
  // between is not undone (see applyNewsletterPatch).
  const result = await applyNewsletterPatch(newsletter, updateData);
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error, conflict: true },
      { status: result.status },
    );
  }

  return NextResponse.json({ success: true, newsletter: result.newsletter });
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