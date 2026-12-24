import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { checkProAccess, proFeatureMessage, proRequiredBody } from "@/lib/subscription-check";
import { type NewsletterContent } from "@/lib/email";
import { isSendInFlight, sendNewsletterNow } from "@/lib/newsletter-send";

// POST /api/newsletter/:id/send - send newsletter immediately
export async function POST(
  _req: NextRequest,
  { params }: { params: { id: string } }
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  // Content Pro feature: the Free plan is refused here.
  const sub = await checkProAccess(session.user.id, "Newsletters");
  if (!sub.allowed) {
    return NextResponse.json(
      proRequiredBody(sub.reason ?? proFeatureMessage("Newsletters")),
      { status: 403 }
    );
  }

  const newsletter = await prisma.newsletter.findUnique({
    where: { id: params.id },
    include: { user: { select: { name: true, email: true } } },
  });

  if (!newsletter || newsletter.userId !== session.user.id) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  if (newsletter.status === "sent") {
    return NextResponse.json({ error: "Already sent" }, { status: 400 });
  }
  // The cron or another "Send now" has claimed this one and is emailing it
  // right now. A "sending" row older than the timeout was left by a killed
  // send and may be sent again.
  if (isSendInFlight(newsletter)) {
    return NextResponse.json({ error: "This newsletter is being sent right now" }, { status: 409 });
  }

  const toEmail = newsletter.user.email;
  if (!toEmail) {
    return NextResponse.json({ error: "No email address on file" }, { status: 400 });
  }

  let content: NewsletterContent;
  try {
    content = JSON.parse(newsletter.body) as NewsletterContent;
  } catch {
    return NextResponse.json({ error: "Invalid newsletter content" }, { status: 400 });
  }

  const result = await sendNewsletterNow({
    id: params.id,
    previousStatus: newsletter.status,
    scheduledAt: newsletter.scheduledAt,
    to: toEmail,
    authorName: newsletter.user.name ?? "Your Name",
    content,
  });
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  return NextResponse.json({ success: true, newsletter: result.newsletter });
}
