import { randomInt } from "crypto";
import { del, head, list, put } from "@vercel/blob";
import type { S3Client } from "@aws-sdk/client-s3";

/**
 * The one place that talks to file storage: generated images, uploads, PDFs and
 * support screenshots.
 *
 * Two stores exist while the files move from Vercel Blob to AWS S3:
 *
 *  - NEW files go to the store STORAGE_PROVIDER names ("blob" when unset, so a
 *    deployment without the variable behaves exactly as before).
 *  - EXISTING files are read and removed by the address they already have,
 *    whichever store that is. Both keep working side by side, so switching the
 *    variable (or switching it back) never breaks an image that already exists.
 *
 * File names are part of the contract: admin analytics reads the date, the
 * number of paid draws and the kind of image out of them
 * (lib/usage-analytics.ts), and the cleanup matches files by path.
 *
 * Copying the old files and rewriting the links in the database is done by
 * docker/storage-migrate.mjs. See DEPLOY.md, "File storage".
 */

export type StorageProvider = "blob" | "s3";

const BLOB_HOST_SUFFIX = ".public.blob.vercel-storage.com";

/**
 * A year in the browser, five minutes on the CDN - what Blob sends. The short CDN
 * time is what makes a deleted file disappear; the long browser time is safe
 * because a file is never changed in place, every version gets a new name.
 * Keep in step with docker/storage-migrate.mjs.
 */
const CACHE_CONTROL = "public, max-age=31536000, s-maxage=300";

// ─── Configuration ───────────────────────────────────────────────────────────

export function storageProvider(): StorageProvider {
  const value = (process.env.STORAGE_PROVIDER ?? "").trim().toLowerCase();
  if (value === "" || value === "blob") return "blob";
  if (value === "s3") return "s3";
  // Not a silent fallback: a typo here would keep filling the store being left.
  throw new Error(`STORAGE_PROVIDER must be "blob" or "s3", got "${value}"`);
}

interface S3Config {
  bucket: string;
  region: string;
  /** Null means no keys: the SDK finds credentials itself (the box's IAM role). */
  keys: { accessKeyId: string; secretAccessKey: string } | null;
  /** "https://media.kruti.io" - scheme and host only, no trailing slash. */
  publicBaseUrl: string;
}

// Own names, not AWS_*: Vercel sets AWS_REGION to wherever the function runs.
const S3_VARS = ["S3_BUCKET", "S3_REGION", "S3_PUBLIC_BASE_URL"] as const;

/**
 * Keys are OPTIONAL. On the AWS box there are none: the box's IAM role gives
 * access, and the SDK picks it up from the instance metadata by itself (for a
 * container that needs the instance's metadata hop limit at 2). On a laptop the
 * SDK reads a signed-in AWS profile (AWS_PROFILE, e.g. an SSO login) the same
 * way. Keys here are only a last resort, and then both are needed.
 */
const S3_KEY_VARS = ["S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"] as const;

/** The S3 settings, or null when this deployment has none (or only some). */
function s3Config(): S3Config | null {
  const [bucket, region, base] = S3_VARS.map((name) => process.env[name]?.trim() ?? "");
  if (!bucket || !region || !base) return null;
  const [accessKeyId, secretAccessKey] = S3_KEY_VARS.map((name) => process.env[name]?.trim() ?? "");
  return {
    bucket,
    region,
    keys: accessKeyId && secretAccessKey ? { accessKeyId, secretAccessKey } : null,
    publicBaseUrl: base.replace(/\/+$/, ""),
  };
}

/** One key without the other is a mistake, not a request for the role. */
function halfKeys(): boolean {
  return S3_KEY_VARS.filter((name) => process.env[name]?.trim()).length === 1;
}

