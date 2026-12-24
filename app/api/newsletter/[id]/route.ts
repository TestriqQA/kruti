import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  checkActiveSubscription,
  checkProAccess,
  proFeatureMessage,
  proRequiredBody,
} from "@/lib/subscription-check";
import { checkProfileReady } from "@/lib/profile-guard";
import {
  applyNewsletterPatch,
  isClientSettableStatus,
  isSendInFlight,
  newsletterScheduleTime,
} from "@/lib/newsletter-send";

// PATCH /api/newsletter/:id - schedule or update status
export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  // Content Pro feature: the Free plan cannot edit or schedule a newsletter.
  // Deleting one (below) stays open to every plan.
  const sub = await checkProAccess(session.user.id, "Newsletters");
  if (!sub.allowed) {
    return NextResponse.json(
      proRequiredBody(sub.reason ?? proFeatureMessage("Newsletters")),
      { status: 403 }
    );
  }

  const newsletter = await prisma.newsletter.findUnique({
    where: { id: params.id },
  });

  if (!newsletter || newsletter.userId !== session.user.id) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  // A send (cron or "Send now") has claimed this row and is emailing it. Any
  // write now would bump updatedAt and re-arm its lock, or put it back in the
  // queue mid-send; refuse, same as the send route does.
  if (isSendInFlight(newsletter)) {
    return NextResponse.json({ error: "This newsletter is being sent right now" }, { status: 409 });
  }

  const body = await req.json();
  const updateData: Record<string, unknown> = {};

  // Same whitelist as the mobile route: a client may only move a newsletter
  // between draft and scheduled. Writing "sent" faked a delivery, and
  // "sending" wedged the row behind sendNewsletterNow's claim.
  if ("status" in body && !isClientSettableStatus(body.status, newsletter.status)) {
    return NextResponse.json(
      { error: "status must be draft or scheduled" },
      { status: 400 }
    );
  }

  // Scheduling gate, same rule as posts: a newsletter can still be edited and
  // saved, but not handed to the send cron while the profile is incomplete.
  if (body.scheduledAt || body.status === "scheduled") {
    const profile = await checkProfileReady(session.user.id);
    if (!profile.ready) {
      return NextResponse.json(
        { error: profile.message, profileIncomplete: true, gaps: profile.gaps },
        { status: 403 }
      );
    }
  }

  if ("scheduledAt" in body) {
    updateData.scheduledAt = newsletterScheduleTime(body.scheduledAt);
    // Update status based on whether we're scheduling or unscheduling
    if (body.scheduledAt) {
      updateData.status = "scheduled";
    } else if (newsletter.status === "scheduled") {
      updateData.status = "draft";
    }
  }

  if ("status" in body) {
    updateData.status = body.status;
  }

  // Allow updating title and body (newsletter content JSON)
  if ("title" in body && typeof body.title === "string") {
    updateData.title = body.title;
  }

  if ("body" in body && typeof body.body === "string") {
    // Validate it's valid JSON
    try {
      JSON.parse(body.body);
      updateData.body = body.body;
    } catch {
      return NextResponse.json({ error: "body must be valid JSON" }, { status: 400 });
    }
  }

  // Compare-and-set against the row read above, so a send that finished in
  // between is not undone (see applyNewsletterPatch).
  const result = await applyNewsletterPatch(newsletter, updateData);
  if (!result.ok) {
    return NextResponse.json({ error: result.error, conflict: true }, { status: result.status });
  }

  return NextResponse.json(result.newsletter);
}

// DELETE /api/newsletter/:id
export async function DELETE(
  _req: NextRequest,
  { params }: { params: { id: string } }
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const sub = await checkActiveSubscription(session.user.id);
  if (!sub.allowed) {
    return NextResponse.json(
      { error: sub.reason, subscriptionRequired: true },
      { status: 403 }
    );
  }

  const newsletter = await prisma.newsletter.findUnique({
    where: { id: params.id },
  });

  if (!newsletter || newsletter.userId !== session.user.id) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  await prisma.newsletter.delete({ where: { id: params.id } });
  return NextResponse.json({ success: true });
}
