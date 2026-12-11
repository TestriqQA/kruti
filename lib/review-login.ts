import { createHash, timingSafeEqual } from "crypto";
import CredentialsProvider from "next-auth/providers/credentials";
import type { Provider } from "next-auth/providers/index";
import { prisma } from "@/lib/prisma";
import { checkRateLimit, isRateLimited } from "@/lib/rate-limit";
import { isLifetimeFreeEmail } from "@/lib/subscription-check";
import {
  assessProfile,
  composeTargetAudience,
  encodeTonePrefs,
  PROFILE_REQUIREMENTS_VERSION,
} from "@/lib/profile-completeness";

/**
 * ─── Reviewer login (payment-gateway verification only) ──────────────────────
 *
 * Razorpay's website review asks for a test account's username and password,
 * but Kruti only signs people in through LinkedIn - a reviewer cannot be handed
 * a LinkedIn login. This adds ONE email+password account, configured entirely
 * from env, that lands on the paywall so the reviewer can see pricing and open
 * the Razorpay checkout.
 *
 * Off by default. When REVIEW_LOGIN_EMAIL / REVIEW_LOGIN_PASSWORD are unset the
 * provider is never registered, so NextAuth has nothing extra to route, the
 * login page renders nothing extra, and no code below runs for anyone. Normal
 * LinkedIn users never touch this module at request time either way: every
 * check lives inside authorize(), which only the "review" provider calls.
 *
 * Remove the env vars once the review is approved.
 */

export const REVIEW_PROVIDER_ID = "review";

/**
 * A guessable password on a live login form is the whole risk of this feature,
 * so short ones are refused outright rather than warned about.
 */
const MIN_PASSWORD_CHARS = 16;
/** See readConfig: rejects long-but-repetitive passwords. */
const MIN_DISTINCT_CHARS = 8;

/** Inputs past this are not a password anyone typed; reject before hashing. */
const MAX_INPUT_CHARS = 512;

// Failures only (see isRateLimited). Per-IP stops one client guessing; the
// global cap stops a botnet spreading guesses across IPs. In-memory, so per
// instance - acceptable for a single account that exists for a few days.
const RATE_ACTION = "review-login-fail";
const PER_IP_LIMIT = { maxRequests: 5, windowSecs: 15 * 60 };
const GLOBAL_LIMIT = { maxRequests: 20, windowSecs: 15 * 60 };

// One message for wrong email and wrong password, so the form never confirms
// which half was right.
const INVALID_MESSAGE = "Email or password is incorrect.";
const LIMITED_MESSAGE = "Too many attempts. Please wait 15 minutes and try again.";
const UNAVAILABLE_MESSAGE = "Reviewer login is unavailable right now. Please try again shortly.";

