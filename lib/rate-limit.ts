/**
 * Simple in-memory rate limiter for API routes.
 * Tracks requests per user within a sliding window.
 *
 * Note: This is process-local. For multi-instance deployments,
 * replace with Redis-based rate limiting (e.g., @upstash/ratelimit).
 */

interface RateLimitEntry {
  timestamps: number[];
}

const store = new Map<string, RateLimitEntry>();

// Clean up stale entries every 5 minutes
if (typeof setInterval !== "undefined") {
  setInterval(() => {
    const now = Date.now();
    store.forEach((entry, key) => {
      entry.timestamps = entry.timestamps.filter((t) => now - t < 3600_000);
      if (entry.timestamps.length === 0) store.delete(key);
    });
  }, 5 * 60 * 1000);
}

interface RateLimitConfig {
  /** Maximum number of requests allowed within the window */
  maxRequests: number;
  /** Time window in seconds */
  windowSecs: number;
}

interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSecs?: number;
}

export function checkRateLimit(
  userId: string,
  action: string,
  config: RateLimitConfig
): RateLimitResult {
  const key = `${userId}:${action}`;
  const now = Date.now();
  const windowMs = config.windowSecs * 1000;

  let entry = store.get(key);
  if (!entry) {
    entry = { timestamps: [] };
    store.set(key, entry);
  }

  // Remove timestamps outside the window
  entry.timestamps = entry.timestamps.filter((t) => now - t < windowMs);

  if (entry.timestamps.length >= config.maxRequests) {
    const oldestInWindow = entry.timestamps[0];
    const retryAfterSecs = Math.ceil((oldestInWindow + windowMs - now) / 1000);
    return {
      allowed: false,
      remaining: 0,
      retryAfterSecs,
    };
  }

  entry.timestamps.push(now);
  return {
    allowed: true,
    remaining: config.maxRequests - entry.timestamps.length,
  };
}

/**
 * Read-only twin of checkRateLimit: true when `key:action` is already at its
 * limit, WITHOUT recording a hit.
 *
 * For limits that count failures rather than requests (the reviewer login):
 * check here first, and call checkRateLimit only when the attempt fails, so a
 * correct password never spends the budget.
 */
export function isRateLimited(
  userId: string,
  action: string,
  config: RateLimitConfig
): boolean {
  const entry = store.get(`${userId}:${action}`);
  if (!entry) return false;
  const windowStart = Date.now() - config.windowSecs * 1000;
  return entry.timestamps.filter((t) => t > windowStart).length >= config.maxRequests;
}

/**
 * Gives back the newest hit recorded for `key:action`. For work that turned out
 * not to use the thing the limit protects. Reserving first and giving back
 * afterwards means requests running at the same time can never exceed the limit.
 */
export function refundRateLimit(userId: string, action: string): void {
  store.get(`${userId}:${action}`)?.timestamps.pop();
}

/** How long a finished strategy may be followed by its posts. */
const POSTS_TICKET_MS = 15 * 60 * 1000;

/**
 * Generate is two requests, strategy and then posts, and both used to count
 * against the text limit. Someone near the limit got the strategy and was then
 * refused the posts. A finished strategy now carries one ticket for the posts
 * step, so a Generate that starts is never refused half-way for its rate.
 */
export function grantPostsRun(userId: string): void {
  const key = `${userId}:generate-posts-ticket`;
  const entry = store.get(key) ?? { timestamps: [] };
  entry.timestamps.push(Date.now());
  store.set(key, entry);
}

/** Uses up one ticket. False when there is none, and the usual limit applies. */
export function takePostsRun(userId: string): boolean {
  const entry = store.get(`${userId}:generate-posts-ticket`);
  if (!entry) return false;
  const now = Date.now();
  entry.timestamps = entry.timestamps.filter((t) => now - t < POSTS_TICKET_MS);
  return entry.timestamps.shift() !== undefined;
}

// Preset configs for different endpoint types
export const RATE_LIMITS = {
  /** AI generation endpoints (Gemini calls) - 10 requests per 5 minutes */
  generation: { maxRequests: 10, windowSecs: 300 } as RateLimitConfig,
  /** Image generation - 5 requests per 5 minutes */
  imageGeneration: { maxRequests: 5, windowSecs: 300 } as RateLimitConfig,
  /** LinkedIn posting - 5 per hour */
  linkedinPost: { maxRequests: 5, windowSecs: 3600 } as RateLimitConfig,
  /** File upload (image and PDF together, refused tries included) - 20 per 10 minutes */
  upload: { maxRequests: 20, windowSecs: 600 } as RateLimitConfig,
};
