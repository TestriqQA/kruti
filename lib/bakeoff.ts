/**
 * Image bake-off: the same art-directed prompt, drawn by several image models,
 * saved side by side for a blind rating. DEV ONLY - the routes that call this
 * 404 in production, and everything is written to ./bakeoff on local disk
 * (gitignored), never to Blob, so admin cost analytics stay untouched.
 *
 * Fairness rules, because a comparison that breaks them measures nothing:
 *  - ONE brief per (post, style), generated once and reused by every engine
 *    and every run. The text model's mood swings must not be scored as an
 *    image model's quality.
 *  - The prompt comes from buildArtPromptFor(), the function production uses,
 *    with the profile the editor passes - not a hand-rebuilt copy.
 *  - No silent fallback. A challenger's failure is recorded as its failure;
 *    a Gemini image in Recraft's column would be scored as Recraft's.
 *  - Every image is stored at 1080x1080 PNG with metadata stripped, so raters
 *    cannot tell the engines apart by resolution (Gemini 2K vs 1024 for the
 *    others) or by file details.
 */

import { promises as fs } from "fs";
import path from "path";
import sharp from "sharp";
import { prisma } from "@/lib/prisma";
import { getArtImageBrief } from "@/lib/image-brief";
import { getImageCategory, isImageCategoryId } from "@/lib/image-categories";
import { buildArtPromptFor, generateImageBuffer, type ImageProvider } from "@/lib/imagen";
import { imageCostUsd } from "@/lib/pricing";

export const BAKEOFF_ENGINES = ["gemini", "recraft-v4.1-flash", "z-image-turbo"] as const;
export type BakeoffEngine = (typeof BAKEOFF_ENGINES)[number];

export interface BakeoffPair {
  postId: string;
  styleId: string;
}

export interface BakeoffConfig {
  runId: string;
  createdAt: string;
  engines: BakeoffEngine[];
  runs: number;
  pairs: BakeoffPair[];
}

export interface BakeoffCell {
  pairKey: string;
  engine: BakeoffEngine;
  run: number;
  ok: boolean;
  error?: string;
  ms: number;
  usd: number;
  file?: string;
  at: string;
}

export interface BakeoffBrief {
  pairKey: string;
  postId: string;
  styleId: string;
  styleLabel: string;
  title: string;
  excerpt: string;
  headline: string;
  prompt: string;
}

/** One rater's scores. Cells are keyed `${pairKey}__${engine}__r${run}`. */
export interface BakeoffRating {
  rater: string;
  cells: Record<
    string,
    {
      graphic?: number; // 1-5: a designed graphic, not a stock photo with a headline
      text?: number; // 1-5: text correct and legible
      match?: number; // 1-5: matches the post's message
      wouldPost?: boolean;
      misspell?: boolean; // any misspelled or garbled word = hard fail
    }
  >;
  /** Keyed `${pairKey}__${engine}`: are its two runs the same picture or different? */
  variety: Record<string, "same" | "different">;
  updatedAt: string;
}

const ROOT = path.join(process.cwd(), "bakeoff");
const ID_RE = /^[a-z0-9-]{1,64}$/;
const FILE_RE = /^[A-Za-z0-9_.-]{1,200}\.png$/;
const RATER_RE = /^[A-Za-z0-9 _-]{1,40}$/;

/** Gemini is compared at the resolution production uses today. */
const GEMINI_SIZE = "2K" as const;

export const pairKeyOf = (p: BakeoffPair) => `${p.postId}__${p.styleId}`;
export const cellKeyOf = (pairKey: string, engine: string, run: number) =>
  `${pairKey}__${engine}__r${run}`;

function runDir(runId: string): string {
  if (!ID_RE.test(runId)) throw new Error("Bad run id");
  return path.join(ROOT, runId);
}

async function readJson<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse(await fs.readFile(file, "utf8")) as T;
  } catch {
    return null;
  }
}

async function writeJson(file: string, data: unknown): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(data, null, 2), "utf8");
}

/** Run ids, newest first, plus any preset configs saved as ./bakeoff/*.json. */
export async function listBakeoff(): Promise<{
  runs: string[];
  presets: { name: string; config: unknown }[];
}> {
  await fs.mkdir(ROOT, { recursive: true });
  const entries = await fs.readdir(ROOT, { withFileTypes: true });
  const runs = entries
    .filter((e) => e.isDirectory() && ID_RE.test(e.name))
    .map((e) => e.name)
    .sort()
    .reverse();
  const presets = [];
  for (const e of entries) {
    if (e.isFile() && e.name.endsWith(".json")) {
      presets.push({ name: e.name, config: await readJson(path.join(ROOT, e.name)) });
    }
  }
  return { runs, presets };
}