function sha256(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

interface ReviewConfig {
  email: string;
  /** Only the digest is kept in memory, never the raw password. */
  passwordDigest: Buffer;
}

/**
 * Read once at module load: the env cannot change under a running process, and
 * doing it here means the startup warning is logged once, not per request.
 */
function readConfig(): ReviewConfig | null {
  const email = (process.env.REVIEW_LOGIN_EMAIL ?? "").trim().toLowerCase();
  const password = process.env.REVIEW_LOGIN_PASSWORD ?? "";
  if (!email && !password) return null;

  if (!email || !password) {
    console.warn("[review-login] Disabled: set both REVIEW_LOGIN_EMAIL and REVIEW_LOGIN_PASSWORD.");
    return null;
  }
  if (password.length < MIN_PASSWORD_CHARS) {
    console.warn(`[review-login] Disabled: REVIEW_LOGIN_PASSWORD must be at least ${MIN_PASSWORD_CHARS} characters.`);
    return null;
  }
  // Length alone lets "aaaaaaaaaaaaaaaa" or "passwordpassword" through, and those
  // are the first things a guesser tries. Not a strength meter - just refuses
  // the obviously repetitive ones.
  if (new Set(password).size < MIN_DISTINCT_CHARS) {
    console.warn(`[review-login] Disabled: REVIEW_LOGIN_PASSWORD must use at least ${MIN_DISTINCT_CHARS} different characters.`);
    return null;
  }
  // A lifetime-free domain would be auto-upgraded to free access by the jwt
  // callback, and the reviewer would never see the paywall they came to check.
  if (isLifetimeFreeEmail(email)) {
    console.warn("[review-login] Disabled: REVIEW_LOGIN_EMAIL is on a lifetime-free domain, so it would never reach the paywall. Use another address.");
    return null;
  }
  return { email, passwordDigest: sha256(password) };
}

const CONFIG = readConfig();

/** Server-side switch for the login page's reviewer form. */
export function isReviewLoginEnabled(): boolean {
  return CONFIG !== null;
}

/**
 * A complete profile for a fictional QA consultant. It has to clear every
 * threshold in lib/profile-completeness.ts, or middleware sends the reviewer
 * to /onboarding instead of the paywall. The content is realistic on purpose:
 * if the account is ever paid for and used, generation reads a real-looking
 * profile rather than placeholder text.
 */
const REVIEW_PROFILE = {
  headline: "Independent QA consultant helping SaaS teams ship releases without regressions",
  industry: "Technology",
  summary:
    "I have spent nine years in software testing, first as a manual tester and later leading automation for B2B SaaS products. Today I help small engineering teams set up regression suites, API checks and release checklists so they can deploy weekly without firefighting on Monday mornings.",
  skills: JSON.stringify([
    "Test automation",
    "API testing",
    "Regression strategy",
    "Release readiness",
  ]),
  positioning: "Practitioner",
  contentGoals: JSON.stringify(["Lead Generation", "Brand Awareness"]),
  contentStyles: JSON.stringify(["Lessons Learned", "How-to / Tutorial", "Case Study"]),
  targetAudience: composeTargetAudience(
    "Engineering managers and CTOs at early-stage SaaS companies with small QA budgets",
    "every release breaks something customers notice first",
    "a predictable release process they can trust without hiring a full QA team"
  ),
  tonePrefs: encodeTonePrefs("professional", ""),
};

/**
 * Create or refresh the single reviewer account and its expired trial.
 *
 * Writes nothing a LinkedIn user would have: no Account row, no linkedinId. The
 * Subscription row is created HERE, not left to the jwt callback, because that
 * callback hands any user without one a fresh 7-day trial - and an entitled
 * reviewer would skip straight past the paywall.
 */
async function ensureReviewAccount(email: string): Promise<{ id: string; email: string; name: string | null }> {
  // Long past, so every gate (middleware, layout, API) reads the trial as over.
  const expiredTrialEnd = new Date(Date.now() - 24 * 60 * 60 * 1000);
  // All three tags pre-set so the trial-reminder cron never emails this inbox.
  const remindersSent = "3d,1d,0d";

  const existing = await prisma.user.findFirst({
    where: { email: { equals: email, mode: "insensitive" } },
    include: { _count: { select: { accounts: true, contentPlans: true } } },
  });

  // Never take over a real account: an address that already signed in through
  // LinkedIn, or an admin, is someone's actual login, and a shared env password
  // must not open it. An Account row alone is not proof: the mobile OAuth
  // callback (app/api/auth/mobile-callback) creates LinkedIn users WITHOUT one,
  // so linkedinId (set by the profile sync), image (LinkedIn's picture, which
  // this module never writes) and any content plan also mark a real user.
  if (
    existing &&
    (existing._count.accounts > 0 ||
      existing._count.contentPlans > 0 ||
      existing.linkedinId ||
      existing.image ||
      existing.role !== "user")
  ) {
    throw new Error("REVIEW_LOGIN_EMAIL belongs to an existing LinkedIn or admin account");
  }

  let user: { id: string; email: string | null; name: string | null };
  if (!existing) {
    user = await prisma.user.create({
      data: {
        email,
        name: "Razorpay Review",
        role: "user",
        onboardingCompleted: true,
        // Already "told" about the current requirements, so the profile-alert
        // cron has nothing to send.
        profileAlertVersion: PROFILE_REQUIREMENTS_VERSION,
        ...REVIEW_PROFILE,
        subscription: {
          create: {
            status: "trialing",
            trialEnd: expiredTrialEnd,
            currency: "INR",
            trialRemindersSent: remindersSent,
          },
        },
      },
    });
  } else {
    // Keep whatever the reviewer edited in Settings; only refill a profile that
    // would otherwise bounce them to onboarding.
    const refill = assessProfile(existing).complete ? {} : REVIEW_PROFILE;
    user = await prisma.user.update({
      where: { id: existing.id },
      data: { onboardingCompleted: true, ...refill },
    });

    await prisma.subscription.upsert({
      where: { userId: existing.id },
      create: {
        userId: existing.id,
        status: "trialing",
        trialEnd: expiredTrialEnd,
        currency: "INR",
        trialRemindersSent: remindersSent,
      },
      update: {},
    });
    // Only a still-running trial is expired again. Any other status - active,
    // cancel_pending, past_due - means the reviewer actually paid (or Razorpay
    // has a say), and the webhook's row is kept exactly as it is.
    await prisma.subscription.updateMany({
      where: {
        userId: existing.id,
        status: "trialing",
        OR: [{ trialEnd: null }, { trialEnd: { gt: new Date() } }],
      },
      data: { trialEnd: expiredTrialEnd, trialRemindersSent: remindersSent },
    });
  }

  return { id: user.id, email: user.email ?? email, name: user.name };
}

// Same derivation as app/api/log-404. Vercel and the box's Caddy both replace a
// client-sent X-Forwarded-For with the real peer address, so the first entry is
// the client. If a proxy ever passes a forged one through, only the per-IP
// bucket is fooled - the global cap still bounds the total number of guesses.
function clientIp(headers: Record<string, unknown> | undefined): string {
  const forwarded = headers?.["x-forwarded-for"];
  const first = typeof forwarded === "string" ? forwarded.split(",")[0]?.trim() : "";
  const real = headers?.["x-real-ip"];
  return first || (typeof real === "string" ? real.trim() : "") || "unknown";
}

function recordFailure(ip: string): void {
  checkRateLimit(`ip:${ip}`, RATE_ACTION, PER_IP_LIMIT);
  checkRateLimit("all", RATE_ACTION, GLOBAL_LIMIT);
}

/**
 * The providers to spread into authOptions.providers: the reviewer login when
 * configured, otherwise none at all.
 */
export function reviewLoginProviders(): Provider[] {
  if (!CONFIG) return [];
  const config = CONFIG;

  return [
    CredentialsProvider({
      id: REVIEW_PROVIDER_ID,
      name: "Reviewer login",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials, req) {
        const ip = clientIp(req?.headers as Record<string, unknown> | undefined);
        if (
          isRateLimited(`ip:${ip}`, RATE_ACTION, PER_IP_LIMIT) ||
          isRateLimited("all", RATE_ACTION, GLOBAL_LIMIT)
        ) {
          throw new Error(LIMITED_MESSAGE);
        }

        const email = String(credentials?.email ?? "").trim().toLowerCase();
        const password = String(credentials?.password ?? "");
        if (email.length > MAX_INPUT_CHARS || password.length > MAX_INPUT_CHARS) {
          recordFailure(ip);
          throw new Error(INVALID_MESSAGE);
        }

        // Equal-length digests make timingSafeEqual valid for any input, and the
        // password is compared even when the email is wrong so the response time
        // does not say which one failed.
        const passwordOk = timingSafeEqual(sha256(password), config.passwordDigest);
        const emailOk = email === config.email;
        if (!passwordOk || !emailOk) {
          recordFailure(ip);
          throw new Error(INVALID_MESSAGE);
        }

        try {
          return await ensureReviewAccount(config.email);
        } catch (err) {
          // Fail closed: without the expired Subscription row the jwt callback
          // would grant a fresh trial, so no session is issued at all.
          console.error("[review-login] Could not prepare the reviewer account:", err);
          throw new Error(UNAVAILABLE_MESSAGE);
        }
      },
    }),
  ];
}
