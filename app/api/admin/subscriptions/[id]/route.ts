import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { prisma } from "@/lib/prisma";
import { isEntitledNow } from "@/lib/subscription-check";

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const { error } = await requireAdmin();
  if (error) return error;

  const body = await req.json();
  const updateData: Record<string, unknown> = {};

  if ("status" in body) {
    updateData.status = body.status;

    // Gates now read currentPeriodEnd as well as status (lib/entitlement.ts).
    // An admin setting a lapsed row back to a paid status meant "give access"
    // before that change; with the old, past period end left on the row the
    // grant would silently do nothing. Clear the ended period so it means the
    // same as it always did. A running period (or a lifetime 2099) is kept.
    if (body.status === "active" || body.status === "cancel_pending") {
      const current = await prisma.subscription.findUnique({
        where: { id: params.id },
        select: { status: true, currentPeriodEnd: true },
      });
      if (current?.currentPeriodEnd && !isEntitledNow({ ...current, status: body.status })) {
        updateData.currentPeriodEnd = null;
      }
    }
  }

  if ("extendTrial" in body) {
    const sub = await prisma.subscription.findUnique({ where: { id: params.id } });
    if (sub) {
      const currentEnd = sub.trialEnd ?? new Date();
      const newEnd = new Date(currentEnd);
      newEnd.setDate(newEnd.getDate() + body.extendTrial);
      updateData.trialEnd = newEnd;
      if (!("status" in body)) updateData.status = "trialing";
    }
  }

  if ("trialEnd" in body) {
    updateData.trialEnd = new Date(body.trialEnd);
  }

  const updated = await prisma.subscription.update({
    where: { id: params.id },
    data: updateData,
    include: {
      user: { select: { id: true, name: true, email: true } },
    },
  });

  return NextResponse.json(updated);
}
