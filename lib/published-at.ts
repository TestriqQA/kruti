/**
 * When a post went out on LinkedIn, for display.
 *
 * There is no publish date on Post, but there is LinkedIn's id for it, and the
 * upper bits of that number are the time it was created, in milliseconds. That
 * is how LinkedIn's ids are observed to work, not something it documents, so
 * the result is range-checked and has a fallback. Never use it to decide
 * whether or when to publish.
 */
export function publishedAt(
  post: { linkedinPostId: string | null; scheduledAt: Date | null; createdAt: Date },
  now: Date = new Date()
): Date {
  const digits = post.linkedinPostId?.match(/:(\d{15,})$/)?.[1];
  if (digits) {
    const ms = Math.floor(Number(digits) / 2 ** 22);
    if (ms > Date.UTC(2015, 0, 1) && ms < now.getTime() + 24 * 60 * 60 * 1000) return new Date(ms);
  }
  return post.scheduledAt && post.scheduledAt <= now ? post.scheduledAt : post.createdAt;
}
