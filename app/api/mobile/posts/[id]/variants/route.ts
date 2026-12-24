/**
 * POST /api/mobile/posts/[id]/variants
 * Generates AI rewrite variants for a post.
 * Adapted from app/api/generate/variants/route.ts — mobile Bearer auth.
 *
 * Place at: app/api/mobile/posts/[id]/variants/route.ts
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { generateStructuredJson } from "@/lib/gemini";
import { cleanGeneratedTitle } from "@/lib/format";
import { SINGLE_POST_SCHEMA } from "@/lib/text-schemas";
import { buildVariantPostPrompt, VARIANT_STYLE_NAMES } from "@/lib/prompts";
import { buildProfileContext } from "@/lib/linkedin";
import { checkProAccess, proRequiredBody } from "@/lib/subscription-check";
import { checkProfileReady } from "@/lib/profile-guard";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { getMobileUserId } from "@/lib/mobileAuth";

interface GeneratedVariant {
  title: string;
  body: string;
  hashtags: string[];
  imagePrompt: string;
}

const VARIANT_TEMPERATURES = [0.7, 0.9, 0.8];

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } },
) {
  const userId = await getMobileUserId(req);
  if (!userId)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  // Variants are a Content Pro feature; the Free plan is refused here.
  const { allowed, reason } = await checkProAccess(userId, "Post variants");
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

  const post = await prisma.post.findFirst({
    where: { id: params.id, plan: { userId } },
    include: { plan: true },
  });
  if (!post)
    return NextResponse.json({ error: "Post not found" }, { status: 404 });

  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user)
    return NextResponse.json({ error: "User not found" }, { status: 404 });

  const strategy = JSON.parse(post.plan.strategy) as {
    weekTheme?: string;
    weeks?: Array<{ weekNumber: number; theme: string }>;
  };
  const weekTheme =
    strategy.weekTheme ??
    strategy.weeks?.find((w) => w.weekNumber === post.weekNumber)?.theme ??
    "Professional Insights";

  const effectiveHumanMode =
    post.humanModeOverride !== null && post.humanModeOverride !== undefined
      ? post.humanModeOverride
      : (user.humanMode ?? true);

  const profileContext = buildProfileContext(user);

  try {
    const variantPromises = VARIANT_STYLE_NAMES.map((style, i) => {
      const prompt = buildVariantPostPrompt(
        profileContext,
        post.title,
        post.postType,
        weekTheme,
        style,
        effectiveHumanMode,
      );
      return generateStructuredJson<GeneratedVariant>(prompt, SINGLE_POST_SCHEMA, {
        temperature: VARIANT_TEMPERATURES[i],
      }).then(({ data }) => ({
        ...data,
        // Same clamp as every other generated title; the editor drops this
        // straight into the title field when a variant is picked.
        title: cleanGeneratedTitle(data.title),
        style,
      }));
    });

    const variants = await Promise.all(variantPromises);
    return NextResponse.json({ variants });
  } catch (err) {
    console.error("[mobile variants] error:", err);
    return NextResponse.json(
      { error: "Failed to generate variants" },
      { status: 500 },
    );
  }
}
