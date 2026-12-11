import { NextRequest, NextResponse } from "next/server";
import { isAuthorizedCron } from "@/lib/cron-auth";
import {
  runAutoPost,
  runNewsletterSend,
  runTrialReminders,
  runImageCleanup,
  runTokenRefresh,
  runProfileAlerts,
} from "@/lib/scheduler";

/**
 * Manual trigger endpoint for all scheduler jobs.
 * On Vercel, individual jobs run via /api/cron/* routes.
 * This endpoint is kept as a fallback / manual "run all" trigger.
 * Must be called with Authorization: Bearer CRON_SECRET header.
 */
export async function GET(req: NextRequest) {
  if (!isAuthorizedCron(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const results = {
    autoPost: await runAutoPost(),
    newsletter: await runNewsletterSend(),
    trialReminders: await runTrialReminders(),
    imageCleanup: await runImageCleanup(),
    tokenRefresh: await runTokenRefresh(),
    profileAlerts: await runProfileAlerts(),
  };

  return NextResponse.json({ ok: true, results });
}

