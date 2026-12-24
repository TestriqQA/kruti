import { prisma } from "@/lib/prisma";
import { postToLinkedIn } from "@/lib/linkedin-post";
import { getTokenStatus, refreshAccessToken } from "@/lib/linkedin-token";
import {
  isSendableNewsletterContent,
  sendNewsletterEmail,
  sendTrialReminderEmail,
  sendProfileUpdateEmail,
} from "@/lib/email";
import { cleanupOldImages, type CleanupResult } from "@/lib/image-cleanup";
// Shared with "Send now", which may also reclaim a row a killed run left "sending".
import { NEWSLETTER_SENDING_TIMEOUT_MS } from "@/lib/newsletter-send";
import { parseCarouselImages } from "@/lib/image-history";
import { replyCutoff } from "@/lib/support";
import { assessProfile, PROFILE_REQUIREMENTS_VERSION } from "@/lib/profile-completeness";
import { PROFILE_SELECT } from "@/lib/profile-guard";
// The window below and what the UI calls "missed" have to be the same number,
// or a surface would promise a publish the cron has already given up on.
import { AUTO_POST_STALE_MS } from "@/lib/post-schedule";
import { PUBLISH_LOCK_MS } from "@/lib/publish-lock";
import { NEWSLETTER_STALE_MS } from "@/lib/newsletter-schedule";
import { toZonedDayKey, utcToLocalTime } from "@/lib/timezone";
// One rule for "may a job act for this account", shared with the request-time
// check. Spelling the status list out in each job is what hid an admin's posts.
import { entitledUserFilter } from "@/lib/subscription-check";

// ─── Auto-Post Job ──────────────────────────────────────────────────────────
// Publishes posts with status "ready" whose time has come. Run every minute by
// Vercel Cron, and it never publishes before the time the user set - together
// that keeps "Auto-Publish Date & Time" honest to about a minute.
//
// One post per run, on purpose, so two never land on a feed together; a backlog
// therefore drains at one a minute. Posts more than 72 hours past their time are
// skipped for good - see AUTO_POST_STALE_MS in lib/post-schedule.ts, which is
// also what the UI calls "Missed".
// How many due posts to consider in one run. Only ever ONE is published; the
// rest are candidates in case the first few are held back by the profile gate
// or are waiting out a retry backoff.
const AUTO_POST_CANDIDATES = 50;
/**
 * Most posts one run publishes, at most one per user. The default schedule puts
 * every user's post at 09:00 on the same days, and one post per run (per
 * minute) for the whole server queued them: the 40th user went out 40 minutes
 * late. Kept small so a run fits the 60s route limit on the Vercel rollback.
 */
const AUTO_POST_PER_RUN = 6;
/** Publishes in flight at once inside a run. */
const AUTO_POST_CONCURRENCY = 3;
/** No new publish starts after this much of a run: the route is capped at 60s. */
const AUTO_POST_START_BUDGET_MS = 35_000;

// ─── Retry backoff ──────────────────────────────────────────────────────────
// A failed publish or send goes back in the queue with its time already past,
// so without a pause it was retried on EVERY run - each minute for auto-post,
// for 72 hours: thousands of calls for a failure that is often permanent (a
// withdrawn permission, a refused document), and exactly the hammering that
// gets an account LinkedIn's 429 "UGC action was blocked". Worse, the failing
// post sat at the head of the queue and, with one post per run, held back
// every other user's post behind it.
//
// No schema change: the wait is worked out from what the row already has.
// lastAttemptAt is the row's updatedAt (every failure writes the row), and the
// wait grows with how overdue the item is - a quarter of it, between
// RETRY_MIN_WAIT_MS and RETRY_MAX_WAIT_MS. Early on that is a retry every few
// minutes (LinkedIn hiccups clear fast); a day late it is hourly, so a
// permanent failure costs ~one call an hour instead of sixty.
const RETRY_MIN_WAIT_MS = 5 * 60 * 1000;
const RETRY_MAX_WAIT_MS = 60 * 60 * 1000;

export function retryWaitMs(dueAt: Date, now: Date): number {
  const overdue = Math.max(0, now.getTime() - dueAt.getTime());
  return Math.min(RETRY_MAX_WAIT_MS, Math.max(RETRY_MIN_WAIT_MS, overdue / 4));
}

