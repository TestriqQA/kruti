import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { redirect } from "next/navigation";
import Sidebar from "@/components/Sidebar";
import Link from "next/link";
import { CookieSettingsButton } from "@/components/AnalyticsConsent";
import type { SubscriptionState } from "@/lib/subscription-check";
import { getPlanState } from "@/lib/plan-state";
import { prisma } from "@/lib/prisma";
import { replyCutoff } from "@/lib/support";
import UpgradeDialog from "@/components/UpgradeDialog";
import { PlanProvider } from "@/components/PlanProvider";
import ProfileIncompletePopup from "@/components/ProfileIncompletePopup";
import { checkProfileReady } from "@/lib/profile-guard";
import type { ProfileGap } from "@/lib/profile-completeness";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login");

  // The account's plan, straight from the database (the cookie claims can lag
  // behind). Nothing is locked on it: a Free account uses the app too. It goes
  // into PlanProvider so client screens can label the Content Pro features, and
  // each of those features refuses a Free account on the server by itself.
  //
  // Guarded like the queries below, for the same reason: a throw here would 500
  // every page in the group. On failure the shell falls back to "pro", the
  // same neutral default PlanProvider has: nothing is hidden or relabelled, so
  // a paying account never sees upgrade prompts because of a database blip, and
  // a Free account that presses a paid control is still refused by the server
  // and shown the upgrade dialog.
  let state: SubscriptionState = { plan: "pro", status: "none", paymentFailed: false };
  try {
    state = await getPlanState(session.user.id);
  } catch (err) {
    console.error("[dashboard-layout] plan lookup failed:", err);
  }

  // Unread admin replies that have not expired yet - drives the sidebar badge so
  // the user notices a reply without having to open /support.
  //
  // Guarded on purpose. This runs in the layout shared by EVERY page in the
  // (dashboard) group, so an unhandled throw here does not break a badge - it
  // 500s /dashboard, /posts, /calendar, /analytics, /newsletter, /settings and
  // /support all at once. That is exactly what happened on the first production
  // deploy, where the SupportReply table had been pushed to staging but not to
  // production and Prisma raised P2021.
  //
  // A badge is not worth that blast radius: on failure it degrades to 0 and the
  // user simply sees no count until the next render.
  let supportUnread = 0;
  try {
    supportUnread = await prisma.supportReply.count({
      where: {
        readAt: null,
        // Admin replies only. Counting the user's own replies here would badge
        // their sidebar for messages they wrote themselves.
        authorRole: "admin",
        createdAt: { gte: replyCutoff() },
        ticket: { userId: session.user.id },
      },
    });
  } catch (err) {
    console.error("[dashboard-layout] support unread count failed:", err);
  }

  // Profile gate, surfaced in the UI.
  //
  // The real block is server-side - every generation, image and scheduling
  // route calls checkProfileReady() - so this only explains WHY those buttons
  // stopped working. Without it, a user whose profile fell behind a newly added
  // onboarding input just collects 403s with no idea what changed.
  //
  // Guarded for the same reason as the badge above: this layout is shared by
  // every page in the (dashboard) group, so a failed query must degrade to "no
  // popup", never to seven 500s. The gates still hold if this goes quiet.
  let profileGaps: ProfileGap[] = [];
  // Optimistic default: if the check below fails we show a full ring rather
  // than scaring the user with 0%. The server gates are what actually hold.
  let profileCompletion = 100;
  try {
    const profile = await checkProfileReady(session.user.id);
    profileGaps = profile.gaps;
    profileCompletion = profile.completion;
  } catch (err) {
    console.error("[dashboard-layout] profile readiness check failed:", err);
  }

  return (
    <PlanProvider plan={state.plan}>
      <div
        id="app-shell"
        className="flex h-screen h-[100dvh] flex-col bg-field text-text antialiased lg:flex-row"
      >
        <Sidebar
          user={session.user}
          supportUnread={supportUnread}
          profileCompletion={profileCompletion}
        />
        <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto scroll-gutter-stable">
          {/* A renewal payment failed (past_due / unpaid): say why the Content
              Pro features stopped. Nothing is locked - the account is on the
              Free plan until the payment goes through. */}
          {state.paymentFailed && (
            <div className="flex flex-shrink-0 items-center justify-between border-b border-warn/25 bg-warn-tint px-4 py-2.5 sm:px-6 lg:px-8">
              <p className="text-[13px] text-warn">
                We could not process your last payment, so your account is on the Free plan for now.
              </p>
              <Link
                href="/subscribe"
                className="ml-4 flex-shrink-0 text-[13px] font-semibold text-warn underline underline-offset-2 hover:opacity-80"
              >
                Update payment
              </Link>
            </div>
          )}
          {/* max-w-7xl, matching the admin shell. The dashboard was capped a
              size narrower at 6xl, which left visible dead space either side on
              any normal laptop screen. */}
          <div className="mx-auto w-full max-w-[1560px] flex-1 px-4 py-4 sm:px-6 sm:py-6 lg:px-8">{children}</div>
          <footer className="flex-shrink-0 border-t border-edge px-4 py-3 sm:px-6 lg:px-8">
            <nav className="flex flex-wrap justify-center gap-x-4 gap-y-2">
              <Link href="/privacy" className="text-xs text-slate-400 dark:text-slate-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors">Privacy</Link>
              <Link href="/terms" className="text-xs text-slate-400 dark:text-slate-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors">Terms</Link>
              <Link href="/refund" className="text-xs text-slate-400 dark:text-slate-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors">Refunds</Link>
              <Link href="/cookies" className="text-xs text-slate-400 dark:text-slate-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors">Cookies</Link>
              <CookieSettingsButton className="text-xs text-slate-400 dark:text-slate-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors" />
            </nav>
          </footer>
        </main>
      </div>

      {/* The two plans side by side. Renders nothing until a Content Pro
          feature is reached for on a Free account (lib/pro-gate.ts). */}
      <UpgradeDialog />

      {/* Onboarding asks for something this account does not have yet: post
          writing, images and scheduling are paused server-side until it is
          filled in. */}
      <ProfileIncompletePopup gaps={profileGaps} />
    </PlanProvider>
  );
}
