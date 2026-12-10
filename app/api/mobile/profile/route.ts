/**
 * GET   /api/mobile/profile  — load the user's profile/settings
 * PATCH /api/mobile/profile  — save settings from the mobile Settings screen
 *
 * The mobile Settings screen sends friendly field names; this route maps
 * them onto the DB columns used by the web app.
 *
 * Place at: app/api/mobile/profile/route.ts
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getMobileUserId } from "@/lib/mobileAuth";
import { assessProfile } from "@/lib/profile-completeness";
import {
  buildMobileProfileUpdate,
  mobileUpdateNeedsCurrent,
  readStoredTone,
  toneLabel,
} from "@/lib/profile-update";

export async function GET(req: NextRequest) {
  const userId = await getMobileUserId(req);
  if (!userId)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      email: true,
      image: true,
      headline: true,
      summary: true,
      skills: true,
      industry: true,
      tonePrefs: true,
      positioning: true,
      contentGoals: true,
      contentStyles: true,
      humanMode: true,
      postSignature: true,
      targetAudience: true,
      postingSchedule: true,
      timezone: true,
      subscription: {
        select: {
          status: true,
          trialEnd: true,
          currentPeriodEnd: true,
          // Drives the price on the plan badge — without it USD subscribers
          // were always shown the INR price.
          currency: true,
        },
      },
    },
  });
  if (!user)
    return NextResponse.json({ error: "User not found" }, { status: 404 });

  const parseArr = (v: string | null): string[] => {
    if (!v) return [];
    try {
      const p = JSON.parse(v);
      return Array.isArray(p) ? p : [];
    } catch {
      return v.split(",").map((s) => s.trim()).filter(Boolean);
    }
  };

  let postingDays: string[] = [];
  let postingTime = "09:00";
  if (user.postingSchedule) {
    try {
      const s = JSON.parse(user.postingSchedule);
      postingDays = Array.isArray(s.days) ? s.days : [];
      postingTime = s.time || "09:00";
    } catch {
      /* ignore */
    }
  }

  // Map DB -> mobile-friendly shape. readStoredTone understands every stored
  // shape (bare key from the website, { tone, voice }, legacy array); reading it
  // as an array showed a web-set tone as "Professional" in the app.
  const storedTone = readStoredTone(user.tonePrefs);
  const tone = storedTone.key ? toneLabel(storedTone.key) : "Professional";

  return NextResponse.json({
    profile: {
      name: user.name,
      email: user.email,
      image: user.image,
      headline: user.headline || "",
      bio: user.summary || "",
      tone,
      voiceDescription: storedTone.voice,
      industry: user.industry || "",
      skills: parseArr(user.skills),
      targetAudience: user.targetAudience || "",
      goals: parseArr(user.contentGoals),
      contentPillars: user.positioning || "",
      positioningRoles: (user.positioning || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      contentStyles: parseArr(user.contentStyles),
      humanMode: user.humanMode === true,
      postSignature: user.postSignature || "",
      postingDays,
      postingTime,
      timezone: user.timezone || "Asia/Kolkata",
    },
    subscription: user.subscription,
  });
}

export async function PATCH(req: NextRequest) {
  const userId = await getMobileUserId(req);
  if (!userId)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = await req.json().catch(() => ({}));
  const body: Record<string, unknown> =
    parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};

  // Same field rules as the website's Settings (lib/profile-update.ts). This
  // route used to write every field raw - no caps, no minimums, any tone - and
  // every one of these columns is prepended to each AI prompt.
  const current = mobileUpdateNeedsCurrent(body)
    ? await prisma.user.findUnique({
        where: { id: userId },
        select: { tonePrefs: true, postingSchedule: true },
      })
    : null;
  const { data, fieldErrors } = buildMobileProfileUpdate(body, current);

  if (Object.keys(fieldErrors).length > 0) {
    return NextResponse.json(
      { error: "Some details need fixing before we can save them.", fieldErrors },
      { status: 400 },
    );
  }

  const updated = await prisma.user.update({
    where: { id: userId },
    data,
  });

  // `completeness` is additive: the verdict for the SAVED row, so the app can
  // say straight away that generation is still blocked (the website does the
  // same under its own `profile` key, which this route already uses).
  return NextResponse.json({
    success: true,
    profile: updated,
    completeness: assessProfile(updated),
  });
}