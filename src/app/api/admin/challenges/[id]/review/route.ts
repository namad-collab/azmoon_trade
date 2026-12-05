import { rejectCrossOriginMutation } from "@/lib/request-security";
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const schema = z.object({ decision: z.enum(["approve", "reject"]) });

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const blocked = rejectCrossOriginMutation(request);
  if (blocked) return blocked;

  const user = await getCurrentUser();
  if (!user || user.role !== "ADMIN") {
    return NextResponse.json({ error: "دسترسی مدیر لازم است." }, { status: 403 });
  }

  const { id } = await context.params;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "تصمیم نامعتبر است." }, { status: 400 });
  }

  try {
    const challenge = await prisma.$transaction(async (tx) => {
      // Conditional update is the state-transition guard: only one reviewer can
      // move a challenge out of PENDING_REVIEW and emit its matching audit event.
      const updated = await tx.challenge.updateMany({
        where: { id, status: "PENDING_REVIEW" },
        data: {
          status: parsed.data.decision === "approve" ? "PUBLISHED" : "REJECTED",
          reviewedById: user.id,
        },
      });
      if (updated.count !== 1) return null;

      await tx.auditLog.create({
        data: {
          actorUserId: user.id,
          action: parsed.data.decision === "approve" ? "CHALLENGE_APPROVED" : "CHALLENGE_REJECTED",
          entityType: "Challenge",
          entityId: id,
        },
      });
      return tx.challenge.findUnique({ where: { id } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    if (!challenge) {
      return NextResponse.json({ error: "آزمون در صف بررسی وجود ندارد یا قبلاً بررسی شده است." }, { status: 409 });
    }
    return NextResponse.json({ challenge });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return NextResponse.json({ error: "درخواست هم‌زمانی رخ داد؛ دوباره تلاش کنید." }, { status: 409 });
    }
    console.error("Challenge review failed", error);
    return NextResponse.json({ error: "بررسی آزمون انجام نشد؛ خطای داخلی رخ داده است." }, { status: 500 });
  }
}
