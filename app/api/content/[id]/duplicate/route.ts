import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { checkProAccess, proFeatureMessage, proRequiredBody } from "@/lib/subscription-check";
import { claimPostAllowance } from "@/lib/post-allowance";

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  // Content Pro feature: the Free plan is refused here.
  const sub = await checkProAccess(session.user.id, "Duplicating posts");
  if (!sub.allowed) {
    return NextResponse.json(
      proRequiredBody(sub.reason ?? proFeatureMessage("Duplicating posts")),
      { status: 403 }
    );
  }

  const original = await prisma.post.findFirst({
    where: { id: params.id, plan: { userId: session.user.id } },
  });

  if (!original) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  // A copy is a new post, so it uses one from the allowance like any other
  // (lib/post-allowance.ts). Free copies let a capped account keep making posts.
  const claim = await claimPostAllowance(session.user.id);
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
        imageStyle: original.imageStyle,
        hashtags: original.hashtags,
        status: "draft",
        weekNumber: original.weekNumber,
        imagePrompt: original.imagePrompt,
        humanModeOverride: original.humanModeOverride,
        // Don't copy: scheduledAt, imageUrl, imageGenCount, postedToLinkedIn, linkedinPostId, postError
      },
    })
    .catch(async (err) => {
      await claim.refund();
      throw err;
    });

  return NextResponse.json(duplicate);
}