/** True when an item that already failed once has waited long enough to retry. */
export function retryIsDue(dueAt: Date, lastAttemptAt: Date, now: Date): boolean {
  return now.getTime() - lastAttemptAt.getTime() >= retryWaitMs(dueAt, now);
}

export async function runAutoPost(): Promise<{
  posted: number;
  failed: number;
  skippedStale: number;
  skippedIncompleteProfile: number;
}> {
  let posted = 0;
  let failed = 0;
  let skippedStale = 0;
  let skippedIncompleteProfile = 0;

  const now = new Date();
  // No look-ahead. It used to be now + 5 minutes, to match a cron that only ran
  // every 5 minutes - which meant a post set for 15:40 could go out at 15:35.
  // The editor calls this field "Auto-Publish Date & Time", so publishing BEFORE
  // it is worse than publishing a little after. The cron runs every minute now,
  // so "a little after" is at most about a minute.
  const staleThreshold = new Date(now.getTime() - AUTO_POST_STALE_MS);

  // Over-fetched on purpose. The profile gate below runs in JS - completeness
  // is not expressible as a Prisma filter - so fetching a single row would let
  // one user whose profile fell behind a newly added onboarding input wedge the
  // whole queue: their post would be skipped and nobody else's would go out.
  // A post left "publishing" by a run that was killed mid-publish (route
  // timeout, deploy) is due again once its lock has expired: without this it
  // stayed "publishing", never retried and never reported. If the killed run
  // had already reached LinkedIn, the retry gets the duplicate refusal, which
  // is reconciled below instead of posting twice.
  const claimable = [
    { status: "ready" },
    { status: "publishing", updatedAt: { lt: new Date(now.getTime() - PUBLISH_LOCK_MS) } },
  ];
  const dueWhere = {
    OR: claimable,
    postedToLinkedIn: false,
    scheduledAt: {
      gte: staleThreshold, // Skip posts older than 72 hours
      lte: now,            // Due now or overdue - never before its time
    },
    plan: {
      user: entitledUserFilter(now),
    },
  };
  const include = { plan: { include: { user: { select: PROFILE_SELECT } } } };

  // Two queues. Posts that have never failed come first, by time. Failing
  // posts are always the oldest in the window, so one queue ordered by time
  // let a pile of them (revoked tokens, refused documents) fill every
  // candidate slot and hold back every healthy post behind them. Failed posts
  // still inside the minimum wait are not fetched at all, and the rest come
  // longest-waiting first, so each gets its turn.
  const healthy = await prisma.post.findMany({
    where: { ...dueWhere, postError: null },
    include,
    orderBy: { scheduledAt: "asc" },
    take: AUTO_POST_CANDIDATES,
  });
  const retrying = await prisma.post.findMany({
    where: {
      ...dueWhere,
      postError: { not: null },
      updatedAt: { lte: new Date(now.getTime() - RETRY_MIN_WAIT_MS) },
    },
    include,
    orderBy: { updatedAt: "asc" },
    take: AUTO_POST_CANDIDATES,
  });
  const candidates = [...healthy, ...retrying];

  // Profile gate, the same rule the generation and scheduling routes apply.
  //
  // A post can be armed under one set of onboarding requirements and only come
  // due after a new input has shipped. Publishing it anyway would put content on
  // the user's LinkedIn that we have already told them is too generic to
  // generate - so it waits, untouched, until they finish their profile. Nothing
  // is lost: the row keeps its scheduledAt and goes out on a later cycle, and
  // the 72-hour stale window above is what eventually retires it.
  //
  // At most ONE post per user per run, so two posts never land on one member's
  // feed together; different users publish side by side, up to
  // AUTO_POST_PER_RUN, and any backlog drains on the next minute's run.
  const duePosts: typeof candidates = [];
  const usersThisRun = new Set<string>();
  let waitingRetry = 0;
  for (const candidate of candidates) {
    if (duePosts.length >= AUTO_POST_PER_RUN) break;
    if (usersThisRun.has(candidate.plan.userId)) continue;
    // A post that already failed (postError set) waits out its backoff, and
    // the next post in the queue gets this run instead of being held behind it.
    if (
      candidate.postError &&
      candidate.scheduledAt &&
      !retryIsDue(candidate.scheduledAt, candidate.updatedAt, now)
    ) {
      waitingRetry++;
      continue;
    }
    if (!assessProfile(candidate.plan.user).complete) {
      skippedIncompleteProfile++;
      continue;
    }
    duePosts.push(candidate);
    usersThisRun.add(candidate.plan.userId);
  }

  if (skippedIncompleteProfile > 0) {
    console.warn(
      `[Cron:auto-post] ⚠️ ${skippedIncompleteProfile} post(s) held back - profile incomplete`
    );
  }

  if (waitingRetry > 0) {
    console.log(`[Cron:auto-post] ${waitingRetry} failed post(s) waiting out their retry backoff`);
  }

  if (duePosts.length > 0) {
    console.log(`[Cron:auto-post] Found ${duePosts.length} post(s) due for publishing`);
  }

  // Also log stale posts that are being permanently skipped
  const stalePosts = await prisma.post.count({
    where: {
      status: "ready",
      postedToLinkedIn: false,
      scheduledAt: { lt: staleThreshold },
    },
  });
  if (stalePosts > 0) {
    skippedStale = stalePosts;
    console.warn(`[Cron:auto-post] ⚠️ ${stalePosts} post(s) skipped - scheduled more than 72 hours ago`);
  }

  const publishOne = async (post: (typeof duePosts)[number]): Promise<void> => {
    // Claim the row before doing anything slow with it.
    //
    // This job had no claim at all, which was survivable while it ran every
    // five minutes and a publish took seconds. It is not survivable now that it
    // runs every minute: the route is capped at 60s but Vercel starts the next
    // invocation on schedule regardless, so a slow publish - a carousel PDF, a
    // large image, LinkedIn being slow - leaves two runs selecting the same row
    // and posting it to the member's feed twice.
    //
    // updateMany with the guard in its WHERE is what makes this atomic: the
    // second run matches zero rows and moves on. Same pattern the website and
    // mobile publish routes already use.
    const claimed = await prisma.post.updateMany({
      where: { id: post.id, postedToLinkedIn: false, OR: claimable },
      data: { status: "publishing" },
    });
    if (claimed.count === 0) {
      console.log(`[Cron:auto-post] ${post.id} already claimed by another run - skipping`);
      return;
    }

    console.log(`[Cron:auto-post] Posting ${post.id} for user ${post.plan.userId}`);
    try {
      const result = await postToLinkedIn(post.plan.userId, {
        title: post.title,
        body: post.body,
        hashtags: post.hashtags,
        imageUrl: post.imageUrl,
        // Tolerant parse: a malformed value used to throw here, and the catch
        // below put the row back to "ready" to throw again every minute.
        carouselImages: parseCarouselImages(post.carouselImages),
        documentUrl: post.documentUrl,
        documentName: post.documentName,
        // The per-post signature override - the website and mobile publish
        // routes pass it, so a cron publish used to get the default signature.
        customSignature: post.customSignature,
      });

      // A duplicate refusal names the share LinkedIn already has, so the post
      // IS live (an earlier run was cut off after LinkedIn created it).
      // Reconcile to that urn like the publish routes do - leaving it "ready"
      // re-sent the same post every minute for 72 hours.
      const live = result.success || !!result.duplicateOf;
      const linkedinPostId = result.linkedinPostId ?? result.duplicateOf;
      if (result.duplicateOf) {
        console.warn(
          `[Cron:auto-post] ${post.id} was already on LinkedIn as ${result.duplicateOf} - reconciling`
        );
      }

      await prisma.post.update({
        where: { id: post.id },
        data: {
          postedToLinkedIn: live,
          linkedinPostId: linkedinPostId ?? undefined,
          // Back to "ready" on failure, because the claim above moved it to
          // "publishing" and only "ready" is ever selected again.
          status: live ? "published" : "ready",
          postError: live ? null : result.error ?? null,
        },
      });

      if (live) {
        posted++;
        console.log(`[Cron:auto-post] ✅ Posted ${post.id} → ${linkedinPostId}`);
      } else {
        failed++;
        console.error(`[Cron:auto-post] ❌ Failed ${post.id}: ${result.error}`);
      }
    } catch (err) {
      // Without this the row stays "publishing" for good: every later run skips
      // it because it only selects "ready", and nothing ever reports it either.
      failed++;
      console.error(`[Cron:auto-post] ❌ Threw while posting ${post.id}:`, err);
      await prisma.post.updateMany({
        where: { id: post.id, status: "publishing" },
        data: {
          status: "ready",
          postError: "Publishing was interrupted. It will be retried automatically.",
        },
      });
    }
  };

  // A small pool: each publish is mostly waiting on LinkedIn (and on storage
  // for a document), so a few at once keep a run short without bursting.
  let next = 0;
  const runStarted = Date.now();
  await Promise.all(
    Array.from({ length: Math.min(AUTO_POST_CONCURRENCY, duePosts.length) }, async () => {
      while (next < duePosts.length) {
        // A run cut off mid-publish strands its claimed posts until their lock
        // expires, so late in the run nothing new is started: the rest go out
        // on the next minute's run instead.
        if (Date.now() - runStarted > AUTO_POST_START_BUDGET_MS) return;
        const post = duePosts[next++];
        try {
          await publishOne(post);
        } catch (err) {
          // Only the claim or the release can throw here (a database error).
          // One worker failing must not end the run while the others publish.
          failed++;
          console.error(`[Cron:auto-post] ❌ Could not process ${post.id}:`, err);
        }
      }
    })
  );

  return { posted, failed, skippedStale, skippedIncompleteProfile };
}