/**
 * Create a run. Every pair must be a post the caller owns and a real style id -
 * this tool shows post text and sends it to third-party image APIs, so it is
 * scoped to the caller's own posts exactly like /api/dev/art-prompt.
 */
export async function createRun(
  userId: string,
  input: { engines?: string[]; runs?: number; pairs?: BakeoffPair[] }
): Promise<BakeoffConfig> {
  const engines = (input.engines ?? [...BAKEOFF_ENGINES]).filter((e): e is BakeoffEngine =>
    (BAKEOFF_ENGINES as readonly string[]).includes(e)
  );
  if (engines.length === 0) throw new Error("Pick at least one engine.");
  const runs = Math.min(Math.max(Math.round(Number(input.runs) || 2), 1), 3);

  const pairs = (input.pairs ?? []).filter(
    (p) => p && typeof p.postId === "string" && isImageCategoryId(p.styleId)
  );
  if (pairs.length === 0) throw new Error("No valid {postId, styleId} pairs.");
  if (pairs.length > 60) throw new Error("At most 60 pairs per run.");

  const ids = Array.from(new Set(pairs.map((p) => p.postId)));
  const owned = await prisma.post.count({ where: { id: { in: ids }, plan: { userId } } });
  if (owned !== ids.length) throw new Error("Every post must be one of yours.");

  const now = new Date();
  const runId = `r${now.toISOString().slice(0, 16).replace(/[-:T]/g, "")}`.toLowerCase();
  const config: BakeoffConfig = {
    runId,
    createdAt: now.toISOString(),
    engines,
    runs,
    pairs: pairs.map((p) => ({ postId: p.postId, styleId: p.styleId })),
  };
  await writeJson(path.join(runDir(runId), "config.json"), config);

  // Blind letters per pair, shuffled once and stored, so every rater and every
  // reload sees the same mapping - and nobody sees it until results.
  const blind: Record<string, Record<string, BakeoffEngine>> = {};
  for (const p of config.pairs) {
    const shuffled = [...engines].sort(() => Math.random() - 0.5);
    blind[pairKeyOf(p)] = Object.fromEntries(shuffled.map((e, i) => [String.fromCharCode(65 + i), e]));
  }
  await writeJson(path.join(runDir(runId), "blind.json"), blind);
  return config;
}

export async function getRunState(runId: string) {
  const dir = runDir(runId);
  const config = await readJson<BakeoffConfig>(path.join(dir, "config.json"));
  if (!config) return null;
  const blind = (await readJson<Record<string, Record<string, BakeoffEngine>>>(path.join(dir, "blind.json"))) ?? {};

  // Latest record per cell wins, so a retried failure replaces the old line.
  const cells: Record<string, BakeoffCell> = {};
  const log = await fs.readFile(path.join(dir, "cells.jsonl"), "utf8").catch(() => "");
  for (const line of log.split("\n")) {
    if (!line.trim()) continue;
    try {
      const c = JSON.parse(line) as BakeoffCell;
      cells[cellKeyOf(c.pairKey, c.engine, c.run)] = c;
    } catch {
      /* a torn last line from an interrupted write */
    }
  }

  const briefs: Record<string, BakeoffBrief> = {};
  for (const p of config.pairs) {
    const b = await readJson<BakeoffBrief>(path.join(dir, "briefs", `${pairKeyOf(p)}.json`));
    if (b) briefs[b.pairKey] = b;
  }

  const ratings: BakeoffRating[] = [];
  const ratingDir = path.join(dir, "ratings");
  for (const f of await fs.readdir(ratingDir).catch(() => [] as string[])) {
    const r = await readJson<BakeoffRating>(path.join(ratingDir, f));
    if (r) ratings.push(r);
  }

  return { config, blind, cells, briefs, ratings };
}

/** In-flight briefs, so parallel cells of one pair share a single text call. */
const briefJobs = new Map<string, Promise<BakeoffBrief>>();

