// docker/storage-migrate.mjs
//
// Moves the files this database links from Vercel Blob to S3, then points the
// links at the copies. Run by hand, once, after new files already go to S3
// (STORAGE_PROVIDER=s3). The steps and their order: DEPLOY.md, "File storage".
//
//   node docker/storage-migrate.mjs status
//   node docker/storage-migrate.mjs copy  --out DIR [--apply]
//   node docker/storage-migrate.mjs links --out DIR [--apply]
//   node docker/storage-migrate.mjs undo-links --out DIR [--apply]
//
// Without --apply nothing is written anywhere except reports in DIR.
//
// Nothing here deletes a file from either store. `links` changes only the host
// part of an address: a copied file keeps its path and name, because admin
// analytics reads dates and costs out of the name.
//
// DIR keeps what is needed to go back, so it must outlive the container (mount a
// host folder) and stay on the box - it lists file addresses, which are public to
// anyone who has them:
//   manifest.json      every file copied, with its checksum
//   links.json         every address `links` rewrote - what undo-links reads
//   rows-<time>.json   the rows exactly as they were, for repairing one by hand

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

const require = createRequire(import.meta.url);

// Every column that holds file addresses. `links` refuses to finish if an old
// address is left in any of them.
const COLUMNS = [
  ["Post", "imageUrl"],
  ["Post", "carouselImages"],
  ["Post", "imageHistory"],
  ["Post", "documentUrl"],
  ["SupportTicket", "screenshots"],
];
const TABLES = ["Post", "SupportTicket"];

// Keep in step with CACHE_CONTROL in lib/storage.ts.
const CACHE_CONTROL = "public, max-age=31536000, s-maxage=300";
const PARALLEL = 4;

const say = (msg = "") => console.log(msg);
class Stop extends Error {}

// ─── Arguments and settings ──────────────────────────────────────────────────

const [command, ...rest] = process.argv.slice(2);
let apply = false;
let outDir = null;
for (let i = 0; i < rest.length; i++) {
  if (rest[i] === "--apply") apply = true;
  else if (rest[i] === "--out" && rest[i + 1] && !rest[i + 1].startsWith("--")) outDir = rest[++i];
  else usage(`unknown argument "${rest[i]}"`);
}
const COMMANDS = { status, copy, links, "undo-links": undoLinks };
if (!Object.hasOwn(COMMANDS, command ?? "")) usage(`unknown command "${command ?? ""}"`);
if (command !== "status" && !outDir) usage(`${command} needs --out DIR`);

function usage(problem) {
  console.error(`storage-migrate: ${problem}`);
  console.error("usage: storage-migrate.mjs status | copy | links | undo-links  --out DIR [--apply]");
  process.exit(2);
}

function die(message) {
  console.error(`STOPPED: ${message}`);
  process.exit(1);
}

function env(name) {
  const value = process.env[name]?.trim();
  return value || die(`${name} is not set`);
}

const token = env("BLOB_READ_WRITE_TOKEN");
const NEW_BASE = env("S3_PUBLIC_BASE_URL").replace(/\/+$/, "");
if (!/^https:\/\/[^/]+$/.test(NEW_BASE)) die("S3_PUBLIC_BASE_URL must look like https://media.kruti.io");
const BUCKET = env("S3_BUCKET");
const storeId = token.split("_")[3];
if (!storeId) die("BLOB_READ_WRITE_TOKEN does not look like a Blob token");
const OLD_BASE = `https://${storeId.toLowerCase()}.public.blob.vercel-storage.com`;

function keysIfAny() {
  const id = process.env.S3_ACCESS_KEY_ID?.trim();
  const secret = process.env.S3_SECRET_ACCESS_KEY?.trim();
  if (!id !== !secret) die("set both S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY, or neither (IAM role)");
  return id ? { credentials: { accessKeyId: id, secretAccessKey: secret } } : {};
}

const { PrismaClient } = require("@prisma/client");
const { S3Client, PutObjectCommand, GetObjectCommand, HeadObjectCommand } =
  require("@aws-sdk/client-s3");
const prisma = new PrismaClient();
const s3 = new S3Client({
  region: env("S3_REGION"),
  // Same rule as lib/storage.ts: no keys on the box, the IAM role gives access.
  ...keysIfAny(),
  // Without throwOnRequestTimeout the SDK only logs a warning and keeps waiting.
  requestHandler: { connectionTimeout: 5_000, requestTimeout: 120_000, throwOnRequestTimeout: true },
});

// ─── Shared helpers ──────────────────────────────────────────────────────────

const path = (name) => join(outDir, name);
const readJson = (name, fallback) =>
  existsSync(path(name)) ? JSON.parse(readFileSync(path(name), "utf8")) : fallback;
