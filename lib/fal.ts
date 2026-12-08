/**
 * Z-Image Turbo through fal.ai, returning exactly what lib/imagen.ts already
 * hands its callers - the same contract lib/recraft.ts follows, so adding a
 * provider touches the switch in generateImageBuffer() and nothing else.
 *
 * Why this exists: an open-weights model (Tongyi-MAI/Z-Image-Turbo, model card
 * licence apache-2.0, fal marks it "Commercial use permitted") at $0.005 per
 * megapixel, against $0.101 for a 2K Gemini image. It is wired up to be
 * compared on real posts in the bake-off before anything defaults to it.
 *
 * Field names and enum values are from fal's API page for fal-ai/z-image/turbo
 * (read 2026-12-08). A wrong string there is a 422, not a fallback.
 */

const FAL_ENDPOINT = "https://fal.run/fal-ai/z-image/turbo";

/** fal bills per megapixel; 1024x1024 is 1.048576 MP. */
export const Z_IMAGE_TURBO_USD_PER_MP = 0.005;
const SQUARE = { width: 1024, height: 1024 };
export const Z_IMAGE_TURBO_USD = +(
  ((SQUARE.width * SQUARE.height) / 1_000_000) *
  Z_IMAGE_TURBO_USD_PER_MP
).toFixed(4);

let lastFalError: string | null = null;

export function getLastFalError(): string | null {
  return lastFalError;
}

/**
 * One image, as bytes. Returns null on any failure so the caller can fall back
 * - the same contract the Gemini and Recraft paths have.
 */
export async function generateZImageBuffer(
  prompt: string,
  opts?: {
    seed?: number;
    /** This call's own error. lastFalError is shared by concurrent calls. */
    onError?: (message: string) => void;
  }
): Promise<{ buffer: Buffer; ext: string; contentType: string; seed?: number } | null> {
  lastFalError = null;

  const key = process.env.FAL_KEY;
  if (!key) {
    lastFalError = "FAL_KEY is not set.";
    console.error("[Fal] no API key configured");
    opts?.onError?.(lastFalError ?? "Image generation failed.");
    return null;
  }

  try {
    const res = await fetch(FAL_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Key ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        prompt: prompt.trim(),
        image_size: SQUARE,
        num_images: 1,
        output_format: "png",
        // Bytes inline as a data URI rather than a hosted URL: everything here
        // is re-stored by the caller anyway, and a second fetch only adds a
        // failure mode.
        sync_mode: true,
        // Off: it rewrites the prompt (and costs extra), which would make a
        // provider comparison judge a different brief than the others got.
        enable_prompt_expansion: false,
        ...(opts?.seed !== undefined ? { seed: opts.seed } : {}),
      }),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      lastFalError = friendlyFalError(res.status, body);
      console.error(`[Fal] z-image/turbo HTTP ${res.status}:`, body.slice(0, 400));
      opts?.onError?.(lastFalError ?? "Image generation failed.");
      return null;
    }

    const json = (await res.json()) as {
      images?: Array<{ url?: string; content_type?: string }>;
      seed?: number;
      has_nsfw_concepts?: boolean[];
    };

    // A flagged image comes back as a black frame, not an error.
    if (json.has_nsfw_concepts?.[0]) {
      lastFalError = "The image service's safety filter blocked this image.";
      console.warn("[Fal] safety checker flagged the image");
      opts?.onError?.(lastFalError ?? "Image generation failed.");
      return null;
    }

    const url = json.images?.[0]?.url;
    if (!url) {
      lastFalError = "The image service returned no image.";
      console.warn("[Fal] response carried no image");
      opts?.onError?.(lastFalError ?? "Image generation failed.");
      return null;
    }

    let buffer: Buffer;
    let contentType = json.images?.[0]?.content_type || "image/png";
    const dataUri = /^data:([^;,]+)?(;base64)?,([\s\S]*)$/.exec(url);
    if (dataUri) {
      contentType = dataUri[1] || contentType;
      buffer = Buffer.from(dataUri[3], dataUri[2] ? "base64" : "utf8");
    } else {
      // sync_mode is documented to return a data URI; a hosted URL is handled
      // too rather than treated as a failure.
      const img = await fetch(url);
      if (!img.ok) {
        lastFalError = "Couldn't download the generated image.";
        opts?.onError?.(lastFalError ?? "Image generation failed.");
        return null;
      }
      buffer = Buffer.from(await img.arrayBuffer());
      contentType = img.headers.get("content-type") || contentType;
    }

    console.log(`[Fal] z-image/turbo ok ($${Z_IMAGE_TURBO_USD})`);
    return {
      buffer,
      ext: contentType.includes("jpeg") ? "jpg" : contentType.includes("webp") ? "webp" : "png",
      contentType,
      seed: json.seed,
    };
  } catch (err) {
    lastFalError = "Couldn't reach the image service. Please try again.";
    console.error("[Fal] z-image/turbo failed:", (err as Error).message);
    opts?.onError?.(lastFalError ?? "Image generation failed.");
    return null;
  }
}

/** The user-facing half of a failure. The raw body stays in the server log. */
function friendlyFalError(status: number, body: string): string {
  if (status === 401 || status === 403) return "The image service rejected our credentials.";
  if (status === 402 || /balance|credit|billing/i.test(body)) {
    return "The image service account is out of credit.";
  }
  if (status === 429) return "The image service is rate limiting us. Please try again shortly.";
  if (status >= 500) return "The image service is having trouble. Please try again shortly.";
  return "Couldn't generate the image for this post. Please try again.";
}
