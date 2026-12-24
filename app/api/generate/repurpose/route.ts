import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { generateStructuredJson } from "@/lib/gemini";
import { repurposeResponseSchema } from "@/lib/text-schemas";
import { buildRepurposePrompt, REPURPOSE_FORMAT_NAMES } from "@/lib/prompts";
import { buildProfileContext } from "@/lib/linkedin";
import { checkProAccess, proFeatureMessage, proRequiredBody } from "@/lib/subscription-check";
import { checkProfileReady } from "@/lib/profile-guard";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rate-limit";

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Content Pro feature: the Free plan is refused here, with the body the
  // editor reads to open the upgrade dialog.
  const { allowed, reason } = await checkProAccess(session.user.id, "Repurposing");
  if (!allowed) {
    return NextResponse.json(proRequiredBody(reason ?? proFeatureMessage("Repurposing")), { status: 403 });
  }

  // Content-quality gate. This route writes from buildProfileContext(), so a
  // thin profile just produces another generic draft - the same complaint the
  // user already has. Blocked with the specific gaps so the client can link
  // straight to the fix.
  const profile = await checkProfileReady(session.user.id);
  if (!profile.ready) {
    return NextResponse.json(
      { error: profile.message, profileIncomplete: true, gaps: profile.gaps },
      { status: 403 }
    );
  }

  const rl = checkRateLimit(session.user.id, "generate", RATE_LIMITS.generation);
  if (!rl.allowed) {
    return NextResponse.json({ error: `Too many requests. Try again in ${rl.retryAfterSecs}s.` }, { status: 429 });
  }

  const body = await req.json();
  const { postId } = body;

  const post = await prisma.post.findFirst({
    where: { id: postId, plan: { userId: session.user.id } },
    include: { plan: true },
  });
  if (!post) return NextResponse.json({ error: "Post not found" }, { status: 404 });

  const user = await prisma.user.findUnique({ where: { id: session.user.id } });
  if (!user) return NextResponse.json({ error: "User not found" }, { status: 404 });

  // Determine effective human mode
  const effectiveHumanMode =
    post.humanModeOverride !== null && post.humanModeOverride !== undefined
      ? post.humanModeOverride
      : (user.humanMode ?? false);

  const profileContext = buildProfileContext(user);
  const hashtags: string[] = post.hashtags ? JSON.parse(post.hashtags) : [];

  try {
    // Generate all 3 formats in parallel
    const repurposePromises = REPURPOSE_FORMAT_NAMES.map((format) => {
      const prompt = buildRepurposePrompt(
        profileContext,
        post.title,
        post.body,
        hashtags,
        format,
        effectiveHumanMode
      );
      return generateStructuredJson(prompt, repurposeResponseSchema(format), { temperature: 0.8 })
        .then(({ data }) => ({ format, content: data }));
    });

    const results = await Promise.all(repurposePromises);
    return NextResponse.json({ results });
  } catch (err) {
    console.error("Repurpose generation error:", err);
    return NextResponse.json({ error: "Failed to repurpose content" }, { status: 500 });
  }
}
