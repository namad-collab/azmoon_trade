import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const admin = await getCurrentUser();
  if (!admin || admin.role !== "ADMIN") {
    return NextResponse.json({ error: "دسترسی مدیر لازم است." }, { status: 403 });
  }

  const users = await prisma.user.findMany({
    where: { role: "ORGANIZER", organizerApprovedAt: null },
    select: { id: true, email: true, displayName: true, createdAt: true },
    orderBy: { createdAt: "asc" },
    take: 100,
  });
  return NextResponse.json({ users });
}
