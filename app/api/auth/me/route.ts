/**
 * Mobile /api/auth/me endpoint
 * Validates Bearer JWT (signed by NextAuth-compatible encode) and returns user info.
 * Called by mobile app after sign-in to fetch fresh user data.
 */

import { NextRequest, NextResponse } from "next/server";
import { decode } from "next-auth/jwt";
import { prisma } from "@/lib/prisma";
import { subscriptionView } from "@/lib/subscription-check";

export async function GET(req: NextRequest) {
  try {
    const authHeader = req.headers.get("authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return NextResponse.json(
        { error: "Missing or invalid Authorization header" },
        { status: 401 }
      );
    }

    const token = authHeader.substring(7);
    const secret = process.env.NEXTAUTH_SECRET;
    if (!secret) {
      return NextResponse.json(
        { error: "Server misconfigured" },
        { status: 500 }
      );
    }

    const decoded = await decode({ token, secret });
    if (!decoded?.uid) {
      return NextResponse.json(
        { error: "Invalid or expired token" },
        { status: 401 }
      );
    }

    const user = await prisma.user.findUnique({
      where: { id: decoded.uid as string },
      include: { subscription: true },
    });

    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    // Mobile-friendly user shape (matches mobile app's User type)
    return NextResponse.json({
      id: user.id,
      email: user.email,
      name: user.name,
      image: user.image,
      headline: (user as any).headline ?? null,
      industry: (user as any).industry ?? null,
      summary: (user as any).summary ?? null,
      positioning: (user as any).positioning ?? null,
      goals: (user as any).goals ?? null,
      styles: (user as any).styles ?? null,
      audience: (user as any).audience ?? null,
      timezone: (user as any).timezone ?? null,
      onboardingComplete: (user as any).onboardingCompleted ?? false,
      role: (user as any).role ?? "user",
      // Raw stored status, unchanged for app builds that switch on it. It can
      // read "active" after a paid period has ended (one-time orders never get
      // a webhook), so new code should read the fields spread below instead
      // (effectiveStatus, hasAccess, plan) - they follow the API gates,
      // admin/lifetime bypass included. hasAccess is true for everyone now
      // (the Free plan uses the app); `plan` is "free" or "pro".
      subscriptionStatus: user.subscription?.status ?? "none",
      ...subscriptionView(user),
      // The trial was removed. Key kept for older app builds, always null.
      trialEnd: null,
      currentPeriodEnd: user.subscription?.currentPeriodEnd?.toISOString() ?? null,
    });
  } catch (err: any) {
    console.error("[auth/me] error:", err);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
