import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { notFound } from "next/navigation";
import PostEditorClient from "@/components/PostEditorClient";
import { shouldShowWatermark, isEntitled } from "@/lib/subscription-check";
import { checkProfileReady } from "@/lib/profile-guard";

export default async function PostEditorPage({ params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return null;

  const [post, user, siblings] = await Promise.all([
    prisma.post.findFirst({
      where: { id: params.id, plan: { userId: session.user.id } },
      include: { plan: { select: { strategy: true, weekStart: true } } },
    }),
    prisma.user.findUnique({
      where: { id: session.user.id },
      select: {
        postSignature: true, name: true, image: true, headline: true, timezone: true,
        email: true, role: true,
        // trialEnd + currentPeriodEnd so isEntitled agrees with the cron about
        // an expired trial or paid period, not just the status.
        subscription: { select: { status: true, trialEnd: true, currentPeriodEnd: true } },
      },
    }),
    // Ordered list of the user's posts so the editor can offer prev/next navigation.
    prisma.post.findMany({
      where: { plan: { userId: session.user.id } },
      orderBy: [{ scheduledAt: "asc" }, { createdAt: "asc" }],
      select: { id: true },
    }),
  ]);

  if (!post) notFound();

  // The two conditions the editor cannot work out for itself. Both decide
  // whether auto-publish will ever touch this post, and until now neither was
  // visible anywhere - a post with an inactive subscription simply sat in
  // "Scheduled" and no screen explained it.
  const profile = await checkProfileReady(session.user.id);
  const entitled = isEntitled({
    role: user?.role,
    subscription: user?.subscription,
  });

  const idx = siblings.findIndex((p) => p.id === post.id);
  const prevPostId = idx > 0 ? siblings[idx - 1].id : null;
  const nextPostId = idx >= 0 && idx < siblings.length - 1 ? siblings[idx + 1].id : null;

  const showWatermark = shouldShowWatermark({
    subscriptionStatus: user?.subscription?.status,
    email: user?.email,
    role: user?.role,
  });

  return (
    <PostEditorClient
      post={post}
      postSignature={user?.postSignature ?? null}
      userProfile={{
        name: user?.name ?? null,
        image: user?.image ?? null,
        headline: user?.headline ?? null,
      }}
      userTimezone={user?.timezone ?? "Asia/Kolkata"}
      showWatermark={showWatermark}
      prevPostId={prevPostId}
      nextPostId={nextPostId}
      postIndex={idx >= 0 ? idx + 1 : null}
      postTotal={siblings.length}
      profileComplete={profile.ready}
      entitled={entitled}
      isAdmin={user?.role === "admin"}
    />
  );
}

