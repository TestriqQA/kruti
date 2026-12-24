import { toZonedDayKey } from "@/lib/timezone";

/**
 * The time-based numbers on the Analytics page, for the website and for the
 * mobile API, which must show the same ones.
 *
 * Weeks run Monday to Sunday and days start at midnight in the USER'S timezone.
 * All of it is worked out on "yyyy-mm-dd" day keys, so the server's own
 * timezone never matters. The older version used the server's clock and, on a
 * Sunday, took the coming Monday as the start of the week: "This week" read 0.
 */

const WEEKS = 8;
const HEATMAP_DAYS = 90;

const addDays = (key: string, n: number): string => {
  const d = new Date(`${key}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** The Monday of the week a day belongs to. */
const mondayOf = (key: string): string =>
  addDays(key, -((new Date(`${key}T00:00:00Z`).getUTCDay() + 6) % 7));

export function buildActivity(
  /** Posts created in the last 8 weeks. */
  weeklyPosts: { createdAt: Date; postedToLinkedIn: boolean }[],
  /** Posts created in the last 90 days. */
  heatmapPosts: { createdAt: Date }[],
  timezone: string,
  now: Date
) {
  const today = toZonedDayKey(now, timezone);
  const thisMonday = mondayOf(today);

  const buckets = new Map<string, { created: number; published: number }>();
  for (let i = WEEKS - 1; i >= 0; i--) buckets.set(addDays(thisMonday, -7 * i), { created: 0, published: 0 });
  for (const p of weeklyPosts) {
    const bucket = buckets.get(mondayOf(toZonedDayKey(p.createdAt, timezone)));
    if (!bucket) continue;
    bucket.created++;
    if (p.postedToLinkedIn) bucket.published++;
  }
  const weeklyActivity = Array.from(buckets, ([weekStart, counts]) => ({
    weekStart,
    weekLabel: new Date(`${weekStart}T00:00:00Z`).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    }),
    ...counts,
  }));

  const perDay = new Map<string, number>();
  for (const p of heatmapPosts) {
    const key = toZonedDayKey(p.createdAt, timezone);
    perDay.set(key, (perDay.get(key) ?? 0) + 1);
  }
  const calendarHeatmap: { date: string; count: number }[] = [];
  for (let i = HEATMAP_DAYS - 1; i >= 0; i--) {
    const date = addDays(today, -i);
    calendarHeatmap.push({ date, count: perDay.get(date) ?? 0 });
  }

  return {
    weeklyActivity,
    calendarHeatmap,
    postsThisWeek: buckets.get(thisMonday)?.created ?? 0,
    // Over the last 8 weeks, as the card says - not every post ever made.
    avgPostsPerWeek: Math.round((weeklyPosts.length / WEEKS) * 10) / 10,
  };
}