function requireS3Config(): S3Config {
  const config = s3Config();
  if (!config) {
    const missing = S3_VARS.filter((name) => !process.env[name]?.trim());
    throw new Error(`S3 storage is not fully configured. Missing: ${missing.join(", ")}`);
  }
  if (halfKeys()) {
    throw new Error("Set both S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY, or neither (IAM role)");
  }
  // This goes into every saved address. A missing scheme or an extra path would
  // save links that do not open and that isOurFile() does not recognise.
  if (!/^https:/.test(config.publicBaseUrl) || originOf(config.publicBaseUrl) !== config.publicBaseUrl) {
    throw new Error("S3_PUBLIC_BASE_URL must be a plain address such as https://media.kruti.io");
  }
  return config;
}

/**
 * The SDK is loaded on the first S3 call, not at import: most of what imports
 * this file (page renders, text generation) never touches a stored file.
 */
let _s3: Promise<{ sdk: typeof import("@aws-sdk/client-s3"); client: S3Client }> | null = null;
function s3(config: S3Config) {
  if (!_s3) {
    if (halfKeys()) {
      return Promise.reject(
        new Error("Set both S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY, or neither (IAM role)")
      );
    }
    // Once per process, and never a secret: which bucket, and where access comes from.
    console.log(
      `[Storage] S3 bucket ${config.bucket} (${config.region}) via ${
        config.keys ? "access keys" : "the default AWS credentials (IAM role / AWS profile)"
      }`
    );
    _s3 = import("@aws-sdk/client-s3").then((sdk) => ({
      sdk,
      client: new sdk.S3Client({
        region: config.region,
        // Omitted = the SDK's own lookup: environment, AWS profile, then the
        // instance role.
        ...(config.keys ? { credentials: config.keys } : {}),
        // A stalled connection must fail, so the caller can refund or report it:
        // nothing on the box ends a request that hangs. Without throwOnRequestTimeout
        // the SDK only logs a warning and keeps waiting.
        requestHandler: {
          connectionTimeout: 5_000,
          requestTimeout: 30_000,
          throwOnRequestTimeout: true,
        },
        maxAttempts: 2,
      }),
    }));
    // A failed load must not be remembered for the life of the process.
    _s3.catch(() => {
      _s3 = null;
    });
  }
  return _s3;
}

// ─── Addresses ───────────────────────────────────────────────────────────────

/**
 * A stored file's path without its host: "generated/post-<id>-<epoch>-<random>.jpg".
 *
 * A copied file has the same path in both stores, so comparing paths (never full
 * URLs) is what keeps a file protected while its link and its listing are on
 * different hosts.
 */
export function storageKey(url: string): string {
  try {
    const path = new URL(url, "https://local.invalid").pathname.replace(/^\/+/, "");
    return decodeURIComponent(path);
  } catch {
    return url;
  }
}

/** Which store an address belongs to, or null when it is not one of our files. */
function storeOf(url: string): StorageProvider | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:") return null;
  if (parsed.hostname.endsWith(BLOB_HOST_SUFFIX)) return "blob";
  const config = s3Config();
  if (config && parsed.origin === originOf(config.publicBaseUrl)) return "s3";
  return null;
}