// ─── Newsletter Send Job ─────────────────────────────────────────────────────
// Sends newsletters whose scheduled time has passed. The cron runs every 15
// minutes, so this selects everything already due (not a 60-second window
// ahead of "now", which a 15-minute cron almost never landed in - scheduled
// newsletters were silently never sent). A failed send stays "scheduled" with
// its past time, so the next run retries it. Newsletters more than 72 hours
// overdue are left alone rather than surprising a reader days late.
// (NEWSLETTER_STALE_MS, in lib/newsletter-schedule.ts: the page uses it too.)
// Slack between a schedule's scheduledAt and the write that saved it.
const SCHEDULE_SAVE_MARGIN_MS = 5 * 1000;

export async function runNewsletterSend(): Promise<{ sent: number; failed: number }> {
  let sent = 0;
  let failed = 0;

  const now = new Date();
  const staleThreshold = new Date(now.getTime() - NEWSLETTER_STALE_MS);
  // Claimable = waiting to be sent, or stuck "sending" from a killed run.
  const claimable = {
    OR: [
      { status: "scheduled" },
      { status: "sending", updatedAt: { lt: new Date(now.getTime() - NEWSLETTER_SENDING_TIMEOUT_MS) } },
    ],
  };

  const dueNewsletters = await prisma.newsletter.findMany({
    where: {
      ...claimable,
      scheduledAt: { lte: now, gte: staleThreshold },
      // Was ["active", "trialing"], which also dropped cancel_pending - so a
      // user who cancelled kept getting posts published but silently stopped
      // getting the newsletters they had paid through the period for.
      user: entitledUserFilter(now),
    },
    include: {
      user: { select: { id: true, name: true, email: true } },
    },
  });

  if (dueNewsletters.length > 0) {
    console.log(`[Cron:newsletter] Found ${dueNewsletters.length} newsletter(s) due`);
  }

  for (const nl of dueNewsletters) {
    // Written well after its time = a send was attempted and failed (or the
    // row was edited after it came due); either way, wait out the backoff.
    // The schedule routes store a past pick as "now", so a fresh schedule has
    // updatedAt within moments of scheduledAt and is not mistaken for a retry.
    if (
      nl.status === "scheduled" &&
      nl.scheduledAt &&
      nl.updatedAt.getTime() - nl.scheduledAt.getTime() > SCHEDULE_SAVE_MARGIN_MS &&
      !retryIsDue(nl.scheduledAt, nl.updatedAt, now)
    ) {
      continue;
    }

    if (!nl.user.email) {
      console.error(`[Cron:newsletter] No email for newsletter ${nl.id}`);
      continue;
    }

    let content: unknown = null;
    try {
      content = JSON.parse(nl.body);
    } catch {
      // handled below with the other unsendable bodies
    }
    // A body that cannot be sent never will be: retrying only repeats the
    // claim + failed send (or, for unparseable JSON, the read and this log)
    // every run until the 72h stale cut-off. Take it out of the queue instead,
    // in the one write the failure path already did: back to "draft" with no
    // time, which the cron never selects and the UI shows as a normal draft
    // the user can fix and schedule again. Guarded on claimable and on the
    // updatedAt just read, so a send, or an edit that fixed the body after
    // this run read it, is not overwritten (same single write, no extra read).
    if (!isSendableNewsletterContent(content)) {
      failed++;
      console.error(`[Cron:newsletter] Invalid newsletter body for ${nl.id} - moved back to draft`);
      await prisma.newsletter
        .updateMany({
          where: { id: nl.id, updatedAt: nl.updatedAt, ...claimable },
          data: { status: "draft", scheduledAt: null },
        })
        .catch((err) => console.error(`[Cron:newsletter] could not unschedule ${nl.id}:`, err));
      continue;
    }

    // Claim the row so two overlapping runs (or a retry of a slow run) never
    // email the same newsletter twice - same updateMany-with-guard pattern as
    // auto-post.
    const claimed = await prisma.newsletter.updateMany({
      where: { id: nl.id, ...claimable },
      data: { status: "sending" },
    });
    if (claimed.count === 0) {
      console.log(`[Cron:newsletter] ${nl.id} already claimed by another run - skipping`);
      continue;
    }

    let emailed = false;
    try {
      const result = await sendNewsletterEmail({
        to: nl.user.email,
        authorName: nl.user.name ?? "Author",
        content,
      });
      emailed = result.success;

      await prisma.newsletter.update({
        where: { id: nl.id },
        data: {
          // Back to "scheduled" on failure so the next run retries it.
          status: result.success ? "sent" : "scheduled",
          ...(result.success ? { scheduledAt: null } : {}),
        },
      });

      if (result.success) {
        sent++;
        console.log(`[Cron:newsletter] ✅ Sent ${nl.id}`);
      } else {
        failed++;
        console.error(`[Cron:newsletter] ❌ Failed ${nl.id}: ${result.error}`);
      }
    } catch (err) {
      console.error(`[Cron:newsletter] ❌ Threw while sending ${nl.id}:`, err);
      // If the email already went out (only the status write failed), the row
      // must not go back to "scheduled" - the next run would email it again.
      // Otherwise put it back so it is retried rather than stuck "sending".
      if (emailed) sent++;
      else failed++;
      await prisma.newsletter
        .updateMany({
          where: { id: nl.id, status: "sending" },
          data: emailed ? { status: "sent", scheduledAt: null } : { status: "scheduled" },
        })
        .catch((resetErr) =>
          console.error(`[Cron:newsletter] could not reset ${nl.id}:`, resetErr)
        );
    }
  }

  return { sent, failed };
}

