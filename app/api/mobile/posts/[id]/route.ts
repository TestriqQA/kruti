/**
 * GET    /api/mobile/posts/[id]  — single post
 * PATCH  /api/mobile/posts/[id]  — update a post (title/body/status/humanMode/...)
 * DELETE /api/mobile/posts/[id]  — delete a post
 *
 * Place at: app/api/mobile/posts/[id]/route.ts
 * (Delete the stray app/api/mobile/posts/[id]/route.ts.ts — it's a duplicate.)
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getMobileUserId } from "@/lib/mobileAuth";
import { checkActiveSubscription, proFeatureMessage, proRequiredBody } from "@/lib/subscription-check";
import { checkProfileReady } from "@/lib/profile-guard";
import { changesPublishedText, notPublishingNow, PUBLISH_IN_FLIGHT_MESSAGE, rewriteRefusal } from "@/lib/publish-lock";
import { mediaLinksAllowed } from "@/lib/post-media";

export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } },
) {
  const userId = await getMobileUserId(req);
  if (!userId)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const post = await prisma.post.findFirst({
    where: { id: params.id, plan: { userId } },
    include: { plan: true },
  });
  if (!post) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(post);
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } },
) {
  const userId = await getMobileUserId(req);
  if (!userId)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  // Same gate as the website's PATCH /api/content/[id]. It lets the Free plan
  // through (saving text, status and schedule is free) and returns the plan,
  // which the media check further down reads. DELETE below stays ungated on
  // purpose, like the web route (right to erasure).
  const sub = await checkActiveSubscription(userId);
  if (!sub.allowed) {
    return NextResponse.json(
      { error: sub.reason, subscriptionRequired: true },
      { status: 403 },
    );
  }

  const body = await req.json();

  const VALID_STATUSES = ["draft", "ready", "published"];
  if ("status" in body && !VALID_STATUSES.includes(body.status)) {
    return NextResponse.json({ error: "Invalid status value" }, { status: 400 });
  }

  // Scheduling gate, same per-intent rule as the website. Plain edits stay open
  // (autosave, tidying drafts while fixing the profile); what is blocked is
  // ARMING a post - "ready" or a scheduledAt hands it to the auto-post cron, and
  // a post written from a thin profile must not publish itself.
  const armsSchedule =
    body.status === "ready" || ("scheduledAt" in body && !!body.scheduledAt);
  if (armsSchedule) {
    const profile = await checkProfileReady(userId);
    if (!profile.ready) {
      return NextResponse.json(
        { error: profile.message, profileIncomplete: true, gaps: profile.gaps },
        { status: 403 },
      );
    }
  }

  const existing = await prisma.post.findFirst({
    where: { id: params.id, plan: { userId } },
  });
  if (!existing)
    return NextResponse.json({ error: "Not found" }, { status: 404 });

  // Images are a Content Pro feature. On the Free plan this save may not ADD
  // or CHANGE the post's media: a new imageUrl (which is how an old image is
  // restored from history) or a new imagePrompt. Removing media (null or
  // empty) and sending the stored value back unchanged are both fine, so a
  // Free account can still clear a legacy image and autosave is not refused.
  // humanModeOverride is only a stored preference and stays accepted.
  if (sub.plan === "free") {
    const changesImage =
      "imageUrl" in body && !!body.imageUrl && body.imageUrl !== existing.imageUrl;
    const changesPrompt =
      "imagePrompt" in body && !!body.imagePrompt && body.imagePrompt !== existing.imagePrompt;
    if (changesImage || changesPrompt) {
      return NextResponse.json(
        proRequiredBody(proFeatureMessage("Adding or changing a post image")),
        { status: 403 },
      );
    }
  }

  // Same rule as the web route (lib/post-media.ts): a media link must be one of
  // this post's own stored files, or the server could be made to fetch any address.
  if (!mediaLinksAllowed(body, existing)) {
    return NextResponse.json({ error: "That image link is not one of this post's files." }, { status: 400 });
  }

  // hashtags may arrive as array or space-joined string → store JSON array string.
  let hashtagsValue: string | null | undefined = undefined;
  if ("hashtags" in body) {
    if (body.hashtags == null) {
      hashtagsValue = null;
    } else if (Array.isArray(body.hashtags)) {
      hashtagsValue = JSON.stringify(
        body.hashtags.map((h: string) => h.replace(/^#/, "")),
      );
    } else if (typeof body.hashtags === "string") {
      const arr = body.hashtags
        .split(/[\s,]+/)
        .map((h: string) => h.replace(/^#/, "").trim())
        .filter(Boolean);
      hashtagsValue = JSON.stringify(arr);
    }
  }

  // Text that is already on LinkedIn cannot be changed here: Kruti would show
  // something else than LinkedIn. Sending the same text back is fine.
  const textChanged = changesPublishedText(existing, {
    ...("title" in body && { title: body.title }),
    ...("body" in body && { body: body.body }),
    ...(hashtagsValue !== undefined && { hashtags: hashtagsValue }),
    ...("customSignature" in body && { customSignature: body.customSignature ?? null }),
  });
  if (textChanged && existing.postedToLinkedIn) {
    return NextResponse.json(rewriteRefusal(existing), { status: 409 });
  }

  // Per-post Human Mode override: true | false | null (null = inherit user default).
  let humanOverride: boolean | null | undefined = undefined;
  if ("humanModeOverride" in body) {
    humanOverride =
      body.humanModeOverride === null ? null : !!body.humanModeOverride;
  }

  // A write that re-arms the post (status or time) must not land while a
  // publish holds it - see lib/publish-lock.ts. Autosave (title/body/signature)
  // and media edits are not re-arming and stay open.
  const rearms = "status" in body || "scheduledAt" in body;
  //
  // The publish lock's age is read from updatedAt. An edit to a post that is
  // "publishing" keeps the old value (freeze), so autosave cannot keep a lock
  // that a killed run abandoned alive indefinitely. The freeze only applies if
  // the row is still exactly what was read: if a publish took the lock (or
  // released it) in between, the write fails and is made again as a normal
  // write, so a LIVE lock's fresh updatedAt is never turned back.
  const write = (freeze: boolean) => prisma.post.update({
    where: {
      id: params.id,
      ...(rearms ? notPublishingNow() : {}),
      ...(textChanged ? { postedToLinkedIn: false } : {}),
      ...(freeze ? { status: "publishing", updatedAt: existing.updatedAt } : {}),
    },
    data: {
      ...(freeze && { updatedAt: existing.updatedAt }),
      ...("title" in body && { title: body.title }),
      ...("body" in body && { body: body.body }),
      ...(hashtagsValue !== undefined && { hashtags: hashtagsValue }),
      ...("status" in body && { status: body.status }),
      ...("scheduledAt" in body && {
        scheduledAt: body.scheduledAt ? new Date(body.scheduledAt) : null,
      }),
      // Re-arming a post (status or time set by the user) starts it fresh:
      // the old publish error goes, and with it the cron's retry backoff -
      // otherwise a post the user just fixed and rescheduled would wait out
      // the backoff of a failure that no longer applies. Autosave sends only
      // title/body/signature, so it never clears this.
      ...(("status" in body || "scheduledAt" in body) && { postError: null }),
      ...("imageUrl" in body && { imageUrl: body.imageUrl }),
      ...("customSignature" in body && {
        customSignature: body.customSignature,
      }),
      ...("imagePrompt" in body && { imagePrompt: body.imagePrompt }),
      ...(humanOverride !== undefined && { humanModeOverride: humanOverride }),
    },
  });
  const heldByPublish = (err: { code?: string }) => {
    // Held by a live publish, or published since it was read above.
    if ((rearms || textChanged) && err?.code === "P2025") return null;
    throw err;
  };
  const freeze = existing.status === "publishing";
  const updated = await write(freeze).catch((err: { code?: string }) =>
    freeze && err?.code === "P2025" ? write(false).catch(heldByPublish) : heldByPublish(err)
  );
  if (!updated) {
    const now = await prisma.post.findUnique({
      where: { id: params.id },
      select: { status: true, updatedAt: true, postedToLinkedIn: true },
    });
    if (!now) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json(
      (textChanged && rewriteRefusal(now)) || { error: PUBLISH_IN_FLIGHT_MESSAGE, inFlight: true },
      { status: 409 },
    );
  }

  return NextResponse.json(updated);
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: { id: string } },
) {
  const userId = await getMobileUserId(req);
  if (!userId)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const existing = await prisma.post.findFirst({
    where: { id: params.id, plan: { userId } },
  });
  if (!existing)
    return NextResponse.json({ error: "Not found" }, { status: 404 });

  await prisma.post.delete({ where: { id: params.id } });
  return NextResponse.json({ success: true });
}