function originOf(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

/** True for a file in our own storage, on either store. */
export function isOurFile(url: string): boolean {
  return storeOf(url) !== null;
}

/**
 * True only for a file in OUR store: the S3 bucket's public origin, or the
 * Blob store this app's token names. isOurFile() accepts every Blob host,
 * which is right for recognising links but not for fetching one: anyone can
 * make a Blob store, and a user can save any link on a post.
 */
export function isOwnStoredFile(url: string): boolean {
  const store = storeOf(url);
  if (store === "s3") return true;
  if (store !== "blob") return false;
  const base = blobBaseUrl();
  return !!base && new URL(url).host === new URL(base).host;
}

/** True for a photo the user uploaded to this post (uploads/upload-<postId>-...), in our own store. */
export function isPostUpload(url: string | null | undefined, postId: string): url is string {
  return !!url && isOwnStoredFile(url) && storageKey(url).startsWith(`uploads/upload-${postId}-`);
}

/** The Blob store's public host, read from its token (vercel_blob_rw_<id>_<secret>). */
function blobBaseUrl(): string | null {
  const id = process.env.BLOB_READ_WRITE_TOKEN?.split("_")[3];
  return id ? `https://${id.toLowerCase()}${BLOB_HOST_SUFFIX}` : null;
}

function publicUrl(base: string, key: string): string {
  return `${base}/${key.split("/").map(encodeURIComponent).join("/")}`;
}

// ─── Writing ─────────────────────────────────────────────────────────────────

const SUFFIX_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

/**
 * "uploads/a-123.png" -> "uploads/a-123-<30 random characters>.png", the shape
 * Blob gives its names. The files are readable by anyone who has the address, so
 * this is what makes the address impossible to guess. It goes after the 13-digit
 * timestamp, which the analytics parser expects.
 */
function withRandomSuffix(path: string): string {
  let suffix = "";
  for (let i = 0; i < 30; i++) suffix += SUFFIX_CHARS[randomInt(SUFFIX_CHARS.length)];
  const slash = path.lastIndexOf("/");
  const dot = path.lastIndexOf(".");
  return dot > slash + 1
    ? `${path.slice(0, dot)}-${suffix}${path.slice(dot)}`
    : `${path}-${suffix}`;
}

/**
 * Store a new file and return its public address.
 *
 * `path` is the folder and name ("generated/post-<id>-<epoch>.jpg"); a random part
 * is added to the name in both stores.
 */
export async function putFile(
  path: string,
  body: Buffer | Blob,
  contentType: string
): Promise<{ url: string }> {
  if (storageProvider() === "blob") {
    const { url } = await put(path, body, { access: "public", contentType });
    return { url };
  }

  const config = requireS3Config();
  // Names are built from ids, timestamps and an uploaded file's name. Anything
  // outside this set would need escaping differently in the key, the URL and the
  // database, so it never gets in. "." and ".." folders go too: a URL drops them,
  // the S3 key would keep them.
  const safePath = path
    .replace(/[^\w.\-/]+/g, "_")
    .split("/")
    .filter((part) => !/^\.*$/.test(part))
    .join("/");
  const key = withRandomSuffix(safePath);
  const { sdk, client } = await s3(config);
  await client.send(
    new sdk.PutObjectCommand({
      Bucket: config.bucket,
      Key: key,
      Body: Buffer.isBuffer(body) ? body : Buffer.from(await body.arrayBuffer()),
      ContentType: contentType,
      CacheControl: CACHE_CONTROL,
      // The name without the random part, for "save image as".
      ContentDisposition: `inline; filename="${safePath.split("/").pop()}"`,
    })
  );
  return { url: publicUrl(config.publicBaseUrl, key) };
}

// ─── Removing ────────────────────────────────────────────────────────────────

/**
 * Delete a file from EVERY store this deployment can reach, not just the one in
 * its address. A copied file exists in both, and a user who deletes their account
 * was promised the file is gone, not one of its copies.
 *
 * A file that is already gone counts as deleted (both stores agree on that).
 * Throws if any store could not be reached, or if the address is not ours.
 */
export async function deleteFile(url: string): Promise<void> {
  const store = storeOf(url);
  if (!store) throw new Error("Not a file in our storage");
  const key = storageKey(url);
  if (!key) throw new Error("Address has no file path");

  const jobs: Promise<unknown>[] = [];

  const blobBase = blobBaseUrl();
  if (store === "blob") jobs.push(del(url));
  else if (blobBase) jobs.push(del(publicUrl(blobBase, key)));

  const config = s3Config();
  if (config) {
    jobs.push(
      s3(config).then(({ sdk, client }) =>
        client.send(new sdk.DeleteObjectCommand({ Bucket: config.bucket, Key: key }))
      )
    );
  }

  const failed = (await Promise.allSettled(jobs)).find((r) => r.status === "rejected");
  if (failed) throw (failed as PromiseRejectedResult).reason;
}

// ─── Reading ─────────────────────────────────────────────────────────────────

/** Real size and path of a stored file. Throws when it does not exist. */
export async function fileInfo(url: string): Promise<{ size: number; pathname: string }> {
  const store = storeOf(url);
  if (!store) throw new Error("Not a file in our storage");
  if (store === "blob") {
    const meta = await head(url);
    return { size: meta.size, pathname: meta.pathname };
  }
  const config = requireS3Config();
  const { sdk, client } = await s3(config);
  const key = storageKey(url);
  const meta = await client.send(new sdk.HeadObjectCommand({ Bucket: config.bucket, Key: key }));
  return { size: meta.ContentLength ?? 0, pathname: key };
}

export class NotOurFileError extends Error {
  constructor() {
    super("Not a file in our storage");
  }
}

/**
 * The bytes of one of OUR stored files, at most `maxBytes`. Refuses any other
 * address, so a link a user saved on a post can never make the server fetch
 * something else (an internal address, another site). No redirects followed.
 */
export async function readFile(url: string, maxBytes: number, timeoutMs = 10_000): Promise<Buffer> {
  const store = storeOf(url);
  if (!store || !isOwnStoredFile(url)) throw new NotOurFileError();
  return readFrom(url, store, maxBytes, timeoutMs);
}

/**
 * Reads a file a post links to, for crop and publish. Unlike readFile() it
 * takes any of our stores' addresses, Blob included, because posts from
 * before the S3 move still link to Blob. What it refuses is everything else:
 * those fields are user-writable, and a bare fetch() of them let any user make
 * the server open an internal address (the box's metadata service, the
 * image-renderer) - a server-side request forgery.
 */
export async function readLinkedFile(url: string, maxBytes: number, timeoutMs = 15_000): Promise<Buffer> {
  const store = storeOf(url);
  if (!store) throw new NotOurFileError();
  return readFrom(url, store, maxBytes, timeoutMs);
}

async function readFrom(url: string, store: StorageProvider, maxBytes: number, timeoutMs: number): Promise<Buffer> {
  const signal = AbortSignal.timeout(timeoutMs);
  if (store === "s3") {
    const config = requireS3Config();
    const { sdk, client } = await s3(config);
    const out = await client.send(new sdk.GetObjectCommand({ Bucket: config.bucket, Key: storageKey(url) }), { abortSignal: signal });
    if ((out.ContentLength ?? 0) > maxBytes) {
      // Unread, the body would keep its pooled connection until it times out.
      (out.Body as { destroy?: () => void } | undefined)?.destroy?.();
      throw new Error("File too large");
    }
    const bytes = await out.Body?.transformToByteArray();
    if (!bytes || bytes.length > maxBytes) throw new Error("File too large");
    return Buffer.from(bytes);
  }
  const res = await fetch(url, { redirect: "error", signal });
  if (!res.ok) throw new Error(`Could not read the file (${res.status})`);
  if (Number(res.headers.get("content-length") ?? 0) > maxBytes) throw new Error("File too large");
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length > maxBytes) throw new Error("File too large");
  return bytes;
}

export interface ListedFile {
  url: string;
  uploadedAt: Date;
}

/** One page of the files under a prefix, from the store new files go to. */
export async function listFiles(
  prefix: string,
  cursor?: string
): Promise<{ files: ListedFile[]; cursor?: string }> {
  if (storageProvider() === "blob") {
    const page = await list({ prefix, cursor });
    return {
      files: page.blobs.map((b) => ({ url: b.url, uploadedAt: b.uploadedAt })),
      cursor: page.hasMore ? page.cursor : undefined,
    };
  }
  const config = requireS3Config();
  const { sdk, client } = await s3(config);
  const page = await client.send(
    new sdk.ListObjectsV2Command({
      Bucket: config.bucket,
      Prefix: prefix,
      ContinuationToken: cursor,
    })
  );
  return {
    files: (page.Contents ?? []).flatMap((o) =>
      o.Key && o.LastModified
        ? [{ url: publicUrl(config.publicBaseUrl, o.Key), uploadedAt: o.LastModified }]
        : []
    ),
    cursor: page.IsTruncated ? page.NextContinuationToken : undefined,
  };
}
