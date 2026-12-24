import { parseStoredHashtags } from "@/lib/post-text";

/**
 * The "publishing" status is a lock: the auto-post cron and both publish
 * routes claim a post by moving it to "publishing" before they call LinkedIn,
 * and release it to "published" or back when they are done.
 *
 * Nothing else respected that lock. An editor Save sends status + scheduledAt,
 * so a Save that landed while the cron was mid-publish flipped the row back to
 * "ready" - and the next cron run claimed it again and posted it a second time.
 * Every write that can re-arm a post (status or scheduledAt) now carries
 * notPublishingNow() in its WHERE, so it matches nothing while a publish is in
 * flight.
 *
 * A lock older than PUBLISH_LOCK_MS is treated as abandoned: the run that took
 * it was killed (route timeout, deploy) before it could release it, and
 * without this the post would stay "publishing" - un-editable and never
 * retried - for good. A publish takes seconds and its route is capped at 60s,
 * so ten minutes is far past any live one. If the killed run had already got
 * the post onto LinkedIn, the next attempt gets LinkedIn's duplicate refusal,
 * which the publish paths reconcile instead of posting twice.
 */
export const PUBLISH_LOCK_MS = 10 * 60 * 1000;

/** True while a publish genuinely holds the post. */
export function isPublishInFlight(
  post: { status: string; updatedAt: Date },
  now: Date = new Date()
): boolean {
  return post.status === "publishing" && now.getTime() - post.updatedAt.getTime() < PUBLISH_LOCK_MS;
}

/** Prisma WHERE fragment: the post is not held by a live publish. */
export function notPublishingNow(now: Date = new Date()) {
  return {
    OR: [
      { status: { not: "publishing" } },
      { updatedAt: { lt: new Date(now.getTime() - PUBLISH_LOCK_MS) } },
    ],
  };
}

export const PUBLISH_IN_FLIGHT_MESSAGE =
  "This post is being published to LinkedIn right now. Wait a moment, then refresh to see the result.";

export const REWRITE_LIVE_MESSAGE = "This post is already on LinkedIn, so its text was not changed.";

/**
 * The 409 body when an AI rewrite may not replace this post's text, or null when
 * it may. The flags are the ones the publish and edit routes already send.
 *
 * A rewrite of a post that is live, or on its way out, leaves Kruti showing
 * text LinkedIn does not have. A rewrite takes many seconds, so this check alone
 * is not enough: the write itself also carries rewritableNow() in its WHERE.
 */
export function rewriteRefusal(post: {
  status: string;
  updatedAt: Date;
  postedToLinkedIn: boolean;
}): { error: string; inFlight?: true; alreadyPublished?: true } | null {
  if (post.postedToLinkedIn) return { error: REWRITE_LIVE_MESSAGE, alreadyPublished: true };
  return isPublishInFlight(post) ? { error: PUBLISH_IN_FLIGHT_MESSAGE, inFlight: true } : null;
}

type PublishedText = {
  title: string;
  body: string;
  /** As stored: a JSON list in a text column. */
  hashtags: string | null;
  customSignature: string | null;
};

/**
 * Whether an edit would change text that went to LinkedIn. Used to refuse it
 * once the post is live: an editor left open in another tab does not know the
 * post was published, and its save made Kruti show text LinkedIn does not have.
 *
 * Only a real change counts, so a client that sends the whole post back with
 * the text untouched still gets through. Fields that are absent are ignored.
 */
export function changesPublishedText(before: PublishedText, edit: Partial<PublishedText>): boolean {
  const tags = (raw: string | null | undefined) =>
    JSON.stringify(parseStoredHashtags(raw).map((h) => h.replace(/^#/, "")));
  return (
    (edit.title !== undefined && edit.title !== before.title) ||
    (edit.body !== undefined && edit.body !== before.body) ||
    (edit.hashtags !== undefined && tags(edit.hashtags) !== tags(before.hashtags)) ||
    (edit.customSignature !== undefined && (edit.customSignature ?? null) !== (before.customSignature ?? null))
  );
}

/** Prisma WHERE fragment for saving a rewrite: not live, and not being published. */
export function rewritableNow() {
  return { postedToLinkedIn: false, ...notPublishingNow() };
}
