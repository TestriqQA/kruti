import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { generateStructuredJson } from "@/lib/gemini";
import { SINGLE_POST_SCHEMA } from "@/lib/text-schemas";
import { buildSinglePostPrompt } from "@/lib/prompts";
import { buildProfileContext } from "@/lib/linkedin";
import { checkProAccess, proFeatureMessage, proRequiredBody } from "@/lib/subscription-check";
import { checkProfileReady } from "@/lib/profile-guard";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { formatPostBody, cleanGeneratedTitle } from "@/lib/format";
import { rewriteRefusal } from "@/lib/publish-lock";

/**
 * Writes a new version of one post and returns it WITHOUT saving it.
 *
 * It used to save the result itself. The model takes many seconds, so a user
 * who left the editor (or lost the connection) in the meantime had their own
 * text replaced with no Undo. The editor now saves the new text once it is on
 * screen (PATCH /api/content/[id] with rewrite: true). If nobody is there to
 * receive it, the post stays as it was.
 *
 * Body: { postId, humanMode? }. humanMode is the mode the user is switching to.
 * It is not saved here either: the editor saves it together with the text.
 */
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Content Pro feature: the Free plan is refused here, with the body the
  // editor reads to open the upgrade dialog.
  const { allowed, reason } = await checkProAccess(session.user.id, "AI rewrite");
  if (!allowed) {
    return NextResponse.json(proRequiredBody(reason ?? proFeatureMessage("AI rewrite")), { status: 403 });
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

  const refusal = rewriteRefusal(post);
  if (refusal) return NextResponse.json(refusal, { status: 409 });

  const user = await prisma.user.findUnique({ where: { id: session.user.id } });
  if (!user) return NextResponse.json({ error: "User not found" }, { status: 404 });

  // Get week theme from strategy
  const strategy = JSON.parse(post.plan.strategy) as {
    weekTheme?: string;
    weeks?: Array<{ weekNumber: number; theme: string }>;
  };
  const weekTheme =
    strategy.weekTheme ??
    strategy.weeks?.find((w) => w.weekNumber === post.weekNumber)?.theme ??
    "Professional Insights";

  // Determine effective human mode: the mode being switched to, else the
  // per-post override, else Human Mode by default
  const effectiveHumanMode =
    typeof body.humanMode === "boolean"
      ? body.humanMode
      : post.humanModeOverride !== null && post.humanModeOverride !== undefined
      ? post.humanModeOverride
      : true;

  const profileContext = buildProfileContext(user);
  const prompt = buildSinglePostPrompt(
    profileContext,
    post.title,
    post.postType,
    weekTheme,
    effectiveHumanMode
  );

  try {
    const { data: generated } = await generateStructuredJson<{
      title: string;
      body: string;
      hashtags: string[];
      imagePrompt: string;
    }>(prompt, SINGLE_POST_SCHEMA);

    return NextResponse.json({
      title: cleanGeneratedTitle(generated.title),
      body: formatPostBody(generated.body),
      hashtags: generated.hashtags,
      imagePrompt: generated.imagePrompt,
    });
  } catch (err) {
    console.error("Single post regeneration error:", err);
    return NextResponse.json({ error: "Failed to regenerate post" }, { status: 500 });
  }
}
