import { isOurFile, storageKey } from "@/lib/storage";
import { parseCarouselImages, parseImageHistory } from "@/lib/image-history";

/** A carousel is at most 8 slides; anything longer is not one the app made. */
const MAX_CAROUSEL_LINKS = 12;

/**
 * Whether every media link in the body is one this post may point at: null,
 * or a file in our storage that belongs to this post. "Belongs" is its key
 * naming the post (every file the app stores for a post does) or the link
 * already being on the post - its image, carousel, PDF or image history -
 * which covers restoring files from before that naming.
 *
 * These fields are read back by crop and publish. Unchecked, a user could
 * point them at an internal address and have the server fetch it, or at
 * another user's file, which their own account deletion would then erase.
 */
export function mediaLinksAllowed(
  body: Record<string, unknown>,
  post: { id: string; imageUrl: string | null; carouselImages: string | null; documentUrl: string | null; imageHistory: string | null }
): boolean {
  const known = new Set<string>([
    ...(post.imageUrl ? [post.imageUrl] : []),
    ...(post.documentUrl ? [post.documentUrl] : []),
    ...parseCarouselImages(post.carouselImages),
    ...parseImageHistory(post.imageHistory).flat(),
  ]);
  const ok = (v: unknown) =>
    v === null ||
    (typeof v === "string" && v.length <= 2048 && isOurFile(v) && (known.has(v) || storageKey(v).includes(post.id)));
  if ("imageUrl" in body && !ok(body.imageUrl)) return false;
  if ("documentUrl" in body && !ok(body.documentUrl)) return false;
  if ("carouselImages" in body && body.carouselImages !== null) {
    if (!Array.isArray(body.carouselImages) || body.carouselImages.length > MAX_CAROUSEL_LINKS) return false;
    if (!body.carouselImages.every((v) => typeof v === "string" && ok(v))) return false;
  }
  return true;
}
