/**
 * POST /api/mobile/posts/[id]/duplicate
 *
 * Creates a draft copy of a post, mirroring the website's
 * /api/content/[id]/duplicate. Useful for reworking a post that performed
 * well without losing the original.
 *
 * Place at: app/api/mobile/posts/[id]/duplicate/route.ts
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getMobileUserId } from "@/lib/mobileAuth";
import { checkActiveSubscription } from "@/lib/subscription-check";
import { claimPostAllowance } from "@/lib/post-allowance";

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } },
) {
  const userId = await getMobileUserId(req);
  if (!userId)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  // Same entitlement gate as the website's duplicate route: a copy is new
  // content, so a lapsed account should not be able to create it from the app.
  const sub = await checkActiveSubscription(userId);
  if (!sub.allowed) {
    return NextResponse.json(
      { error: sub.reason, subscriptionRequired: true },
      { status: 403 },
    );
  }

  const original = await prisma.post.findFirst({
    where: { id: params.id, plan: { userId } },
  });
  if (!original)
    return NextResponse.json({ error: "Post not found" }, { status: 404 });

  // A copy is a new post, so it uses one from the allowance like any other
  // (lib/post-allowance.ts). Free copies let a capped account keep making posts.
  const claim = await claimPostAllowance(userId);
  if (!claim.ok) {
    return NextResponse.json({ error: claim.message, postLimitReached: claim.status === 429 }, { status: claim.status });
  }

  const duplicate = await prisma.post
    .create({
      data: {
        planId: original.planId,
        // Same title: it is the hook published at the top of the LinkedIn post,
        // and " (copy)" went out with it.
        title: original.title,
        body: original.body,
        postType: original.postType,
        style: original.style,
        // Copied like the web route, so the copy keeps the image category the
        // posts model chose instead of falling back to a default.
        imageStyle: original.imageStyle,
        hashtags: original.hashtags,
        status: "draft",
        weekNumber: original.weekNumber,
        imagePrompt: original.imagePrompt,
        humanModeOverride: original.humanModeOverride,
        // Deliberately NOT copied — a copy starts unscheduled and unpublished:
        // scheduledAt, imageUrl, images, imageGenCount, imageHistory,
        // postedToLinkedIn, linkedinPostId, postError.
      },
    })
    .catch(async (err) => {
      await claim.refund();
      throw err;
    });

  return NextResponse.json({ post: duplicate });
}
