import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isPostUpload, putFile, readLinkedFile } from "@/lib/storage";
import { cropOnePixelBorder } from "@/lib/image-edit";
import { replaceImageHistoryGroup } from "@/lib/image-history";
import { checkProAccess, proFeatureMessage, proRequiredBody } from "@/lib/subscription-check";

// Cropping fetches + re-encodes up to several images (carousels are up to 4), so
// give it room beyond the default serverless limit.
export const maxDuration = 60;

/** A 4K PNG is well under this; anything larger is not one of our images. */
const MAX_IMAGE_BYTES = 40 * 1024 * 1024;

/** Fetch a blob image, crop 1px off every side, re-upload, and return the new URL. */
async function cropAndReupload(url: string, postId: string, idx: number): Promise<string> {
  // Only our own stored files: the URL comes from a user-writable field.
  const input = await readLinkedFile(url, MAX_IMAGE_BYTES);
  const { buffer, ext, contentType } = await cropOnePixelBorder(input);
  // A cropped upload is still the user's own photo: it keeps the upload name,
  // so "Frame this photo" still finds it and cost reports still leave it out
  // (no image model ran). Everything else is a re-encode of a generated image.
  const key = isPostUpload(url, postId)
    ? `uploads/upload-${postId}-${Date.now()}-cropped.${ext}`
    : `generated/cropped-${postId}-${idx}-${Date.now()}.${ext}`;
  const { url: stored } = await putFile(key, buffer, contentType);
  return stored;
}

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const postId = body?.postId;
  if (!postId || typeof postId !== "string") {
    return NextResponse.json({ error: "postId is required" }, { status: 400 });
  }

  // Cropping only re-encodes images the user already has - it never calls the image
  // model, so it does NOT consume a generation and needs no rate limit.
  const post = await prisma.post.findFirst({
    where: { id: postId, plan: { userId: session.user.id } },
  });
  if (!post) return NextResponse.json({ error: "Post not found" }, { status: 404 });

  // Content Pro feature. A crop writes a new image onto the post, and the Free
  // plan may only remove the media a post already has. Asked after the
  // ownership check, so the answer says nothing about somebody else's post.
  const sub = await checkProAccess(session.user.id, "Image cropping");
  if (!sub.allowed) {
    return NextResponse.json(
      proRequiredBody(sub.reason ?? proFeatureMessage("Image cropping")),
      { status: 403 }
    );
  }

  // Carousel takes precedence over the single image (same rule as the editor).
  let carousel: string[] = [];
  if (post.carouselImages) {
    try {
      const parsed = JSON.parse(post.carouselImages);
      if (Array.isArray(parsed)) {
        carousel = parsed.filter((u): u is string => typeof u === "string" && u.length > 0);
      }
    } catch {
      carousel = [];
    }
  }

  try {
    if (carousel.length > 0) {
      // Crop every slide (order preserved); imageUrl follows the cropped first slide.
      const cropped = await Promise.all(
        carousel.map((u, i) => cropAndReupload(u, postId, i))
      );
      await prisma.post.update({
        where: { id: postId },
        data: {
          carouselImages: JSON.stringify(cropped),
          imageUrl: cropped[0],
          imageHistory: replaceImageHistoryGroup(post.imageHistory, carousel, cropped),
        },
      });
      return NextResponse.json({ carouselImages: cropped, imageUrl: cropped[0] });
    }

    if (post.imageUrl) {
      const newUrl = await cropAndReupload(post.imageUrl, postId, 0);
      await prisma.post.update({
        where: { id: postId },
        data: {
          imageUrl: newUrl,
          imageHistory: replaceImageHistoryGroup(post.imageHistory, [post.imageUrl], [newUrl]),
        },
      });
      return NextResponse.json({ imageUrl: newUrl });
    }

    return NextResponse.json({ error: "This post has no image to crop." }, { status: 400 });
  } catch (err) {
    console.error("[Crop] failed:", (err as Error).message);
    return NextResponse.json({ error: "Couldn't crop the image. Please try again." }, { status: 500 });
  }
}
