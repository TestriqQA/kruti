import path from "path";
import sharp from "sharp";
import type { Worker } from "tesseract.js";

/**
 * OCR for verifying model-drawn images (server-only).
 *
 * tesseract.js runs Tesseract as WebAssembly in a worker thread - no native
 * binary, no external service, no per-call cost. What it does cost is CPU and
 * memory: a worker holds ~100MB and a recognise pins a core for ~0.5-1s. So:
 *
 *   - ONE worker per process, created lazily on the first call (a module-level
 *     promise, so concurrent first callers share one init) and recreated only
 *     if it crashes or hangs. Routes that never OCR never pay for it.
 *   - At most MAX_OCR_CONCURRENT recognitions at a time process-wide (default
 *     1, env OCR_CONCURRENCY). One worker runs one job at a time anyway; the
 *     semaphore keeps extra callers from queueing inside tesseract, where a
 *     timeout could not reach them.
 *   - Input is downscaled to <=1024px grayscale and contrast-normalised first.
 *     A 4K model image OCRs no better than a 1K one for headline-sized type,
 *     and 16x fewer pixels is most of the speed. Small type does need more, so
 *     the verifier can ask for a larger `maxSide` when the fast read misses words.
 *   - A hard timeout (default 3s, INCLUDING the wait for a slot). Past it the
 *     caller gets null and the verifier reports "skipped" - OCR is a check,
 *     never the reason a generation runs out of time.
 *
 * Language data comes from the npm package @tesseract.js-data/eng, read from
 * disk. Without an explicit langPath tesseract.js downloads it from a CDN on
 * every cold start, which is slow, a runtime dependency on a third party, and
 * fails outright on a box without egress. next.config.mjs and the Dockerfile
 * pin these files into the deploy bundle.
 */

const DEFAULT_TIMEOUT_MS = 3000;
/** Longest side handed to Tesseract unless the caller asks for more. */
const OCR_MAX_SIDE = 1024;
/** Grey level above which a pixel counts as white lettering (see whiteTextOnly). */
const WHITE_TEXT_LEVEL = 225;
/**
 * A worker that has not started by now never will. A core file missing from the
 * deploy throws inside the worker thread, and tesseract.js then leaves
 * createWorker pending forever - so without this every image waited out its
 * whole OCR budget and nothing named the cause.
 */
const INIT_TIMEOUT_MS = 10_000;
/**
 * A recognise still running after this long is treated as a hung worker: it is
 * terminated and replaced, so one bad image cannot hold the slot forever.
 */
const HUNG_JOB_MS = 15_000;
/** After a failed worker start, wait this long before trying again. */
const INIT_RETRY_COOLDOWN_MS = 60_000;

const MAX_OCR_CONCURRENT = (() => {
  const n = parseInt(process.env.OCR_CONCURRENCY ?? "", 10);
  return Number.isFinite(n) && n >= 1 ? Math.min(n, 4) : 1;
})();

/**
 * LSTM-only "best_int" data (~3MB): what OEM.LSTM_ONLY needs and a third the
 * size of the legacy+LSTM set. Resolved from cwd, not require.resolve, for the
 * same reason as the fonts (lib/og-fonts.ts): the bundler rewrites module
 * resolution, but node_modules always sits at the app root - locally, on
 * Vercel (/var/task) and in the Docker runner (/app).
 */
function langPath(): string {
  return path.join(process.cwd(), "node_modules", "@tesseract.js-data", "eng", "4.0.0_best_int");
}

// ─── Worker lifecycle ────────────────────────────────────────────────────────

let workerPromise: Promise<Worker> | null = null;
let lastInitFailure = 0;

function getWorker(): Promise<Worker> | null {
  if (workerPromise) return workerPromise;
  if (Date.now() - lastInitFailure < INIT_RETRY_COOLDOWN_MS) return null;

  const created = (async () => {
    // Imported here, not at module top, so loading the verifier costs nothing
    // until an image actually needs reading.
    const { createWorker, OEM, PSM } = await import("tesseract.js");
    const starting = createWorker("eng", OEM.LSTM_ONLY, {
      langPath: langPath(),
      gzip: true,
      // Never write a cache copy of the traineddata: it would land in cwd,
      // which is read-only on Vercel and in the container.
      cacheMethod: "none",
      // A worker-thread error is a dead worker. Drop it so the next call
      // starts a fresh one instead of awaiting a corpse.
      errorHandler: (err: unknown) => {
        console.error("[ocr] worker error:", err instanceof Error ? err.message : err);
        discardWorker(created);
      },
    });
    let initTimer: ReturnType<typeof setTimeout> | undefined;
    const worker = await Promise.race([
      starting,
      new Promise<never>((_, reject) => {
        initTimer = setTimeout(
          () => reject(new Error(`not ready after ${INIT_TIMEOUT_MS}ms (is a tesseract.js-core file missing from the deploy?)`)),
          INIT_TIMEOUT_MS
        );
      }),
    ])
      .catch((err) => {
        // If it does come up late, nobody holds it any more.
        starting.then((w) => w.terminate()).catch(() => {});
        throw err;
      })
      .finally(() => clearTimeout(initTimer));
    // Automatic page segmentation. SPARSE_TEXT looked right for scattered
    // labels, but measured on a live 4K Gemini image it dropped a whole row of
    // accent chips ("Automate API first") that AUTO read cleanly - and AUTO was
    // faster (285ms vs 358ms at 1024px). The verifier's further passes cover
    // what this misses.
    await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO });
    return worker;
  })();

  workerPromise = created;
  created.catch((err) => {
    console.error("[ocr] worker failed to start:", err instanceof Error ? err.message : err);
    lastInitFailure = Date.now();
    if (workerPromise === created) workerPromise = null;
  });
  return created;
}

