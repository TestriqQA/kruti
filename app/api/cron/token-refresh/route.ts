import { NextRequest, NextResponse } from "next/server";
import { runTokenRefresh } from "@/lib/scheduler";
import { isAuthorizedCron } from "@/lib/cron-auth";

export const maxDuration = 60;

export async function GET(req: NextRequest) {
  // Verify the cron secret (refuses everything when CRON_SECRET is unset)
  if (!isAuthorizedCron(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const result = await runTokenRefresh();
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    console.error("[Cron:token-refresh] Error:", err);
    return NextResponse.json({ error: "Token refresh job failed" }, { status: 500 });
  }
}