// ─── Trial Reminder Job ──────────────────────────────────────────────────────
// Sends trial reminder emails at 3-day, 1-day, and 0-day milestones.
// Runs every hour. Once a day, "ends tomorrow" could arrive an hour before the
// end, and "ended" up to a day after access had stopped.
const REMINDER_FROM_HOUR = 8;
const REMINDER_TO_HOUR = 21;

export async function runTrialReminders(): Promise<{ sent: number; failed: number }> {
  let sent = 0;
  let failed = 0;
  const now = new Date();

  const trialingSubs = await prisma.subscription.findMany({
    where: {
      status: "trialing",
      // Only trials a reminder can still be due for: ending within three days,
      // or ended and not yet told so.
      trialEnd: { not: null, lte: new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000) },
      // (within three days, so an address that is always refused is not retried for good)
      OR: [
        { trialEnd: { gt: now } },
        {
          trialEnd: { gte: new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000) },
          NOT: { trialRemindersSent: { contains: "0d" } },
        },
      ],
    },
    include: {
      user: { select: { email: true, name: true, timezone: true } },
    },
  });

  for (const sub of trialingSubs) {
    if (!sub.trialEnd || !sub.user.email) continue;

    // Only by day, where the user is: the run is hourly and trials end at any hour.
    const timezone = sub.user.timezone || "Asia/Kolkata";
    const localHour = Number(utcToLocalTime(now, timezone, "H"));
    if (localHour < REMINDER_FROM_HOUR || localHour >= REMINDER_TO_HOUR) continue;
    // "Ends tomorrow", by the calendar. Counting 24 hours back from the end, with
    // the night left out, could say it on the last day itself.
    const endsTomorrow =
      toZonedDayKey(sub.trialEnd, timezone) === toZonedDayKey(new Date(now.getTime() + 24 * 60 * 60 * 1000), timezone);

    const daysLeft = Math.ceil(
      (sub.trialEnd.getTime() - now.getTime()) / (24 * 60 * 60 * 1000)
    );
    const alreadySent = sub.trialRemindersSent.split(",").filter(Boolean);

    let reminderTag: string | null = null;
    let daysRemaining: number | null = null;

    if (daysLeft <= 0 && !alreadySent.includes("0d")) {
      reminderTag = "0d";
      daysRemaining = 0;
    } else if (daysLeft > 0 && endsTomorrow && !alreadySent.includes("1d")) {
      reminderTag = "1d";
      daysRemaining = 1;
    } else if (daysLeft <= 3 && daysLeft > 1 && !endsTomorrow && !alreadySent.includes("3d")) {
      reminderTag = "3d";
      daysRemaining = 3;
    }

    if (reminderTag === null || daysRemaining === null) continue;

    try {
      // Recorded before sending, and only if nothing changed since the list was
      // read: a reminder can never go out twice, and someone who subscribed a
      // moment ago gets none. Taken back below when the email is refused.
      const updated = [...alreadySent, reminderTag].join(",");
      const claimed = await prisma.subscription.updateMany({
        where: {
          id: sub.id,
          status: "trialing",
          trialEnd: sub.trialEnd,
          trialRemindersSent: sub.trialRemindersSent,
        },
        data: { trialRemindersSent: updated },
      });
      if (claimed.count === 0) continue;

      const subscribeUrl = `${process.env.NEXTAUTH_URL || "http://localhost:3002"}/subscribe`;

      const result = await sendTrialReminderEmail({
        to: sub.user.email,
        userName: sub.user.name?.split(" ")[0] || "there",
        daysRemaining,
        subscribeUrl,
      });

      if (result.success) {
        sent++;
        console.log(`[Cron:trial] ✅ Sent ${reminderTag} reminder to ${sub.user.email}`);
      } else {
        failed++;
        console.error(`[Cron:trial] ❌ Failed for ${sub.user.email}: ${result.error}`);
        await prisma.subscription.updateMany({
          where: { id: sub.id, trialRemindersSent: updated },
          data: { trialRemindersSent: sub.trialRemindersSent },
        });
      }
    } catch (err) {
      // One account's trouble must not stop the rest.
      failed++;
      console.error(`[Cron:trial] ❌ Failed for subscription ${sub.id}:`, err);
    }
  }

  return { sent, failed };
}