async function ensureBrief(runId: string, userId: string, pair: BakeoffPair): Promise<BakeoffBrief> {
  const key = `${runId}/${pairKeyOf(pair)}`;
  const file = path.join(runDir(runId), "briefs", `${pairKeyOf(pair)}.json`);
  const cached = await readJson<BakeoffBrief>(file);
  if (cached) return cached;

  let job = briefJobs.get(key);
  if (!job) {
    job = (async () => {
      const post = await prisma.post.findFirst({
        where: { id: pair.postId, plan: { userId } },
        select: {
          id: true,
          title: true,
          body: true,
          postType: true,
          plan: {
            select: {
              user: {
                select: {
                  name: true,
                  headline: true,
                  summary: true,
                  industry: true,
                  positioning: true,
                  contentStyles: true,
                  targetAudience: true,
                },
              },
            },
          },
        },
      });
      if (!post) throw new Error("Post not found.");
      const u = post.plan.user;
      const category = getImageCategory(pair.styleId);

      // The same profile the editor passes (lib/generation/single-image.ts).
      const brief = await getArtImageBrief(
        { title: post.title, body: post.body, postType: post.postType },
        category,
        {
          positioning: u.positioning,
          contentStyles: u.contentStyles,
          industry: u.industry || "business",
          name: u.name,
          headline: u.headline,
          summary: u.summary,
          targetAudience: u.targetAudience,
        }
      );
      // Production refuses a degraded brief; so does the bake-off, or every
      // engine gets judged on a picture of the post's title alone.
      if (brief.degraded) throw new Error("Text model unavailable - brief degraded.");

      // Offset 1: what the editor's first image gets (0 is the carousel's).
      const { prompt } = buildArtPromptFor(brief, post.id, category, { themeOffset: 1 });
      const out: BakeoffBrief = {
        pairKey: pairKeyOf(pair),
        postId: post.id,
        styleId: category.id,
        styleLabel: category.label,
        title: post.title,
        excerpt: post.body.slice(0, 600),
        headline: brief.headline ?? "",
        prompt,
      };
      await writeJson(file, out);
      return out;
    })().finally(() => briefJobs.delete(key));
    briefJobs.set(key, job);
  }
  return job;
}

function costOf(engine: BakeoffEngine): number {
  return engine === "gemini" ? imageCostUsd(GEMINI_SIZE, "gemini") : imageCostUsd("1K", engine);
}

/**
 * Draw one cell. Idempotent: a cell that already succeeded is returned as is,
 * so re-running a half-finished run only spends on what is missing.
 */
export async function runCell(
  runId: string,
  userId: string,
  pairKey: string,
  engine: BakeoffEngine,
  run: number
): Promise<BakeoffCell> {
  const state = await getRunState(runId);
  if (!state) throw new Error("Run not found.");
  const pair = state.config.pairs.find((p) => pairKeyOf(p) === pairKey);
  if (!pair || !state.config.engines.includes(engine) || run < 1 || run > state.config.runs) {
    throw new Error("Cell is not part of this run.");
  }
  const existing = state.cells[cellKeyOf(pairKey, engine, run)];
  if (existing?.ok) return existing;

  const started = Date.now();
  let cell: BakeoffCell;
  try {
    const brief = await ensureBrief(runId, userId, pair);
    const t0 = Date.now();
    let ownError = "";
    const result = await generateImageBuffer(brief.prompt, GEMINI_SIZE, {
      onError: (m) => (ownError = m),
      // What the art path asks Recraft for; ignored by the other engines.
      style: "digital_illustration",
      provider: engine as ImageProvider,
      fallback: false,
    });
    const ms = Date.now() - t0;
    if (!result) {
      cell = {
        pairKey,
        engine,
        run,
        ok: false,
        error: ownError || "No image returned.",
        ms,
        // A failed call is assumed free; Gemini and Recraft do not bill errors.
        usd: 0,
        at: new Date().toISOString(),
      };
    } else {
      const file = `${cellKeyOf(pairKey, engine, run)}.png`;
      const normalized = await sharp(result.buffer)
        .resize(1080, 1080, { fit: "cover" })
        .png()
        .toBuffer();
      await fs.mkdir(path.join(runDir(runId), "img"), { recursive: true });
      await fs.writeFile(path.join(runDir(runId), "img", file), normalized);
      cell = { pairKey, engine, run, ok: true, ms, usd: costOf(engine), file, at: new Date().toISOString() };
    }
  } catch (err) {
    cell = {
      pairKey,
      engine,
      run,
      ok: false,
      error: (err as Error).message,
      ms: Date.now() - started,
      usd: 0,
      at: new Date().toISOString(),
    };
  }
  await fs.appendFile(path.join(runDir(runId), "cells.jsonl"), JSON.stringify(cell) + "\n", "utf8");
  return cell;
}

export async function saveRating(runId: string, rating: BakeoffRating): Promise<void> {
  const rater = String(rating.rater ?? "").trim();
  if (!RATER_RE.test(rater)) throw new Error("Rater name: letters, digits, spaces only.");
  const safe = rater.toLowerCase().replace(/\s+/g, "-");
  await writeJson(path.join(runDir(runId), "ratings", `${safe}.json`), {
    rater,
    cells: rating.cells ?? {},
    variety: rating.variety ?? {},
    updatedAt: new Date().toISOString(),
  });
}

export async function readImage(runId: string, file: string): Promise<Buffer | null> {
  if (!FILE_RE.test(file)) return null;
  return fs.readFile(path.join(runDir(runId), "img", file)).catch(() => null);
}
