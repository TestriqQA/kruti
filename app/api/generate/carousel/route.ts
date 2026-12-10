import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { ndjsonResponse } from "@/lib/ndjson";
import { runCarouselGeneration } from "@/lib/generation/carousel";

/**
 * Streaming route: emits step-by-step NDJSON progress so the client popup can
 * show the whole background pipeline (preflight -> plan -> per-slide render ->
 * save).
 *
 * The pipeline lives in lib/generation/carousel.ts, shared with
 * /api/mobile/posts/[id]/generate-carousel.
 *
 * This route already answered auth with a status rather than a stream event,
 * which is now what all four generation routes do.
 */
export const runtime = "nodejs";
// Generating 4 images can take longer than the default serverless limit.
// 300 like the mobile routes: a thinking-high spec (7-21s) plus a 4K AI draw
// (~38s) plus verify and one redraw cannot fit in 60s. See WEB_IMAGE_BUDGET_MS.
export const maxDuration = 300;

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const userId = session.user.id;

  const body = (await req.json().catch(() => ({}))) as { postId?: string };

  return ndjsonResponse(
    (send) => runCarouselGeneration(userId, body.postId, send, req.signal),
    (err) => (err as Error)?.message || "Carousel generation failed",
  );
}
