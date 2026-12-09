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
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    console.error("[Cron:image-cleanup] Error:", err);
    return NextResponse.json({ error: "Image cleanup job failed" }, { status: 500 });
  }
}
