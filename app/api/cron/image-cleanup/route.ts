import { NextRequest, NextResponse } from "next/server";
import { runImageCleanup } from "@/lib/scheduler";
import { isAuthorizedCron } from "@/lib/cron-auth";

export const maxDuration = 120; // Image cleanup may take longer

export async function GET(req: NextRequest) {
  // Verify the cron secret (refuses everything when CRON_SECRET is unset)
  if (!isAuthorizedCron(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const result = await runImageCleanup();
    // Not a 200: the box's cron log only shows a job's status, and a cleanup that
    // stops itself every night must not look like one that worked.
    if (result.refused) {
      return NextResponse.json(
        { error: `Image cleanup refused: ${result.refused}`, ...result },
        { status: 500 }
      );
    }
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    console.error("[Cron:image-cleanup] Error:", err);
    return NextResponse.json({ error: "Image cleanup job failed" }, { status: 500 });
  }
}
