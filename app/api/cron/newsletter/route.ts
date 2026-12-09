import { NextRequest, NextResponse } from "next/server";
import { runNewsletterSend } from "@/lib/scheduler";
import { isAuthorizedCron } from "@/lib/cron-auth";

export const maxDuration = 60;

export async function GET(req: NextRequest) {
  // Verify the cron secret (refuses everything when CRON_SECRET is unset)
  if (!isAuthorizedCron(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const result = await runNewsletterSend();
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    console.error("[Cron:newsletter] Error:", err);
    return NextResponse.json({ error: "Newsletter job failed" }, { status: 500 });
  }
}
