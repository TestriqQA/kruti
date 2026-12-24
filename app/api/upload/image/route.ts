import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { putFile } from "@/lib/storage";
import { appendImageHistory } from "@/lib/image-history";
import { checkProAccess, proFeatureMessage, proRequiredBody } from "@/lib/subscription-check";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import sharp from "sharp";

/** What the bytes are, as sharp reads them - never what the browser claimed. */
const IMAGE_FORMATS: Record<string, { ext: string; contentType: string }> = {
  jpeg: { ext: "jpg", contentType: "image/jpeg" },
  png: { ext: "png", contentType: "image/png" },
  gif: { ext: "gif", contentType: "image/gif" },
  webp: { ext: "webp", contentType: "image/webp" },
};

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Same gates as every other Content Pro feature: the Free plan cannot
  // fill storage, and nobody can upload in a loop.
  const sub = await checkProAccess(session.user.id, "Image upload");
  if (!sub.allowed) {
    return NextResponse.json(proRequiredBody(sub.reason ?? proFeatureMessage("Image upload")), { status: 403 });
  }
  const rl = checkRateLimit(session.user.id, "upload", RATE_LIMITS.upload);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Too many uploads. Try again in ${rl.retryAfterSecs}s.`, rateLimited: true },
      { status: 429 }
    );
  }

  try {
    const formData = await req.formData();
    const file = formData.get("image") as File | null;
    const postId = formData.get("postId") as string | null;

    if (!file) {
      return NextResponse.json({ error: "No image file provided" }, { status: 400 });
    }
    if (!postId) {
      return NextResponse.json({ error: "No postId provided" }, { status: 400 });
    }

    // Verify the post belongs to this user
    const post = await prisma.post.findFirst({
      where: { id: postId, plan: { userId: session.user.id } },
    });
    if (!post) {
      return NextResponse.json({ error: "Post not found" }, { status: 404 });
    }

    // Validate file type
    const allowedTypes = ["image/jpeg", "image/png", "image/gif", "image/webp"];
    if (!allowedTypes.includes(file.type)) {
      return NextResponse.json(
        { error: "Invalid file type. Allowed: JPG, PNG, GIF, WebP" },
        { status: 400 }
      );
    }

    // Validate file size (max 5MB)
    const maxSize = 5 * 1024 * 1024;
    if (file.size > maxSize) {
      return NextResponse.json(
        { error: "File too large. Maximum size is 5MB" },
        { status: 400 }
      );
    }

    // The type and extension come from the bytes. The browser's type and the
    // file name are only what the user's machine claims: a renamed file was
    // stored as an image, showed broken, and was then left off the LinkedIn post.
    const bytes = Buffer.from(await file.arrayBuffer());
    const format = await sharp(bytes).metadata().then((m) => IMAGE_FORMATS[m.format ?? ""], () => undefined);
    if (!format) {
      return NextResponse.json(
        { error: "That file is not a JPG, PNG, GIF or WebP image." },
        { status: 400 }
      );
    }
    const filename = `upload-${postId}-${Date.now()}.${format.ext}`;
    const blob = await putFile(`uploads/${filename}`, bytes, format.contentType);

    // Update the post with the new image URL (and keep it in the reusable history)
    await prisma.post.update({
      where: { id: postId },
      data: {
        imageUrl: blob.url,
        imageHistory: appendImageHistory(post.imageHistory, [blob.url]),
        // The upload replaces a carousel too: a carousel is published ahead of
        // a single image, so leaving it would post the old deck.
        carouselImages: null,
        documentUrl: null,
        documentName: null,
      },
    });

    return NextResponse.json({ imageUrl: blob.url });
  } catch (err) {
    console.error("Image upload error:", err);
    return NextResponse.json({ error: "Upload failed" }, { status: 500 });
  }
}