// ─── Image Cleanup Job ───────────────────────────────────────────────────────
// Deletes stored files that no post links any more. Does nothing unless
// IMAGE_CLEANUP_ENABLED is "true" here - see lib/image-cleanup.ts.
export async function runImageCleanup(): Promise<CleanupResult> {
  console.log("[Cron:cleanup] Running image cleanup...");
  const result = await cleanupOldImages();
  if (result.deleted > 0 || result.errors > 0) {
    console.log(
      `[Cron:cleanup] Complete: ${result.deleted} deleted, ${result.errors} errors`
    );
  }
  return result;
}

// ─── Token Refresh Job ───────────────────────────────────────────────────────
// Proactively refreshes LinkedIn tokens expiring within 7 days.
export async function runTokenRefresh(): Promise<{ refreshed: number; failed: number }> {
  const accounts = await prisma.account.findMany({
    where: {
      provider: "linkedin",
      access_token: { not: null },
      user: entitledUserFilter(),
    },
    select: { userId: true, expires_at: true },
  });

  const nowSecs = Math.floor(Date.now() / 1000);
  const sevenDaysSecs = 7 * 24 * 60 * 60;
  let refreshed = 0;
  let failed = 0;

  for (const acct of accounts) {
    if (acct.expires_at && acct.expires_at <= nowSecs + sevenDaysSecs) {
      const status = await getTokenStatus(acct.userId);
      if (status.refreshable) {
        const result = await refreshAccessToken(acct.userId);
        if (result.success) {
          refreshed++;
        } else {
          failed++;
          console.warn(`[Cron:token] ❌ Refresh failed for user ${acct.userId}: ${result.error}`);
        }
      } else {
        console.warn(`[Cron:token] Token expiring for user ${acct.userId} but no refresh token`);
      }
    }
  }

  if (refreshed > 0 || failed > 0) {
    console.log(
      `[Cron:token] ${refreshed} refreshed, ${failed} failed out of ${accounts.length} checked`
    );
  }

  return { refreshed, failed };
}


