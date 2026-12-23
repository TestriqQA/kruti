import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { checkActiveSubscription } from "@/lib/subscription-check";
import { checkProfileReady } from "@/lib/profile-guard";
import { isStorableImageStyle } from "@/lib/image-categories";
import { notPublishingNow, PUBLISH_IN_FLIGHT_MESSAGE } from "@/lib/publish-lock";
import { armsInPast, PAST_TIME_MESSAGE, PUBLISHED_BY_HAND_MESSAGE } from "@/lib/post-schedule";
import { isOurFile, storageKey } from "@/lib/storage";
import { parseCarouselImages, parseImageHistory } from "@/lib/image-history";

/** A carousel is at most 8 slides; anything longer is not one the app made. */
const MAX_CAROUSEL_LINKS = 12;

/**
 * Whether every media link in the body is one this post may point at: null,
 * or a file in our storage that belongs to this post. "Belongs" is its key
 * naming the post (every file the app stores for a post does) or the link
 * already being on the post - its image, carousel, PDF or image history -
 * which covers restoring files from before that naming.
 *
 * These fields are read back by crop and publish. Unchecked, a user could
 * point them at an internal address and have the server fetch it, or at
 * another user's file, which their own account deletion would then erase.
 */
function mediaLinksAllowed(
  body: Record<string, unknown>,
  post: { id: string; imageUrl: string | null; carouselImages: string | null; documentUrl: string | null; imageHistory: string | null }
): boolean {
  const known = new Set<string>([
    ...(post.imageUrl ? [post.imageUrl] : []),
    ...(post.documentUrl ? [post.documentUrl] : []),
    ...parseCarouselImages(post.carouselImages),
    ...parseImageHistory(post.imageHistory).flat(),
  ]);
  const ok = (v: unknown) =>
    v === null ||
    (typeof v === "string" && v.length <= 2048 && isOurFile(v) && (known.has(v) || storageKey(v).includes(post.id)));
  if ("imageUrl" in body && !ok(body.imageUrl)) return false;
  if ("documentUrl" in body && !ok(body.documentUrl)) return false;
  if ("carouselImages" in body && body.carouselImages !== null) {
    if (!Array.isArray(body.carouselImages) || body.carouselImages.length > MAX_CAROUSEL_LINKS) return false;
    if (!body.carouselImages.every((v) => typeof v === "string" && ok(v))) return false;
  }
  return true;
}

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const post = await prisma.post.findFirst({
    where: { id: params.id, plan: { userId: session.user.id } },
    include: { plan: true },
  });

  if (!post) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(post);
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const sub = await checkActiveSubscription(session.user.id);
  if (!sub.allowed) {
    return NextResponse.json(
      { error: sub.reason, subscriptionRequired: true },
      { status: 403 }
    );
  }

  const body = await req.json();

  // Validate status if provided
  const VALID_STATUSES = ["draft", "ready", "published"];
  if ("status" in body && !VALID_STATUSES.includes(body.status)) {
    return NextResponse.json({ error: "Invalid status value" }, { status: 400 });
  }

  // Scheduling gate, applied per-intent rather than to the whole route.
  //
  // Plain edits stay open on purpose: the editor autosaves through this handler,
  // and someone fixing their profile should still be able to tidy the drafts
  // they already have. What is blocked is ARMING a post - moving it to "ready"
  // or giving it a scheduledAt is what hands it to the auto-post cron, and a
  // post written before a new onboarding input existed must not publish itself.
  const armsSchedule =
    body.status === "ready" || ("scheduledAt" in body && !!body.scheduledAt);
  if (armsSchedule) {
    const profile = await checkProfileReady(session.user.id);
    if (!profile.ready) {
      return NextResponse.json(
        { error: profile.message, profileIncomplete: true, gaps: profile.gaps },
        { status: 403 }
      );
    }
  }

  // Validate hashtags if provided
  if ("hashtags" in body && body.hashtags !== null) {
    if (!Array.isArray(body.hashtags) || !body.hashtags.every((h: unknown) => typeof h === "string")) {
      return NextResponse.json({ error: "Hashtags must be an array of strings" }, { status: 400 });
    }
  }

  // Validate imageStyle (image category id) if provided
  if ("imageStyle" in body && body.imageStyle !== null && !isStorableImageStyle(body.imageStyle)) {
    return NextResponse.json({ error: "Invalid image style" }, { status: 400 });
  }

  const existing = await prisma.post.findFirst({
    where: { id: params.id, plan: { userId: session.user.id } },
  });
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });

  if (!mediaLinksAllowed(body, existing)) {
    return NextResponse.json({ error: "That image or file link is not one of this post's files." }, { status: 400 });
  }

  // "published" is a fact about LinkedIn, set by a publish. Chosen by hand it
  // showed a post as Published that had never been sent. A post that already
  // is published may send the value back unchanged.
  if (body.status === "published" && existing.status !== "published" && !existing.postedToLinkedIn) {
    return NextResponse.json({ error: PUBLISHED_BY_HAND_MESSAGE }, { status: 400 });
  }
  if ("scheduledAt" in body && body.scheduledAt && Number.isNaN(new Date(body.scheduledAt).getTime())) {
    return NextResponse.json({ error: "That date and time could not be read." }, { status: 400 });
  }
  // Never arm a post at a time that has already passed (see armsInPast).
  if (
    !existing.postedToLinkedIn &&
    armsInPast(existing, {
      status: "status" in body ? body.status : existing.status,
      scheduledAt: "scheduledAt" in body ? body.scheduledAt : existing.scheduledAt,
    })
  ) {
    return NextResponse.json({ error: PAST_TIME_MESSAGE, pastTime: true }, { status: 400 });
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
      ...(freeze ? { status: "publishing", updatedAt: existing.updatedAt } : {}),
    },
    data: {
      ...(freeze && { updatedAt: existing.updatedAt }),
      ...("title" in body && { title: body.title }),
      ...("body" in body && { body: body.body }),
      ...("hashtags" in body && {
        hashtags: body.hashtags ? JSON.stringify(body.hashtags) : null,
      }),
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
      ...("carouselImages" in body && {
        carouselImages: Array.isArray(body.carouselImages)
          ? JSON.stringify(body.carouselImages)
          : null,
      }),
      ...("documentUrl" in body && { documentUrl: body.documentUrl ?? null }),
      ...("documentName" in body && { documentName: body.documentName ?? null }),
      ...("humanModeOverride" in body && { humanModeOverride: body.humanModeOverride }),
      ...("customSignature" in body && { customSignature: body.customSignature }),
      ...("imagePrompt" in body && { imagePrompt: body.imagePrompt }),
      ...("imageStyle" in body && { imageStyle: body.imageStyle ?? null }),
    },
  });
  const heldByPublish = (err: { code?: string }) => {
    if (rearms && err?.code === "P2025") return null; // held by a live publish
    throw err;
  };
  const freeze = existing.status === "publishing";
  const updated = await write(freeze).catch((err: { code?: string }) =>
    freeze && err?.code === "P2025" ? write(false).catch(heldByPublish) : heldByPublish(err)
  );
  if (!updated) {
    return NextResponse.json({ error: PUBLISH_IN_FLIGHT_MESSAGE, inFlight: true }, { status: 409 });
  }

  return NextResponse.json(updated);
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  // Deliberately NOT subscription-gated.
  //
  // This used to call checkActiveSubscription and 403 before deleting, which
  // meant a user whose trial had lapsed could not delete their own posts. That
  // is a direct defect under DPDP s.12(3) (right to erasure) - a lapsed
  // subscription cannot be a reason to hold someone's data hostage - and it is
  // user-hostile regardless of the law. The paywall belongs on CREATING
  // content, not on removing it. Ownership is still enforced below.

  const existing = await prisma.post.findFirst({
    where: { id: params.id, plan: { userId: session.user.id } },
  });
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });

  await prisma.post.delete({ where: { id: params.id } });
  return NextResponse.json({ success: true });
}
