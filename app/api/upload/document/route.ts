import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { putFile } from "@/lib/storage";
import { checkProAccess, proFeatureMessage, proRequiredBody } from "@/lib/subscription-check";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rate-limit";

export const maxDuration = 60;

const MAX_SIZE = 25 * 1024 * 1024; // 25MB

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Same gates as every other Content Pro feature: the Free plan cannot
  // fill storage, and nobody can upload in a loop.
  const sub = await checkProAccess(session.user.id, "PDF upload");
  if (!sub.allowed) {
    return NextResponse.json(proRequiredBody(sub.reason ?? proFeatureMessage("PDF upload")), { status: 403 });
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
    const file = formData.get("document") as File | null;
    const postId = formData.get("postId") as string | null;

    if (!file) return NextResponse.json({ error: "No PDF file provided" }, { status: 400 });
    if (!postId) return NextResponse.json({ error: "No postId provided" }, { status: 400 });

    // Verify the post belongs to this user
    const post = await prisma.post.findFirst({
      where: { id: postId, plan: { userId: session.user.id } },
      select: { id: true },
    });
    if (!post) return NextResponse.json({ error: "Post not found" }, { status: 404 });

    if (file.type !== "application/pdf") {
      return NextResponse.json({ error: "Only PDF files are allowed" }, { status: 400 });
    }
    if (file.size > MAX_SIZE) {
      return NextResponse.json({ error: "File too large. Maximum size is 25MB" }, { status: 400 });
    }

    const safeName = (file.name || "document.pdf").replace(/[^\w.\-]+/g, "_").slice(0, 120);
    const filename = `documents/doc-${postId}-${Date.now()}-${safeName}`;
    // A PDF starts with "%PDF-"; the browser's type is only what the user's machine claims.
    const bytes = Buffer.from(await file.arrayBuffer());
    if (bytes.subarray(0, 5).toString("latin1") !== "%PDF-") {
      return NextResponse.json({ error: "That file is not a PDF." }, { status: 400 });
    }
    const blob = await putFile(filename, bytes, "application/pdf");

    const updated = await prisma.post.update({
      where: { id: postId },
      data: {
        documentUrl: blob.url,
        documentName: file.name || "document.pdf",
        // A document post replaces image media on LinkedIn - clear images.
        imageUrl: null,
        carouselImages: null,
      },
    });

    return NextResponse.json({
      documentUrl: updated.documentUrl,
      documentName: updated.documentName,
    });
  } catch (err) {
    console.error("Document upload error:", err);
    return NextResponse.json({ error: "Upload failed" }, { status: 500 });
  }
}
