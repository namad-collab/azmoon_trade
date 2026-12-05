import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const admin = await getCurrentUser();
  if (!admin || admin.role !== "ADMIN") {
    return NextResponse.json({ error: "دسترسی مدیر لازم است." }, { status: 403 });
  }

  const challenges = await prisma.challenge.findMany({
    where: { status: "PENDING_REVIEW" },
    select: {
      id: true,
      title: true,
      description: true,
      symbol: true,
      allowedTimeframes: true,
      startingBalance: true,
      startsAt: true,
      endsAt: true,
      createdAt: true,
      creator: { select: { id: true, email: true, displayName: true } },
    },
    orderBy: { createdAt: "asc" },
    take: 100,
  });
  return NextResponse.json({ challenges });
}
