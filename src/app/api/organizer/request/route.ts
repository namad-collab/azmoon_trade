import { rejectCrossOriginMutation } from "@/lib/request-security";
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function POST(request: NextRequest) {
  const blocked = rejectCrossOriginMutation(request);
  if (blocked) return blocked;

  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "ابتدا وارد حساب شوید." }, { status: 401 });
  if (user.role !== "USER") {
    return NextResponse.json({ error: "درخواست ارتقا برای این حساب قابل ثبت نیست." }, { status: 409 });
  }

  try {
    const updated = await prisma.$transaction(async (tx) => {
      // Conditional update ensures repeated/concurrent submissions cannot
      // create duplicate organizer-request audit events.
      const result = await tx.user.updateMany({
        where: { id: user.id, role: "USER" },
        data: { role: "ORGANIZER" },
      });
      if (result.count !== 1) return false;

      await tx.auditLog.create({
        data: {
          actorUserId: user.id,
          action: "ORGANIZER_ROLE_REQUESTED",
          entityType: "User",
          entityId: user.id,
        },
      });
      return true;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    if (!updated) {
      return NextResponse.json({ error: "درخواست برگزارکنندگی قبلاً ثبت شده یا وضعیت حساب تغییر کرده است." }, { status: 409 });
    }
    return NextResponse.json({
      status: "PENDING_REVIEW",
      message: "درخواست برگزارکنندگی برای بررسی مدیر ثبت شد.",
    }, { status: 202 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return NextResponse.json({ error: "درخواست هم‌زمانی رخ داد؛ دوباره وضعیت حساب را بررسی کنید." }, { status: 409 });
    }
    console.error("Organizer request failed", error);
    return NextResponse.json({ error: "ثبت درخواست برگزارکنندگی انجام نشد." }, { status: 500 });
  }
}
