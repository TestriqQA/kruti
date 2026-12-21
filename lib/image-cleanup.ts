import { prisma } from "@/lib/prisma";
import { deleteFile, listFiles, storageKey } from "@/lib/storage";

const CLEANUP_AGE_DAYS = 7;

/**
 * Where cleanup looks. NEVER add "support/" here: ticket screenshots are
 * not post media and are kept on purpose (see lib/support.ts).
 *  - generated/  AI images, code renders, carousel slides, web crops
 *  - uploads/    images the user uploaded
 *  - documents/  PDFs replaced by a newer upload, or whose post was deleted (one
 *                still on a post is linked via documentUrl, so it stays)
 *  - cropped/    mobile crop output replaced by a later crop or generation
 */
const SWEPT_PREFIXES = ["generated/", "uploads/", "documents/", "cropped/"];

/** One run may delete up to this many files whatever share they are. */
const SWEEP_SMALL_BATCH = 10;
/** Above that, a run that would delete more than this share of the files stops. */
const SWEEP_MAX_SHARE = 0.5;
/** Links are read again before every batch of this many deletions. */
const DELETE_BATCH = 25;

export interface CleanupResult {
  deleted: number;
  errors: number;
  /** Set when the run did nothing because cleanup is not enabled here. */
  skipped?: "disabled";
  /** Set when the run stopped itself; the reason, for whoever looks. */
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
 * Why the run must not delete anything, or null when it may. The second lock, for a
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

/**
 * Every address inside a stored column: a bare URL, or JSON text of any shape
 * (Post.carouselImages, Post.imageHistory, SupportTicket.screenshots).
 *
 * Deliberately not the parse helpers in lib/image-history.ts: those answer "no
 * images" for text they cannot read, which is right for a gallery and wrong
 * here, where "no images" means "delete the files". Text that is not valid JSON
 * is searched for addresses instead.
 */
export function linkedUrls(raw: string | null | undefined): string[] {
  const text = raw?.trim();
  if (!text) return [];
  if (!/^[[{"]/.test(text)) return [text];
  try {
    const urls: string[] = [];
    const walk = (value: unknown): void => {
      if (typeof value === "string") {
        if (value) urls.push(value);
      } else if (value && typeof value === "object") {
        Object.values(value).forEach(walk);
      }
    };
    walk(JSON.parse(text));
    return urls;
  } catch {
    return text.match(/https?:\/\/[^\s"'\\,[\]{}]+/g) ?? [];
  }
}

/** The paths of every file this database still links. */
async function linkedKeys(): Promise<Set<string>> {
  const posts = await prisma.post.findMany({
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
  const tickets = await prisma.supportTicket.findMany({
    where: { screenshots: { not: null } },
    select: { screenshots: true },
  });

  const keys = new Set<string>();
  const add = (raw: string | null) => {
    // By path, not full URL: see storageKey().
    for (const url of linkedUrls(raw)) keys.add(storageKey(url));
  };
  for (const p of posts) {
    add(p.imageUrl);
    add(p.carouselImages);
    add(p.imageHistory);
    add(p.documentUrl);
  }
  for (const t of tickets) add(t.screenshots);
  return keys;
}

/**
 * Deletes stored files that are 7+ days old and that nothing links any more:
 * replaced uploads and crops, abandoned generations, files of deleted posts.
 *
 * A file a post still links is NEVER deleted, whatever the post's age or status:
 * the image, every carousel slide, the whole image history and the PDF. Cleanup
 * used to delete a post's images a week after it was published; keeping them
 * costs next to nothing, and users look back at old posts.
 *
 * It only deletes files. It never changes a row.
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

  try {
    const activeKeys = await linkedKeys();

    // List everything first and delete nothing yet: whether this run is safe can
    // only be judged from the whole picture.
    let inUse = 0;
    let listed = 0;
    const orphans: string[] = [];
    for (const prefix of SWEPT_PREFIXES) {
      let cursor: string | undefined;
      do {
        const page = await listFiles(prefix, cursor);
        for (const file of page.files) {
          listed++;
          if (activeKeys.has(storageKey(file.url))) inUse++;
          else if (file.uploadedAt < cutoff) orphans.push(file.url);
        }
        cursor = page.cursor;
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

    for (let i = 0; i < orphans.length; i += DELETE_BATCH) {
      // An open editor tab can put an old image back on its post while this
      // runs, so nothing is deleted on the strength of an earlier read.
      const linkedNow = await linkedKeys();
      for (const url of orphans.slice(i, i + DELETE_BATCH)) {
        if (linkedNow.has(storageKey(url))) continue;
        try {
          await deleteFile(url);
          deleted++;
          console.log(`[Cleanup] Deleted unlinked file: ${storageKey(url)}`);
        } catch (err) {
          console.error(`[Cleanup] Failed to delete unlinked file:`, (err as Error).message);
          errors++;
        }
      }
    }
  } catch (err) {
    console.error("[Cleanup] Stopped on an error:", (err as Error).message);
    errors++;
  }

  return { deleted, errors };
}
