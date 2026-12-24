/**
 * POST /api/mobile/posts/[id]/publish
 *
 * Publishes a post to LinkedIn right away (the "Publish to LinkedIn" button in
 * the mobile editor). Supports single image, multi-image carousels (via the
 * versioned Posts API) and PDF document posts — same as the auto-post cron.
 *
 * Returns the REAL LinkedIn error on failure so the app can show it.
 *
 * Place at: app/api/mobile/posts/[id]/publish/route.ts
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getMobileUserId } from "@/lib/mobileAuth";
import { postToLinkedIn } from "@/lib/linkedin-post";
import { notPublishingNow } from "@/lib/publish-lock";
import { checkPublishGate, refundPublishAttempt } from "@/lib/publish-gate";

export const maxDuration = 60;

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } },
) {
  const userId = await getMobileUserId(req);
  if (!userId)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  // Same gate as the website's publish route, in the same order
  // (lib/publish-gate.ts - publishing is open to the Free plan too), and the
  // "linkedin-post" budget is shared across web + app so neither surface
  // doubles it.
  const gate = await checkPublishGate(userId, "mobile");
  if (!gate.ok) {
    return NextResponse.json(gate.body, { status: gate.status, headers: gate.headers });
  }

  const post = await prisma.post.findFirst({
    where: { id: params.id, plan: { userId } },
  });
  if (!post) {
    refundPublishAttempt(userId);
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (post.postedToLinkedIn) {
    refundPublishAttempt(userId);
    return NextResponse.json(
      { error: "This post is already published to LinkedIn." },
      { status: 400 },
    );
  }

  // Atomic claim so the cron and a manual tap can't double-post.
  const claim = await prisma.post.updateMany({
    // notPublishingNow: a lock left by a killed run expires (lib/publish-lock.ts)
    where: { id: post.id, postedToLinkedIn: false, ...notPublishingNow() },
    data: { status: "publishing" },
  });
  if (claim.count === 0) {
    refundPublishAttempt(userId);
    return NextResponse.json(
      { error: "This post is already being published.", success: false },
      { status: 409 },
    );
  }

  // Parse the carousel images (JSON string) so multi-image posts publish all
  // slides, not just the cover.
  let images: string[] | null = null;
  if (post.carouselImages) {
    try {
      const parsed = JSON.parse(post.carouselImages);
      if (Array.isArray(parsed)) {
        images = parsed.filter(
          (u): u is string => typeof u === "string" && !!u,
        );
      }
    } catch {
      /* not valid JSON — ignore */
    }
  }

  let result;
  try {
    result = await postToLinkedIn(userId, {
    title: post.title,
    body: post.body,
    hashtags: post.hashtags,
    imageUrl: post.imageUrl,
    // 2+ images are published as a swipeable PDF carousel document, not a
    // multi-image grid — that is the only way LinkedIn renders a real carousel.
    carouselImages: images,
      documentUrl: post.documentUrl,
      documentName: post.documentName,
      customSignature: post.customSignature,
    });
  } catch (err) {
    // The atomic claim above set status to "publishing". Without this the post
    // stays there for good: every retry hits the claim and 409s, and the cron
    // only ever selects status "ready", so nothing picks it up again either.
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[publish:mobile] post ${post.id} user ${userId} threw:`, message);
    await prisma.post.update({
      where: { id: post.id },
      data: { status: "ready", postError: message.slice(0, 500) },
    });
    return NextResponse.json(
      { success: false, error: `Publishing failed before it reached LinkedIn: ${message.slice(0, 200)}` },
      { status: 500 },
    );
  }

  // Same reconciliation as the website route: a duplicate refusal names the
  // share LinkedIn already has, so the post is live and only our record was
  // stale.
  if (result.notSent) refundPublishAttempt(userId);
  const live = result.success || !!result.duplicateOf;
  const linkedinPostId = result.linkedinPostId ?? result.duplicateOf;
  if (result.duplicateOf) {
    console.warn(
      `[publish:mobile] post ${post.id} was already on LinkedIn as ${result.duplicateOf} - reconciling`
    );
  }

  await prisma.post.update({
    where: { id: post.id },
    data: {
      postedToLinkedIn: live,
      linkedinPostId: linkedinPostId ?? undefined,
      status: live ? "published" : "ready",
      postError: live ? null : result.error ?? null,
    },
  });

  if (!live) {
    // Logged with the post id so a failure reported from a device can actually
    // be found in the server logs afterwards.
    console.error(
      `[publish:mobile] post ${post.id} user ${userId} failed:`,
      result.linkedinStatus ?? "-",
      result.error,
    );
    return NextResponse.json(
      {
        success: false,
        error: result.error || "Failed to publish to LinkedIn.",
        linkedinStatus: result.linkedinStatus,
        requiresReauth: result.requiresReauth ?? false,
        ...(result.linkedinStatus !== undefined && { linkedinStatus: result.linkedinStatus }),
        ...(result.linkedinMessage !== undefined && { linkedinMessage: result.linkedinMessage }),
      },
      { status: 502 },
    );
  }

  return NextResponse.json({
    success: true,
    linkedinPostId: result.linkedinPostId,
  });
}
