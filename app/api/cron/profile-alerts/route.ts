import { NextRequest, NextResponse } from "next/server";
import { runProfileAlerts } from "@/lib/scheduler";
import { isAuthorizedCron } from "@/lib/cron-auth";

export const maxDuration = 60; // A batch of 50 emails plus one write each

export async function GET(req: NextRequest) {
  // Verify the cron secret (refuses everything when CRON_SECRET is unset)
  if (!isAuthorizedCron(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const result = await runProfileAlerts();
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    console.error("[Cron:profile-alerts] Error:", err);
    return NextResponse.json({ error: "Profile alert job failed" }, { status: 500 });
  }
}
