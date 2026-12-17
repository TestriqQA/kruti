import { del, list } from "@vercel/blob";
import { prisma } from "@/lib/prisma";
import { parseCarouselImages, parseImageHistory } from "@/lib/image-history";

const CLEANUP_AGE_DAYS = 7;

/**
 * Where the orphan pass looks. NEVER add "support/" here: ticket screenshots are
 * not post media and are kept on purpose (see lib/support.ts).
 *  - generated/  AI images, code renders, carousel slides, web crops
 *  - uploads/    images the user uploaded
 *  - documents/  PDFs replaced by a newer upload, or whose post was deleted (one
 *                still on a post is linked via documentUrl, so it stays)
 *  - cropped/    mobile crop output replaced by a later crop or generation
 */
const SWEPT_PREFIXES = ["generated/", "uploads/", "documents/", "cropped/"];

/** The orphan pass may delete up to this many files whatever share they are. */
const SWEEP_SMALL_BATCH = 10;
/** Above that, a run that would delete more than this share of the files stops. */
const SWEEP_MAX_SHARE = 0.5;

export interface CleanupResult {
  deleted: number;
  errors: number;
  /** Set when the run did nothing because cleanup is not enabled here. */
  skipped?: "disabled";
  /** Set when the orphan pass stopped itself; the reason, for whoever looks. */
  refused?: string;
}

/**
 * Cleanup is OFF unless this deployment says otherwise.
 *
 * "No post links this file" is judged from ONE database, but the file store can
 * be shared: the live site and local development used the same Blob store with
 * separate databases, so each side's cleanup saw the other side's images as
 * unused and deleted them after 7 days. Only the deployment that owns the live
 * database may set this. NODE_ENV cannot stand in for it - `next start`, a local
 * Docker run and every Vercel preview are all "production".
 */
export function isImageCleanupEnabled(): boolean {
  return process.env.IMAGE_CLEANUP_ENABLED === "true";
}

/**
 * A stored file's path without its host: "generated/post-<id>-<epoch>.jpg".
 *
 * Links are matched by path, not by full URL, so a file stays protected when the
 * link in the database and the listed file are on different hosts - which is what
 * a move to another file store looks like from here.
 */
export function storageKey(url: string): string {
  try {
    const path = new URL(url, "https://local.invalid").pathname.replace(/^\/+/, "");
    return decodeURIComponent(path);
  } catch {
    return url;
  }
}

/**
 * Why the orphan pass must not run, or null when it may. The second lock, for a
 * deployment that has cleanup enabled but points at the wrong database or store:
 * there almost every file looks unused. Refusing costs some storage; deleting
 * cannot be undone.
 *
 * A refusal repeats every night, because the files stay. `approved` is the way
 * out once someone has checked the environment: the number of files that may go
 * (IMAGE_CLEANUP_APPROVED_COUNT). A count rather than an on/off switch, so one
 * left behind in .env still stops a run that wants far more than was checked.
 */
export function sweepRefusal(
  n: { listed: number; inUse: number; orphans: number },
  approved = 0
): string | null {
  if (n.orphans === 0 || n.orphans <= approved) return null;
  if (n.inUse === 0) return `none of the ${n.listed} stored files is linked from this database`;
  if (n.orphans > SWEEP_SMALL_BATCH && n.orphans > n.listed * SWEEP_MAX_SHARE) {
    return `that is more than half of the ${n.listed} stored files`;
  }
  return null;
}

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
 *
 * Every caller (cron route, /api/scheduler, the admin route) comes through here,
 * so this is where the IMAGE_CLEANUP_ENABLED lock lives.
 */
export async function cleanupOldImages(): Promise<CleanupResult> {
  if (!isImageCleanupEnabled()) {
    console.warn('[Cleanup] Skipped: IMAGE_CLEANUP_ENABLED is not "true" on this deployment.');
    return { deleted: 0, errors: 0, skipped: "disabled" };
  }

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
  // references (SWEPT_PREFIXES).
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
    const activeKeys = new Set<string>();
    for (const p of activePosts) {
      for (const url of referencedUrls(p)) activeKeys.add(storageKey(url));
    }

    // List everything first and delete nothing yet: whether this run is safe can
    // only be judged from the whole picture.
    let inUse = 0;
    let listed = 0;
    const orphans: { url: string; pathname: string }[] = [];
    for (const prefix of SWEPT_PREFIXES) {
      let cursor: string | undefined;
      do {
        const listing = await list({ prefix, cursor });
        for (const blob of listing.blobs) {
          listed++;
          if (activeKeys.has(storageKey(blob.url))) inUse++;
          else if (blob.uploadedAt < cutoff) orphans.push(blob);
        }
        cursor = listing.hasMore ? listing.cursor : undefined;
      } while (cursor);
    }

    const refusal = sweepRefusal(
      { listed, inUse, orphans: orphans.length },
      Number(process.env.IMAGE_CLEANUP_APPROVED_COUNT) || 0
    );
    if (refusal) {
      console.error(
        `[Cleanup] REFUSED to delete ${orphans.length} unlinked file(s): ${refusal}. ` +
          `Check that DATABASE_URL and the file store belong to the same environment.`
      );
      return { deleted, errors: errors + 1, refused: refusal };
    }

    for (const blob of orphans) {
      try {
        await del(blob.url);
        deleted++;
        console.log(`[Cleanup] Deleted orphaned blob: ${blob.pathname}`);
      } catch (err) {
        console.error(`[Cleanup] Failed to delete orphaned blob:`, (err as Error).message);
        errors++;
      }
    }
  } catch (err) {
    console.error("[Cleanup] Error cleaning orphaned blobs:", (err as Error).message);
    errors++;
  }

  return { deleted, errors };
}