/** Write-then-rename, so an interrupted run cannot leave half a file behind. */
function writeJson(name, value) {
  mkdirSync(outDir, { recursive: true });
  writeFileSync(path(`${name}.tmp`), JSON.stringify(value, null, 1));
  renameSync(path(`${name}.tmp`), path(name));
}

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
const mb = (bytes) => `${(bytes / 1048576).toFixed(1)} MB`;

/** "https://<host>/generated/a.jpg" -> "generated/a.jpg", the S3 key. */
const keyOf = (url) => decodeURIComponent(new URL(url).pathname.slice(1));
const toNew = (url) => NEW_BASE + url.slice(OLD_BASE.length);

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Addresses on `base` inside a column value, which is a bare URL or JSON text. */
const urlsIn = (text, base) =>
  String(text ?? "").match(new RegExp(`${escapeRe(base)}/[^"\\\\\\s,\\]]+`, "g")) ?? [];

async function inParallel(items, work) {
  const queue = items.slice();
  await Promise.all(
    Array.from({ length: PARALLEL }, async () => {
      for (let item = queue.shift(); item !== undefined; item = queue.shift()) await work(item);
    })
  );
}

/** Addresses on `base` in each column, duplicates included. */
async function linksByColumn(db, base) {
  const found = {};
  for (const [table, column] of COLUMNS) {
    const rows = await db.$queryRawUnsafe(
      `SELECT "${column}" AS v FROM "${table}" WHERE position($1 in "${column}") > 0`,
      `${base}/`
    );
    found[`${table}.${column}`] = rows.flatMap((r) => urlsIn(r.v, base));
  }
  return found;
}

const flat = (found) => Object.values(found).flat();

