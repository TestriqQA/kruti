import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { runPhotoFrame } from "@/lib/generation/photo-frame";
import { respondByAccept } from "@/lib/stream-mode";

/**
 * "Frame this photo" in the website editor: the post's own uploaded photo in
 * the photo-frame style (lib/generation/photo-frame.ts). The body names only
 * the post; the photo is always looked up from it, never sent.
 */
export const runtime = "nodejs";
// Same budget as the other image routes (WEB_IMAGE_BUDGET_MS).
export const maxDuration = 300;
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const body = (await req.json().catch(() => ({}))) as { postId?: unknown };
  const userId = session.user.id;
  return respondByAccept(req, (send, signal) => runPhotoFrame(userId, body.postId, send, signal));
}
