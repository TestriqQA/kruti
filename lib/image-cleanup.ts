import { del, list } from "@vercel/blob";
import { prisma } from "@/lib/prisma";
import { parseCarouselImages, parseImageHistory } from "@/lib/image-history";

const CLEANUP_AGE_DAYS = 7;

type PostImageFields = {
  imageUrl: string | null;
  carouselImages: string | null;
  imageHistory: string | null;
  documentUrl?: string | null;
};

/**
 * Every blob URL a post still points at: the main image, every carousel slide,
 * every past generation in imageHistory, and the uploaded PDF. The orphan pass
 * keeps all of these - keeping only imageUrl used to delete carousel slides
 * 2..N and the whole restore history of drafts a week after they were made.
 */
function referencedUrls(post: PostImageFields): string[] {
  const urls: string[] = [];
  if (post.imageUrl) urls.push(post.imageUrl);
  urls.push(...parseCarouselImages(post.carouselImages));
  for (const group of parseImageHistory(post.imageHistory)) urls.push(...group);
  if (post.documentUrl) urls.push(post.documentUrl);
  return urls;
}

/**
 * Deletes Vercel Blob images for posts that were published 7+ days ago - the
 * main image, the carousel slides and the image history - and clears imageUrl
 * (the LinkedIn link is preserved via linkedinPostId). Also cleans up orphaned
 * blob files that no post references any more.
 */
export async function cleanupOldImages(): Promise<{ deleted: number; errors: number }> {
  let deleted = 0;
  let errors = 0;

  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - CLEANUP_AGE_DAYS);

  // Published posts older than the cutoff that still hold their image.
  // imageUrl is the "not cleaned yet" marker: it is cleared below, so a post is
  // picked up once, not every night.
  const postsToClean = await prisma.post.findMany({
    where: {
      postedToLinkedIn: true,
      imageUrl: { not: null },
      updatedAt: { lt: cutoff },
    },
    select: {
      id: true,
      imageUrl: true,
      carouselImages: true,
      imageHistory: true,
    },
  });

  for (const post of postsToClean) {
    // documentUrl is deliberately not part of this pass (the PDF stays)
    const urls = Array.from(new Set(referencedUrls(post)));

    for (const url of urls) {
      try {
        await del(url);
        console.log(`[Cleanup] Deleted blob: ${url}`);
      } catch (err) {
        console.error(`[Cleanup] Failed to delete blob for post ${post.id}:`, (err as Error).message);
        errors++;
      }
    }

    // Clear imageUrl (keep linkedinPostId). carouselImages and imageHistory
    // keep their URLs on purpose: there is no image event table, and admin
    // usage analytics (lib/usage-analytics.ts) counts images and cost from
    // those URLs and the timestamps in their filenames.
    try {
      await prisma.post.update({
        where: { id: post.id },
        data: { imageUrl: null },
      });
      deleted++;
    } catch (err) {
      console.error(`[Cleanup] Failed to update post ${post.id}:`, (err as Error).message);
      errors++;
    }
  }

  // Clean up orphaned blobs - blobs under the post-media prefixes that no post
  // references. NEVER add "support/" here: ticket screenshots are not post
  // media and are kept on purpose (see lib/support.ts).
  try {
    const activePosts = await prisma.post.findMany({
      where: {
        OR: [
          { imageUrl: { not: null } },
          { carouselImages: { not: null } },
          { imageHistory: { not: null } },
          { documentUrl: { not: null } },
        ],
      },
      select: { imageUrl: true, carouselImages: true, imageHistory: true, documentUrl: true },
    });
    const activeUrls = new Set<string>();
    for (const p of activePosts) {
      for (const url of referencedUrls(p)) activeUrls.add(url);
    }

    // Helper to clean blobs under a prefix
    const cleanPrefix = async (prefix: string) => {
      let hasMore = true;
      let cursor: string | undefined;
      while (hasMore) {
        const listing = await list({ prefix, cursor });
        for (const blob of listing.blobs) {
          if (activeUrls.has(blob.url)) continue;
          if (blob.uploadedAt < cutoff) {
            try {
              await del(blob.url);
              deleted++;
              console.log(`[Cleanup] Deleted orphaned blob: ${blob.pathname}`);
            } catch (err) {
              console.error(`[Cleanup] Failed to delete orphaned blob:`, (err as Error).message);
              errors++;
            }
          }
        }
        hasMore = listing.hasMore;
        cursor = listing.cursor;
      }
    };

    // Clean up orphaned generated images
    await cleanPrefix("generated/");
    // Clean up orphaned uploads
    await cleanPrefix("uploads/");
    // PDFs that were replaced by a newer upload, or whose post was deleted.
    // A PDF still on a post is in activeUrls via documentUrl, so it stays.
    await cleanPrefix("documents/");
    // Mobile crop output (app/api/mobile/posts/[id]/crop-image) that was
    // replaced by a later crop or generation.
    await cleanPrefix("cropped/");
  } catch (err) {
    console.error("[Cleanup] Error cleaning orphaned blobs:", (err as Error).message);
    errors++;
  }

  return { deleted, errors };
}
