import { prisma } from "@/lib/prisma";
import { generateStructuredJson } from "@/lib/gemini";
import { strategyResponseSchema } from "@/lib/text-schemas";
import { buildStrategyPrompt, PreviousWeekSummary, deriveAllowedPostTypes } from "@/lib/prompts";
import { buildProfileContext } from "@/lib/linkedin";
import { checkActiveSubscription } from "@/lib/subscription-check";
import { assessProfile, profileGapMessage } from "@/lib/profile-completeness";
import { checkRateLimit, grantPostsRun, RATE_LIMITS } from "@/lib/rate-limit";
import { getNextScheduledSlots, toZonedDayKey } from "@/lib/timezone";
import { parsePostingSchedule } from "@/lib/posting-schedule";
import type { SendFn } from "@/lib/ndjson";
import { stopIfCancelled } from "@/lib/ndjson";
import { promptField } from "@/lib/preview-tools";

/**
 * The strategy pipeline, shared by the website and the mobile API.
 *
 * Extracted from app/api/generate/strategy/route.ts so both callers run the
 * same code rather than two copies that drift.
 *
 * Authentication happens BEFORE this is called, so an auth failure is an HTTP
 * 401 rather than an event inside a 200 stream.
 */

export interface StrategyRequest {
  weekStart?: string;
  reuseStrategy?: boolean;
}

/**
 * Turns a thrown error into something worth showing a user.
 *
 * Shared with the route so a quota exhaustion reads the same whichever
 * transport asked for it.
 */
export function strategyErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  console.error("Strategy generation error:", raw);
  const m = raw.toLowerCase();
  return m.includes("spending cap") ||
    m.includes("resource_exhausted") ||
    m.includes("quota") ||
    m.includes("exceeded") ||
    m.includes("429")
    ? "AI is temporarily unavailable - the monthly quota has been reached. Please try again later."
    : "Couldn't generate your content strategy right now. Please try again in a moment.";
}

