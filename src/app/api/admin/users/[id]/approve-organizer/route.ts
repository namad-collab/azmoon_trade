import { rejectCrossOriginMutation } from "@/lib/request-security";
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const blocked = rejectCrossOriginMutation(request);
  if (blocked) return blocked;

  const admin = await getCurrentUser();
  if (!admin || admin.role !== "ADMIN") {
    return NextResponse.json({ error: "دسترسی مدیر لازم است." }, { status: 403 });
  }

  const { id } = await context.params;
  try {
    const user = await prisma.$transaction(async (tx) => {
      const updated = await tx.user.updateMany({
        where: { id, role: "ORGANIZER", organizerApprovedAt: null },
        data: { organizerApprovedAt: new Date() },
      });
      if (updated.count !== 1) return null;

      const approvedUser = await tx.user.findUnique({
        where: { id },
        select: { id: true, email: true, displayName: true, role: true, organizerApprovedAt: true },
      });
      await tx.auditLog.create({
        data: { actorUserId: admin.id, action: "ORGANIZER_APPROVED", entityType: "User", entityId: id },
      });
      return approvedUser;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    if (!user) {
      return NextResponse.json({ error: "درخواست برگزارکننده یافت نشد یا قبلاً بررسی شده است." }, { status: 409 });
    }
    return NextResponse.json({ user });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return NextResponse.json({ error: "درخواست هم‌زمانی رخ داد؛ دوباره تلاش کنید." }, { status: 409 });
    }
    console.error("Organizer approval failed", error);
    return NextResponse.json({ error: "تأیید برگزارکننده انجام نشد." }, { status: 500 });
  }
}
