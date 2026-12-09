import crypto from "crypto";

/**
 * Is this request the scheduler (Vercel Cron / the AWS cron runner) calling
 * with `Authorization: Bearer ${CRON_SECRET}`?
 *
 * The cron routes used to compare `authHeader !== \`Bearer ${CRON_SECRET}\``.
 * With CRON_SECRET unset on an environment that template is the literal
 * string "Bearer undefined" - so anyone sending that header could run the
 * jobs. A missing secret now refuses everything, and the comparison is
 * timing-safe like /api/scheduler's.
 */
export function isAuthorizedCron(req: Request): boolean {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) return false;

  const authHeader = req.headers.get("authorization");
  const secret = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : null;
  if (!secret) return false;

  const secretBuf = Buffer.from(secret, "utf-8");
  const expectedBuf = Buffer.from(cronSecret, "utf-8");
  return secretBuf.length === expectedBuf.length && crypto.timingSafeEqual(secretBuf, expectedBuf);
}