export async function runStrategyGeneration(
  userId: string,
  body: StrategyRequest,
  send: SendFn,
  /** The route's request.signal, so a user who cancels is not charged. */
  signal?: AbortSignal,
): Promise<void> {
  // The caller has already authenticated. Emitted so the website client still
  // sees its "auth" pipeline step complete.
  send({ type: "preflight", key: "auth", status: "done" });


  const { allowed, reason } = await checkActiveSubscription(userId);
  if (!allowed) {
    send({ type: "preflight", key: "subscription", status: "error", message: reason });
    send({ type: "error", message: reason, subscriptionRequired: true });
    return;
  }
  send({ type: "preflight", key: "subscription", status: "done" });

  const rl = checkRateLimit(userId, "generate", RATE_LIMITS.generation);
  if (!rl.allowed) {
    const message = `Too many requests. Try again in ${rl.retryAfterSecs}s.`;
    send({ type: "preflight", key: "ratelimit", status: "error", message });
    send({ type: "error", message, rateLimited: true, retryAfterSecs: rl.retryAfterSecs });
    return;
  }
  send({ type: "preflight", key: "ratelimit", status: "done" });

  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) {
    send({ type: "preflight", key: "user", status: "error", message: "User not found" });
    send({ type: "error", message: "User not found" });
    return;
  }
  send({ type: "preflight", key: "user", status: "done" });

  // Content-quality gate. Everything the model knows about this person comes
  // from buildProfileContext(), so generating from a thin profile burns five
  // of the user's 30 monthly posts producing output that could have been
  // written for anybody. `user` is the full row, so this costs no extra query.
  const profile = assessProfile(user);
  if (!profile.complete) {
    const message = profileGapMessage(profile.gaps);
    send({ type: "preflight", key: "profile", status: "error", message });
    send({ type: "error", message, profileIncomplete: true, gaps: profile.gaps });
    return;
  }
  send({ type: "preflight", key: "profile", status: "done" });

  // Determine the start date: the first day this batch will actually be scheduled
  // on - the next free day matching the posting schedule. Uses the same helper as
  // /api/generate/posts so the plan label matches the posts inside it.
  send({ type: "startdate", status: "start" });
  let weekStart: Date;
  if (body.weekStart) {
    weekStart = new Date(body.weekStart);
    weekStart.setHours(0, 0, 0, 0);
  } else {
    const schedule = parsePostingSchedule(user.postingSchedule);
    const timezone = user.timezone || "Asia/Kolkata";

    const alreadyScheduled = await prisma.post.findMany({
      where: {
        plan: { userId },
        scheduledAt: { gte: new Date(Date.now() - 48 * 60 * 60 * 1000) },
      },
      select: { scheduledAt: true },
    });
    const occupiedDays = new Set(
      alreadyScheduled.map((p) => toZonedDayKey(p.scheduledAt as Date, timezone))
    );

    const [firstSlot] = getNextScheduledSlots(
      new Date(),
      schedule.days,
      schedule.time,
      timezone,
      1,
      occupiedDays
    );

    // Anchor on the user calendar day (not the server one) so the label cannot
    // drift by a day for early-morning posting times.
    const dayKey = toZonedDayKey(firstSlot ?? new Date(), timezone);
    weekStart = new Date(`${dayKey}T00:00:00Z`);
  }
  send({
    type: "startdate",
    status: "done",
    weekStart: weekStart.toISOString(),
    label: weekStart.toISOString().slice(0, 10),
  });

  // Fetch previous plans (up to 4) with their posts for continuity
  send({ type: "history", status: "start" });
  const previousPlans = await prisma.contentPlan.findMany({
    where: {
      userId: user.id,
      weekStart: { lt: weekStart }, // only weeks before the selected week
    },
    orderBy: { weekStart: "desc" },
    take: 4,
    include: {
      posts: {
        select: { title: true, postType: true },
        orderBy: { scheduledAt: "asc" },
      },
    },
  });

  // Build previous weeks summary for the prompt
  const previousWeeks: PreviousWeekSummary[] = previousPlans.map((plan) => {
    let weekTheme = "Not specified";
    let weekFocus = "Not specified";
    try {
      const strat = JSON.parse(plan.strategy);
      weekTheme = strat.weekTheme || weekTheme;
      weekFocus = strat.weekFocus || weekFocus;
    } catch {
      // strategy might not be valid JSON
    }
    return {
      weekStart: plan.weekStart.toLocaleDateString("en-US", {
        month: "long",
        day: "numeric",
        year: "numeric",
      }),
      weekTheme,
      weekFocus,
      postTitles: plan.posts.map((p) => p.title),
      postTypes: plan.posts.map((p) => p.postType),
    };
  });
  send({
    type: "history",
    status: "done",
    count: previousWeeks.length,
    themes: previousWeeks.map((w) => w.weekTheme),
  });

  const profileContext = buildProfileContext(user);
  const allowedTypes = deriveAllowedPostTypes(user.contentStyles);
  const prompt = buildStrategyPrompt(profileContext, weekStart, previousWeeks, allowedTypes);

  // reuseStrategy = the user is satisfied with the current strategy, so copy it
  // instead of regenerating with AI. The true age is tracked by an embedded
  // `generatedAt` (carried forward on every reuse) so it still auto-refreshes
  // once it is 30+ days old - the strategy changes monthly by default even if
  // the user keeps reusing it.
  const reuseRequested = body.reuseStrategy === true;
  // The current strategy, looked up the way the dialog shows it: the newest plan.
  // previousPlans leaves out a plan on this same day, which is exactly the
  // current one when its posts were deleted or never got written - so "keep"
  // used to skip it and pay for a new strategy.
  const latestPlan = reuseRequested
    ? await prisma.contentPlan.findFirst({
        where: { userId: user.id, ...(body.weekStart ? { weekStart: { lte: weekStart } } : {}) },
        orderBy: { weekStart: "desc" },
        select: { strategy: true, createdAt: true },
      })
    : null;
  const STRATEGY_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

  let latestStrategy: Record<string, unknown> | null = null;
  try {
    latestStrategy = latestPlan ? (JSON.parse(latestPlan.strategy) as Record<string, unknown>) : null;
  } catch {
    latestStrategy = null;
  }
  const generatedAtMs =
    latestStrategy && typeof latestStrategy.generatedAt === "string"
      ? new Date(latestStrategy.generatedAt).getTime()
      : latestPlan
      ? new Date(latestPlan.createdAt).getTime()
      : 0;
  const strategyAgeMs = latestStrategy ? Date.now() - generatedAtMs : Infinity;
  const canReuse = reuseRequested && !!latestStrategy && strategyAgeMs < STRATEGY_MAX_AGE_MS;

  let strategy: Record<string, unknown>;
  if (canReuse && latestStrategy) {
    send({
      type: "strategy",
      status: "reused",
      ageDays: Math.floor(strategyAgeMs / 86400000),
      theme: (latestStrategy.weekTheme as string) ?? null,
    });
    strategy = latestStrategy; // reuse current strategy (carries its original generatedAt)
  } else {
    send({
      type: "strategy",
      status: "start",
      message: reuseRequested
        ? "Current strategy is 30+ days old - building a fresh one"
        : "Building a fresh content strategy",
      allowedTypes,
      ...promptField(prompt),
    });
    if (stopIfCancelled(signal, send)) return;
    ({ data: strategy } = await generateStructuredJson<Record<string, unknown>>(
      prompt,
      strategyResponseSchema(allowedTypes)
    ));
    strategy.generatedAt = new Date().toISOString(); // stamp when this strategy was created
    send({
      type: "strategy",
      status: "done",
      theme: (strategy.weekTheme as string) ?? null,
      focus: (strategy.weekFocus as string) ?? null,
      pillars: Array.isArray(strategy.pillars) ? strategy.pillars.length : 0,
      postTypes: (strategy.postTypes as string[]) ?? [],
    });
  }
  const strategyStr = JSON.stringify(strategy);

  // Upsert without relying on a specific ON CONFLICT unique constraint
  // (the shared DB ContentPlan unique may differ across branches).
  // No quota is spent here, but the plan this writes is what the posts run
  // reads next, so a cancelled strategy must not leave one behind.
  if (stopIfCancelled(signal, send)) return;

  send({ type: "save", status: "start" });
  const existing = await prisma.contentPlan.findFirst({
    where: { userId: user.id, weekStart },
    select: { id: true },
  });
  const plan = existing
    ? await prisma.contentPlan.update({
        where: { id: existing.id },
        data: { strategy: strategyStr },
      })
    : await prisma.contentPlan.create({
        data: { userId: user.id, weekStart, strategy: strategyStr },
      });
  send({ type: "save", status: "done", reusedPlan: !!existing });

  // Before the event: the client asks for the posts as soon as it arrives.
  grantPostsRun(userId);
  send({ type: "done", plan, strategy, reused: canReuse });
}
