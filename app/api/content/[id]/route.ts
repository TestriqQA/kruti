import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { checkActiveSubscription } from "@/lib/subscription-check";
import { checkProfileReady } from "@/lib/profile-guard";
import { isStorableImageStyle } from "@/lib/image-categories";
import { changesPublishedText, notPublishingNow, PUBLISH_IN_FLIGHT_MESSAGE, rewritableNow, rewriteRefusal } from "@/lib/publish-lock";
import { armsInPast, PAST_TIME_MESSAGE, PUBLISHED_BY_HAND_MESSAGE } from "@/lib/post-schedule";
import { mediaLinksAllowed } from "@/lib/post-media";
import { assemblePostText, LINKEDIN_TEXT_LIMIT, overLimitMessage, parseStoredHashtags } from "@/lib/post-text";
import { proFeatureMessage, proRequiredBody, shouldShowWatermark } from "@/lib/subscription-check";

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

  // The Free plan saves text, status and schedule through this handler, but it
  // may not ADD or CHANGE media, or save an AI rewrite - those are Content Pro
  // features, and each has its own gated route (generate, upload, crop) that
  // this write would otherwise get around: restoring an old image from
  // history, for one, is nothing but a PATCH of imageUrl.
  //
  // Removing is always allowed (null / empty), so legacy media can be taken
  // off a post. A value equal to what is stored is not a change: the editor
  // sends fields it did not touch. humanModeOverride is only a flag and stays
  // open. Asked after the ownership check, so the answer says nothing about a
  // post that belongs to somebody else.
  if (sub.plan === "free") {
    const storedCarousel = (() => {
      try {
        const parsed = existing.carouselImages ? JSON.parse(existing.carouselImages) : [];
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    })();
    const addsValue = (key: string, stored: string | null) =>
      key in body && body[key] !== null && body[key] !== undefined && body[key] !== "" && body[key] !== stored;
    const changesCarousel =
      "carouselImages" in body &&
      Array.isArray(body.carouselImages) &&
      body.carouselImages.length > 0 &&
      JSON.stringify(body.carouselImages) !== JSON.stringify(storedCarousel);
    const proFeature =
      body.rewrite === true
        ? "AI rewrite"
        : addsValue("imageUrl", existing.imageUrl) || changesCarousel
          ? "Adding or changing images"
          : addsValue("documentUrl", existing.documentUrl) || addsValue("documentName", existing.documentName)
            ? "PDF upload"
            : addsValue("imagePrompt", existing.imagePrompt) || addsValue("imageStyle", existing.imageStyle)
              ? "Image generation"
              : null;
    if (proFeature) {
      return NextResponse.json(proRequiredBody(proFeatureMessage(proFeature)), { status: 403 });
    }
  }

  // The editor saving an AI rewrite (see /api/generate/post). Unlike a plain
  // edit it is refused while the post is live or being published.
  const isRewrite = body.rewrite === true;
  // A plain edit is refused only when it would change text already on LinkedIn.
  const textChanged = changesPublishedText(existing, {
    ...("title" in body && { title: body.title }),
    ...("body" in body && { body: body.body }),
    ...("hashtags" in body && { hashtags: body.hashtags ? JSON.stringify(body.hashtags) : null }),
    ...("customSignature" in body && { customSignature: body.customSignature ?? null }),
  });
  const refusal = isRewrite || (textChanged && existing.postedToLinkedIn) ? rewriteRefusal(existing) : null;
  if (refusal) return NextResponse.json(refusal, { status: 409 });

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

  // Arming a post whose text is over LinkedIn's limit is refused now, not at
  // publish time: there it failed, and a scheduled one was retried for 72
  // hours and never went out. Counted on the text as it will be after this
  // write, with the signature and watermark the publish adds.
  const afterStatus = "status" in body ? body.status : existing.status;
  if (armsSchedule && afterStatus === "ready" && !existing.postedToLinkedIn) {
    const owner = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { postSignature: true, email: true, role: true, subscription: { select: { status: true, currentPeriodEnd: true } } },
    });
    const pick = <T,>(key: string, current: T): T => (key in body ? (body[key] as T) : current);
    const customSignature = pick<string | null>("customSignature", existing.customSignature);
    const hashtagsRaw = "hashtags" in body ? body.hashtags : parseStoredHashtags(existing.hashtags);
    const length = assemblePostText({
      title: pick<string | null>("title", existing.title),
      body: pick<string | null>("body", existing.body),
      hashtags: Array.isArray(hashtagsRaw) ? hashtagsRaw : [],
      signature: customSignature !== null && customSignature !== undefined ? customSignature : owner?.postSignature,
      watermark: shouldShowWatermark({
        subscriptionStatus: owner?.subscription?.status,
        currentPeriodEnd: owner?.subscription?.currentPeriodEnd,
        email: owner?.email,
        role: owner?.role,
      }),
    }).length;
    if (length > LINKEDIN_TEXT_LIMIT) {
      return NextResponse.json({ error: overLimitMessage(length), overLimit: true }, { status: 400 });
    }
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
      ...(isRewrite ? rewritableNow() : rearms ? notPublishingNow() : {}),
      ...(textChanged ? { postedToLinkedIn: false } : {}),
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
    // Held by a live publish, or published since it was read above.
    if ((rearms || isRewrite || textChanged) && err?.code === "P2025") return null;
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
      { status: 409 }
    );
  }

  return NextResponse.json(updated);
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  // Deliberately NOT subscription-gated.
  //
  // This used to call checkActiveSubscription and 403 before deleting, which
  // meant a user without a running subscription could not delete their own
  // posts. That is a direct defect under DPDP s.12(3) (right to erasure) - the
  // plan an account is on cannot be a reason to hold someone's data hostage -
  // and it is user-hostile regardless of the law. A plan gate belongs on
  // CREATING content, not on removing it. Ownership is still enforced below.

  const existing = await prisma.post.findFirst({
    where: { id: params.id, plan: { userId: session.user.id } },
  });
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });

  await prisma.post.delete({ where: { id: params.id } });
  return NextResponse.json({ success: true });
}
