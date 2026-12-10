import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { assessProfile } from "@/lib/profile-completeness";
import { buildProfileUpdate } from "@/lib/profile-update";

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: {
      id: true,
      name: true,
      email: true,
      image: true,
      headline: true,
      summary: true,
      skills: true,
      industry: true,
      profileUrl: true,
      tonePrefs: true,
      positioning: true,
      contentGoals: true,
      contentStyles: true,
      targetAudience: true,
      humanMode: true,
      postingSchedule: true,
      postSignature: true,
      timezone: true,
      createdAt: true,
      subscription: {
        select: { status: true, trialEnd: true, currentPeriodEnd: true },
      },
    },
  });

  if (!user) return NextResponse.json({ error: "User not found" }, { status: 404 });
  return NextResponse.json(user);
}

export async function PATCH(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));

  // Field rules live in lib/profile-update.ts so the app's PATCH
  // /api/mobile/profile applies exactly the same caps and minimums.
  const { data: updateData, fieldErrors } = buildProfileUpdate(body);

  if (Object.keys(fieldErrors).length > 0) {
    return NextResponse.json(
      { error: "Some details need fixing before we can save them.", fieldErrors },
      { status: 400 }
    );
  }

  const updated = await prisma.user.update({
    where: { id: session.user.id },
    data: updateData,
  });

  // Hand back the completeness verdict for the SAVED row so Settings can tell
  // the user straight away that generation is still blocked, instead of them
  // finding out on the next Generate click.
  return NextResponse.json({ ...updated, profile: assessProfile(updated) });
}