async function listBlobFiles() {
  const files = new Map();
  let cursor;
  do {
    const query = new URLSearchParams({ limit: "1000", ...(cursor ? { cursor } : {}) });
    const res = await fetch(`https://blob.vercel-storage.com/?${query}`, {
      headers: { authorization: `Bearer ${token}`, "x-api-version": "7" },
    });
    if (!res.ok) throw new Stop(`Vercel Blob did not list its files (HTTP ${res.status})`);
    const page = await res.json();
    for (const b of page.blobs) files.set(b.url, b.size);
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return files;
}

/** Size and checksum of an S3 object, or null when there is none. */
async function s3Info(key) {
  try {
    const head = await s3.send(new HeadObjectCommand({ Bucket: BUCKET, Key: key }));
    return { size: head.ContentLength, sha256: head.Metadata?.sha256 };
  } catch (err) {
    if (err?.$metadata?.httpStatusCode === 404) return null;
    throw err;
  }
}

/** Files this database links that still exist in Blob: what has to be in S3. */
async function filesToCopy() {
  const linked = new Set(flat(await linksByColumn(prisma, OLD_BASE)));
  const stored = await listBlobFiles();
  const files = [...linked].filter((url) => stored.has(url)).map((url) => ({ url, size: stored.get(url) }));
  return { linked, files, gone: linked.size - files.length, unlinked: stored.size - files.length };
}

// ─── status ──────────────────────────────────────────────────────────────────

async function status() {
  const before = await linksByColumn(prisma, OLD_BASE);
  const after = await linksByColumn(prisma, NEW_BASE);
  say("Links in the database (Blob / S3):");
  for (const name of Object.keys(before)) {
    say(`  ${name.padEnd(28)} ${String(before[name].length).padStart(5)} / ${after[name].length}`);
  }
  const { files, gone, unlinked } = await filesToCopy();
  say(`Blob files still linked by a Blob address: ${files.length} (${mb(files.reduce((n, f) => n + f.size, 0))})`);
  say(`Blob addresses whose file is already gone: ${gone}`);
  say(`Blob files no Blob address here links:     ${unlinked}`);
}

// ─── copy ────────────────────────────────────────────────────────────────────

async function copy() {
  const { files, gone } = await filesToCopy();
  say(`${files.length} linked file(s), ${mb(files.reduce((n, f) => n + f.size, 0))}. Already gone from Blob: ${gone}.`);
  const folders = {};
  for (const f of files) {
    const folder = keyOf(f.url).split("/")[0];
    folders[folder] = (folders[folder] ?? 0) + 1;
  }
  for (const [folder, n] of Object.entries(folders)) say(`  ${folder}/  ${n}`);
  if (!apply) return say("Dry run: nothing was copied. Add --apply to copy.");

  const manifest = new Map(readJson("manifest.json", []).map((m) => [m.from, m]));
  const failed = [];
  let copied = 0;
  let already = 0;

  await inParallel(files, async ({ url, size }) => {
    const key = keyOf(url);
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Blob answered HTTP ${res.status}`);
      const body = Buffer.from(await res.arrayBuffer());
      if (body.length !== size) throw new Error(`downloaded ${body.length} of ${size} bytes`);
      const sum = sha256(body);
      const contentType = res.headers.get("content-type") ?? "application/octet-stream";

      const existing = await s3Info(key);
      if (existing && (existing.size !== size || existing.sha256 !== sum)) {
        throw new Error("S3 already has a different file under this name - not overwritten");
      }
      if (existing) already++;
      else {
        await s3.send(
          new PutObjectCommand({
            Bucket: BUCKET,
            Key: key,
            Body: body,
            ContentType: contentType,
            CacheControl: CACHE_CONTROL,
            ContentDisposition: res.headers.get("content-disposition") ?? undefined,
            Metadata: { sha256: sum },
          })
        );
        copied++;
      }
      // Read it back: the checksum of what S3 really holds, not of what was sent.
      const back = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: key }));
      if (sha256(Buffer.from(await back.Body.transformToByteArray())) !== sum) {
        throw new Error("the copy in S3 differs from the original");
      }
      if (back.ContentType !== contentType || back.CacheControl !== CACHE_CONTROL) {
        throw new Error("the copy in S3 has the wrong file type or cache setting");
      }
      manifest.set(url, { key, from: url, to: toNew(url), size, sha256: sum, contentType });
    } catch (err) {
      failed.push(`${key}: ${err.message}`);
    }
  });

  writeJson("manifest.json", [...manifest.values()]);
  say(`Copied ${copied}, already there ${already}, failed ${failed.length}.`);
  for (const f of failed) say(`  FAILED ${f}`);
  if (failed.length) throw new Stop("some files were not copied. Run copy again; do not run links yet.");
  say("Every copy was read back and matches. Next: links.");
}

// ─── links ───────────────────────────────────────────────────────────────────

/** Every file about to be pointed at S3 must open at its new public address. */
async function assertPublic(urls) {
  const bad = [];
  await inParallel(urls, async ({ to, size }) => {
    try {
      // Uncompressed: CloudFront gzips PDFs and then sends no Content-Length.
      const res = await fetch(to, { method: "HEAD", headers: { "accept-encoding": "identity" } });
      const length = Number(res.headers.get("content-length"));
      if (!res.ok || length !== size) bad.push(`${to} -> HTTP ${res.status}, ${length} of ${size} bytes`);
    } catch (err) {
      bad.push(`${to} -> ${err.cause?.code ?? err.message}`);
    }
  });
  if (bad.length) {
    for (const b of bad.slice(0, 10)) say(`  ${b}`);
    throw new Stop(`${bad.length} file(s) do not open at their new address. No link was changed.`);
  }
}

async function links() {
  const { linked: checked, files, gone } = await filesToCopy();
  const manifest = new Map(readJson("manifest.json", []).map((m) => [m.from, m]));
  const missing = files.filter((f) => !manifest.has(f.url));
  if (missing.length) {
    throw new Stop(`${missing.length} linked file(s) were not copied yet. Run copy --apply again first.`);
  }
  // The address about to be written, not the one noted while copying.
  await assertPublic(files.map((f) => ({ to: toNew(f.url), size: f.size })));
  say(`${files.length} file(s) open at ${NEW_BASE}. Links to files already gone: ${gone} (rewritten too; analytics reads their names).`);

  const before = await linksByColumn(prisma, OLD_BASE);
  for (const [name, urls] of Object.entries(before)) say(`  ${name.padEnd(28)} ${urls.length}`);
  if (flat(before).length === 0) return say("No Blob address left. Nothing to do.");
  if (!apply) return say("Dry run: no link was changed. Add --apply to change them.");
  if (process.env.STORAGE_PROVIDER?.trim().toLowerCase() !== "s3") {
    throw new Stop("new files still go to Blob (STORAGE_PROVIDER is not s3). Switch that first.");
  }

  const changed = await rewrite({
    base: OLD_BASE,
    target: NEW_BASE,
    update: (tx, table, column) =>
      tx.$executeRawUnsafe(
        `UPDATE "${table}" SET "${column}" = replace("${column}", $1, $2) WHERE position($1 in "${column}") > 0`,
        `${OLD_BASE}/`,
        `${NEW_BASE}/`
      ),
    // Runs inside the transaction, before it commits: if the list cannot be
    // saved, the links must not change, or there would be no way back.
    beforeCommit: (found) => {
      if (flat(found).some((url) => !checked.has(url))) {
        throw new Stop("a new Blob link appeared meanwhile. Nothing was changed; run copy, then links, again.");
      }
      const all = new Set([...readJson("links.json", []), ...flat(found)]);
      writeJson("links.json", [...all]);
    },
  });
  say(`Changed ${changed} link(s). Blob addresses left: 0. Saved for going back: links.json`);
}

// ─── undo-links ──────────────────────────────────────────────────────────────

/**
 * Only addresses `links` rewrote go back. A file created after the switch exists
 * in S3 alone, so its link has to stay - and so does one whose Blob original has
 * since been deleted (the Blob store is shared with other databases): its S3 copy
 * still opens, with either STORAGE_PROVIDER.
 */
async function undoLinks() {
  const rewritten = readJson("links.json", null);
  if (!rewritten) throw new Stop(`no links.json in ${outDir}: nothing was rewritten from here`);
  const stored = await listBlobFiles();
  const copied = new Set(readJson("manifest.json", []).map((m) => m.from));
  const mine = new Set(rewritten.filter((url) => stored.has(url) || !copied.has(url)).map(toNew));
  const found = await linksByColumn(prisma, NEW_BASE);
  for (const [name, urls] of Object.entries(found)) {
    const back = urls.filter((u) => mine.has(u)).length;
    say(`  ${name.padEnd(28)} ${back} go back, ${urls.length - back} stay on S3`);
  }
  if (!apply) return say("Dry run: no link was changed. Add --apply to change them.");

  const changed = await rewrite({
    base: NEW_BASE,
    target: OLD_BASE,
    keep: (url) => !mine.has(url),
    update: async (tx, table, column) => {
      const rows = await tx.$queryRawUnsafe(
        `SELECT id, "${column}" AS v FROM "${table}" WHERE position($1 in "${column}") > 0`,
        `${NEW_BASE}/`
      );
      for (const row of rows) {
        // Whole addresses, never a prefix of a longer one.
        const value = String(row.v).replace(
          new RegExp(`${escapeRe(NEW_BASE)}/[^"\\\\\\s,\\]]+`, "g"),
          (url) => (mine.has(url) ? OLD_BASE + url.slice(NEW_BASE.length) : url)
        );
        if (value === row.v) continue;
        await tx.$executeRawUnsafe(`UPDATE "${table}" SET "${column}" = $1 WHERE id = $2`, value, row.id);
      }
    },
  });
  say(`Changed ${changed} link(s) back to Blob.`);
}

