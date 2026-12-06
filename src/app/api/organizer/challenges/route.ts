import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "ابتدا وارد حساب شوید." }, { status: 401 });
  if (user.role !== "ADMIN" && (user.role !== "ORGANIZER" || !user.organizerApprovedAt)) {
    return NextResponse.json({ error: "دسترسی برگزارکننده تأیید نشده است." }, { status: 403 });
  }
  const challenges = await prisma.challenge.findMany({
    where: user.role === "ADMIN" ? {} : { createdById: user.id },
    select: {
      id: true,
      title: true,
      status: true,
      startsAt: true,
      endsAt: true,
      _count: { select: { participants: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  return NextResponse.json({
    challenges: challenges.map((item) => ({
      id: item.id,
      title: item.title,
      status: item.status,
      startsAt: item.startsAt.toISOString(),
      endsAt: item.endsAt.toISOString(),
      participants: item._count.participants,
    })),
  }, { headers: { "Cache-Control": "no-store" } });
}