// ─── Support Reply Cleanup Job ───────────────────────────────────────────────
// Admin replies are deliberately short-lived: each one is deleted REPLY_TTL_DAYS
// after it was written, whether or not the user ever read it. Read state only
// drives the unread badge; it never keeps a reply alive.
export async function runSupportReplyCleanup(): Promise<{ deleted: number }> {
  const cutoff = replyCutoff();

  const { count } = await prisma.supportReply.deleteMany({
    where: { createdAt: { lt: cutoff } },
  });

  if (count > 0) {
    console.log(`[Cron:support-cleanup] Deleted ${count} expired admin repl${count === 1 ? "y" : "ies"}`);
  }
  return { deleted: count };
}

// ─── Profile Alert Job ───────────────────────────────────────────────────────
// Tells a user, once per requirements change, that onboarding now asks for
// something their account does not have yet - and that post writing, images and
// scheduling stay paused until they fill it in.
//
// Dedupe is by VERSION, not by date: User.profileAlertVersion holds the highest
// PROFILE_REQUIREMENTS_VERSION the account has already heard about, so bumping
// that one constant is the single action that triggers a fresh round of emails.
// Accounts that already satisfy the new requirements are marked as told without
// being mailed, which keeps the daily scan small and converging.
const PROFILE_ALERT_BATCH = 50;