/** Forget a worker (only if it is still the current one) and terminate it. */
function discardWorker(p: Promise<Worker>): void {
  if (workerPromise === p) workerPromise = null;
  p.then((w) => w.terminate()).catch(() => {});
}

/**
 * Start the worker ahead of the first image, so the cold start (~1s: wasm
 * compile + traineddata) is not spent inside a request's OCR budget. Safe to
 * call any number of times; a no-op once the worker exists.
 */
export function warmUpOcr(): void {
  getWorker()?.catch(() => {});
}

// ─── Semaphore ───────────────────────────────────────────────────────────────

let active = 0;
const waiters: Array<() => void> = [];

/** Resolves true with a slot held, or false if `deadline` passes first. */
function acquire(deadline: number): Promise<boolean> {
  if (active < MAX_OCR_CONCURRENT) {
    active++;
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    const grant = () => {
      clearTimeout(timer);
      active++;
      resolve(true);
    };
    const timer = setTimeout(() => {
      const i = waiters.indexOf(grant);
      if (i >= 0) waiters.splice(i, 1);
      resolve(false);
    }, Math.max(0, deadline - Date.now()));
    waiters.push(grant);
  });
}

function release(): void {
  active--;
  const next = waiters.shift();
  if (next) next();
}

// ─── Public API ──────────────────────────────────────────────────────────────

/**
 * The text Tesseract reads in an image, or null when it could not be read in
 * time (busy, timed out, worker unavailable). Null means "unknown", never "no
 * text" - an image with no text returns "".
 */
export interface OcrWord {
  text: string;
  /** Tesseract's 0-100 confidence; low values are usually texture, not lettering. */
  confidence: number;
}

export interface OcrResult {
  text: string;
  /** Every word with its confidence - lets the verifier tell real extra lettering from noise. */
  words: OcrWord[];
}

export async function recognizeText(
  buffer: Buffer,
  opts: { timeoutMs?: number; whiteTextOnly?: boolean; maxSide?: number } = {}
): Promise<OcrResult | null> {
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const deadline = Date.now() + timeoutMs;
  const maxSide = opts.maxSide ?? OCR_MAX_SIDE;

  if (!(await acquire(deadline))) return null;
  // Resolved AFTER the slot is ours, not before: a caller can wait in the
  // queue for seconds, and a worker captured before the wait may have been
  // discarded meanwhile (hung-job reaper, worker error) - this job would then
  // recognise on a terminated worker and hang until the reaper fired again.
  const worker = getWorker();
  if (!worker) {
    release();
    return null;
  }

  // The slot is released when the JOB ends, not when the caller stops waiting:
  // a timed-out recognise is still burning the worker, and counting it keeps
  // the concurrency bound honest.
  const job = (async () => {
    let prep = sharp(buffer)
      .resize({ width: maxSide, height: maxSide, fit: "inside", withoutEnlargement: true })
      .grayscale();
    // White type laid over a photo loses letters where the photo behind it is
    // bright. Keeping only near-white pixels drops the photo and leaves the
    // words. The verifier asks for this when the first read misses some.
    prep = opts.whiteTextOnly ? prep.threshold(WHITE_TEXT_LEVEL) : prep.normalise();
    const input = await prep.png().toBuffer();
    const w = await worker;
    // Replaced while the image was being prepared (or while it started):
    // that worker is terminated or about to be, so reading on it would only
    // hang. The caller gets "unknown", the next call gets the fresh worker.
    if (workerPromise !== worker) return null;
    // A cold start can eat the whole budget; nobody is waiting for the answer
    // any more, so do not spend a core on it (the worker stays warm).
    if (Date.now() >= deadline) return null;
    const { data } = await w.recognize(input, {}, { text: true, blocks: true });
    const words: OcrWord[] = [];
    for (const block of data.blocks ?? []) {
      for (const para of block.paragraphs) {
        for (const line of para.lines) {
          for (const word of line.words) words.push({ text: word.text, confidence: word.confidence });
        }
      }
    }
    return { text: data.text ?? "", words };
  })();

  // Released exactly once: by the job settling, or by the hung-job reaper (a
  // terminated worker does not always settle its pending job).
  let released = false;
  const releaseOnce = () => {
    if (!released) {
      released = true;
      release();
    }
  };
  const hung = setTimeout(() => {
    console.error(`[ocr] recognize hung for ${HUNG_JOB_MS}ms; replacing the worker`);
    discardWorker(worker);
    releaseOnce();
  }, HUNG_JOB_MS);
  job
    .catch((err) => {
      // A rejected recognise usually means the worker died mid-job.
      console.error("[ocr] recognize failed:", err instanceof Error ? err.message : err);
      discardWorker(worker);
    })
    .finally(() => {
      clearTimeout(hung);
      releaseOnce();
    });

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), Math.max(0, deadline - Date.now()));
  });
  try {
    return await Promise.race([job.catch(() => null), timeout]);
  } finally {
    clearTimeout(timer);
  }
}
