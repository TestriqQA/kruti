import sharp from "sharp";

/**
 * The user's own photo for photo-frame, server-only.
 *
 * preparePhoto() turns an uploaded file into one clean source once per run:
 * turned upright from its EXIF orientation (phones store most photos
 * sideways), the first frame of an animation, sRGB, at most PHOTO_SOURCE_MAX
 * on its long side, and with every bit of metadata (GPS position, camera,
 * owner) dropped, so the framed image carries none of it.
 *
 * photoDataUri() crops that source to one layout's photo box. sharp's
 * "attention" crop keeps the busiest part of the picture - faces, people,
 * the subject - in the box instead of its geometric middle. The result is a
 * data: URI because the browser renderer blocks every request but fonts, and
 * satori reads the same URI.
 */

/** Long side of the cleaned source: a 1080 frame never needs more. */
const PHOTO_SOURCE_MAX = 2000;
/** Shortest side we frame: below this the photo would be visibly blurry. */
export const PHOTO_MIN_SIDE = 400;
/**
 * Most pixels we decode: a 48 MP phone photo fits, a crafted 16000x16000 PNG
 * (a few hundred KB on disk, a gigabyte decoded) does not.
 */
const PHOTO_MAX_PIXELS = 50_000_000;
/** The renderer takes a 2 MB request: leave room for the page and its fonts. */
const PHOTO_URI_MAX_BYTES = 1_200_000;

export class PhotoError extends Error {}

export async function preparePhoto(input: Buffer): Promise<Buffer> {
  let meta: sharp.Metadata;
  try {
    // Only the header is read here, so no pixel limit: the size check below gives the clear message.
    meta = await sharp(input, { autoOrient: true, limitInputPixels: false }).metadata();
  } catch {
    throw new PhotoError("This photo could not be read. Please upload a JPG, PNG or WebP photo.");
  }
  const { width = 0, height = 0 } = meta;
  if (width * height > PHOTO_MAX_PIXELS) {
    throw new PhotoError("This photo is too large to frame. Please upload one under 50 megapixels.");
  }
  // autoOrient swaps the reported sides for a rotated photo; the minimum is the same either way.
  if (Math.min(width, height) < PHOTO_MIN_SIDE) {
    throw new PhotoError(`This photo is too small to frame. Please upload one at least ${PHOTO_MIN_SIDE} pixels on each side.`);
  }
  try {
    return await sharp(input, { autoOrient: true, limitInputPixels: PHOTO_MAX_PIXELS })
      .resize(PHOTO_SOURCE_MAX, PHOTO_SOURCE_MAX, { fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .toColourspace("srgb")
      .jpeg({ quality: 92, mozjpeg: true })
      .toBuffer();
  } catch {
    throw new PhotoError("This photo could not be read. Please upload a JPG, PNG or WebP photo.");
  }
}

export async function photoDataUri(source: Buffer, box: { width: number; height: number }): Promise<string> {
  const cropped = sharp(source).resize(box.width, box.height, { fit: "cover", position: "attention" });
  let out = await cropped.clone().jpeg({ quality: 86, mozjpeg: true }).toBuffer();
  if (out.length > PHOTO_URI_MAX_BYTES) out = await cropped.clone().jpeg({ quality: 70, mozjpeg: true }).toBuffer();
  return `data:image/jpeg;base64,${out.toString("base64")}`;
}