export async function runProfileAlerts(): Promise<{
  sent: number;
  failed: number;
  alreadyComplete: number;
}> {
  let sent = 0;
  let failed = 0;
  let alreadyComplete = 0;

  const users = await prisma.user.findMany({
    where: {
      // Accounts that finished onboarding under the OLD requirements. Someone
      // mid-signup is already being asked for everything, so mailing them would
      // just be noise.
      onboardingCompleted: true,
      email: { not: null },
      profileAlertVersion: { lt: PROFILE_REQUIREMENTS_VERSION },
    },
    select: { id: true, name: true, email: true, ...PROFILE_SELECT },
    take: PROFILE_ALERT_BATCH,
  });

  const setupUrl = `${process.env.NEXTAUTH_URL || "http://localhost:3002"}/onboarding`;

  for (const user of users) {
    const { complete, gaps } = assessProfile(user);

    if (complete) {
      alreadyComplete++;
      await prisma.user.update({
        where: { id: user.id },
        data: { profileAlertVersion: PROFILE_REQUIREMENTS_VERSION },
      });
      continue;
    }

    const result = await sendProfileUpdateEmail({
      to: user.email!,
      userName: user.name || "there",
      gaps: gaps.map((g) => ({ label: g.label, hint: g.hint })),
      setupUrl,
    });

    if (!result.success) {
      // Deliberately left un-bumped: tomorrow's run retries this address.
      failed++;
      console.error(`[Cron:profile-alerts] Send failed for ${user.id}: ${result.error}`);
      continue;
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { profileAlertVersion: PROFILE_REQUIREMENTS_VERSION },
    });
    sent++;
  }

  if (users.length > 0) {
    console.log(
      `[Cron:profile-alerts] sent=${sent} failed=${failed} alreadyComplete=${alreadyComplete}`
    );
  }

  return { sent, failed, alreadyComplete };
}
