import { NextRequest, NextResponse } from "next/server";
import { runAutoPost } from "@/lib/scheduler";
import { isAuthorizedCron } from "@/lib/cron-auth";

export const maxDuration = 60; // Allow up to 60s for processing multiple posts

export async function GET(req: NextRequest) {
  // Verify the cron secret (refuses everything when CRON_SECRET is unset)
  if (!isAuthorizedCron(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const result = await runAutoPost();
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    console.error("[Cron:auto-post] Error:", err);
    return NextResponse.json({ error: "Auto-post job failed" }, { status: 500 });
  }
}