// ─── The transaction both directions share ───────────────────────────────────

/**
 * Lock the rows, save them to a file, change them, count again, and commit only
 * if the numbers add up. Raw SQL on purpose: Prisma would move `updatedAt`, which
 * the image cleanup uses to decide how long ago a post was published.
 */
async function rewrite({ base, target, update, keep = () => false, beforeCommit }) {
  return prisma.$transaction(
    async (tx) => {
      const backup = {};
      for (const table of TABLES) {
        const cols = COLUMNS.filter(([t]) => t === table).map(([, c]) => `"${c}"`);
        // FOR UPDATE: a user saving one of these posts right now waits for this
        // transaction instead of having their change overwritten.
        backup[table] = await tx.$queryRawUnsafe(
          `SELECT id, ${cols.join(", ")} FROM "${table}" WHERE ${cols
            .map((c) => `position($1 in ${c}) > 0`)
            .join(" OR ")} ORDER BY id FOR UPDATE`,
          `${base}/`
        );
      }
      writeJson(`rows-${new Date().toISOString().replace(/[:.]/g, "-")}.json`, backup);

      const from = await linksByColumn(tx, base);
      const to = await linksByColumn(tx, target);
      for (const [table, column] of COLUMNS) await update(tx, table, column);
      const fromAfter = await linksByColumn(tx, base);
      const toAfter = await linksByColumn(tx, target);

      let changed = 0;
      for (const name of Object.keys(from)) {
        const moving = from[name].filter((u) => !keep(u)).length;
        if (
          fromAfter[name].length !== from[name].length - moving ||
          toAfter[name].length !== to[name].length + moving
        ) {
          throw new Stop(`the link count of ${name} does not add up. Everything was rolled back.`);
        }
        changed += moving;
      }
      await beforeCommit?.(from);
      return changed;
    },
    { maxWait: 10_000, timeout: 120_000 }
  );
}

// ─── Run ─────────────────────────────────────────────────────────────────────

try {
  say(`${command}${command === "status" ? "" : apply ? " (APPLY)" : " (dry run)"}: ${OLD_BASE} -> ${NEW_BASE}`);
  await COMMANDS[command]();
} catch (err) {
  console.error(`STOPPED: ${err instanceof Stop ? err.message : `${err.code ?? err.name}: ${err.message}`}`);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
