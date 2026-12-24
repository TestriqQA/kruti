/**
 * POST /api/mobile/newsletters/generate
 * Generates a new monthly newsletter.
 * Adapted from app/api/generate/newsletter/route.ts — mobile Bearer auth.
 *
 * Place at: app/api/mobile/newsletters/generate/route.ts
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { generateStructuredJson } from "@/lib/gemini";
import { NEWSLETTER_SCHEMA } from "@/lib/text-schemas";
import { buildNewsletterPrompt } from "@/lib/prompts";
import { buildProfileContext } from "@/lib/linkedin";
import { checkProAccess, proRequiredBody } from "@/lib/subscription-check";
import { checkProfileReady } from "@/lib/profile-guard";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { getMobileUserId } from "@/lib/mobileAuth";

export async function POST(req: NextRequest) {
  const userId = await getMobileUserId(req);
  if (!userId)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  // Newsletters are a Content Pro feature; the Free plan is refused here.
  const { allowed, reason } = await checkProAccess(userId, "Newsletters");
  if (!allowed) {
    return NextResponse.json(proRequiredBody(reason!), { status: 403 });
  }

  // Content-quality gate, same as the website's route. This route writes from
  // buildProfileContext(), so a thin profile only produces generic output and
  // burns Gemini spend; the web button already refuses it, and the app must
  // not be a way around that block.
  const profile = await checkProfileReady(userId);
  if (!profile.ready) {
    return NextResponse.json(
      { error: profile.message, profileIncomplete: true, gaps: profile.gaps },
      { status: 403 },
    );
  }

  const rl = checkRateLimit(userId, "generate", RATE_LIMITS.generation);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Too many requests. Try again in ${rl.retryAfterSecs}s.` },
      { status: 429 },
    );
  }

  const now = new Date();
  const month = now.getMonth() + 1;
  const year = now.getFullYear();

  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user)
    return NextResponse.json({ error: "User not found" }, { status: 404 });

  const plan = await prisma.contentPlan.findFirst({
    where: { userId },
    orderBy: { weekStart: "desc" },
  });

  const pillars = plan
    ? (JSON.parse(plan.strategy) as { pillars: object[] }).pillars
    : [
        {
          name: "Industry Insights",
          description: "Expert analysis and trends",
        },
        {
          name: "Professional Growth",
          description: "Career development tips",
        },
        {
          name: "Personal Stories",
          description: "Authentic experiences",
        },
      ];

  const profileContext = buildProfileContext(user);
  const prompt = buildNewsletterPrompt(profileContext, pillars, month, year);

  try {
    const { data: newsletter } = await generateStructuredJson<{
      title: string;
      subject: string;
      intro: { hook: string; preview: string };
      sections: Array<{
        heading: string;
        content: string;
        keyTakeaway: string;
      }>;
      featuredInsight: { quote: string; context: string };
      cta: { heading: string; text: string; action: string };
      signoff: string;
    }>(prompt, NEWSLETTER_SCHEMA);

    const created = await prisma.newsletter.create({
      data: {
        userId,
        title: newsletter.title,
        subject: newsletter.subject,
        body: JSON.stringify(newsletter),
        pillars: JSON.stringify(pillars),
        status: "draft",
      },
    });

    return NextResponse.json({ newsletter: created, content: newsletter });
  } catch (err) {
    console.error("[mobile newsletter] generation error:", err);
    return NextResponse.json(
      { error: "Failed to generate newsletter" },
      { status: 500 },
    );
  }
}
