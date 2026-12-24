import { checkActiveSubscription } from "@/lib/subscription-check";
import { checkRateLimit, RATE_LIMITS, refundRateLimit } from "@/lib/rate-limit";

/**
 * Account + rate-limit gate for publishing a post to LinkedIn NOW.
 *
 * Publishing is part of the Free plan, so the account check passes for the
 * Free plan and Content Pro alike; it only refuses an account whose plan row
 * could not be set up.
 *
 * Shared by the website route (/api/post-to-linkedin) and the app route
 * (/api/mobile/posts/[id]/publish). The mobile route used to have neither
 * check, and the per-user LinkedIn budget (RATE_LIMITS.linkedinPost) only
 * applied on the web.
 * One function means the two surfaces cannot drift again, and both use the
 * same "linkedin-post" bucket so a user's budget is shared, not doubled.
 *
 * Returns plain data rather than a NextResponse so lib/ stays framework-free;
 * the route turns it into a response.
 */
export type PublishGateResult =
  | { ok: true }
  | {
      ok: false;
      status: number;
      body: Record<string, unknown>;
      headers?: Record<string, string>;
    };

/**
 * Gives the attempt back when Kruti itself refused it and nothing was sent to
 * LinkedIn. Anything LinkedIn received, or may have received, keeps counting:
 * the limit exists because repeated tries can get the account blocked there.
 */
export function refundPublishAttempt(userId: string): void {
  refundRateLimit(userId, "linkedin-post");
}

export async function checkPublishGate(
  userId: string,
  /** Log tag only - "web" or "mobile" - so a refusal can be traced to its surface. */
  surface: string,
): Promise<PublishGateResult> {
  const { allowed, reason } = await checkActiveSubscription(userId);
  if (!allowed) {
    return { ok: false, status: 403, body: { error: reason, subscriptionRequired: true } };
  }

  const rl = checkRateLimit(userId, "linkedin-post", RATE_LIMITS.linkedinPost);
  if (!rl.allowed) {
    // The cooldown goes out as a NUMBER as well as inside the sentence. Clients
    // were scraping it back out of the text with /(\d+)\s*s/, which breaks the
    // moment this wording changes. `rateLimited` says whose refusal this is:
    // ours, not LinkedIn's, which the sentence alone never made clear.
    const retryAfterSecs = rl.retryAfterSecs ?? RATE_LIMITS.linkedinPost.windowSecs;
    console.warn(
      `[publish:${surface}] rate limited user ${userId} for ${retryAfterSecs}s ` +
        `(limit ${RATE_LIMITS.linkedinPost.maxRequests} per ${RATE_LIMITS.linkedinPost.windowSecs}s, per user)`,
    );
    return {
      ok: false,
      status: 429,
      body: {
        error: `Too many requests. Try again in ${retryAfterSecs}s.`,
        rateLimited: true,
        retryAfterSecs,
        limit: RATE_LIMITS.linkedinPost.maxRequests,
        windowSecs: RATE_LIMITS.linkedinPost.windowSecs,
        scope: "user",
      },
      headers: { "Retry-After": String(retryAfterSecs) },
    };
  }

  return { ok: true };
}
