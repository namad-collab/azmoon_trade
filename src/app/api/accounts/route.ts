import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "ابتدا وارد حساب شوید." }, { status: 401 });

  const accounts = await prisma.account.findMany({
    where: { userId: user.id, mode: "EXAM" },
    include: { challenge: { select: { id: true, title: true } } },
    orderBy: { updatedAt: "desc" },
    take: 50,
  });

  return NextResponse.json({
    accounts: accounts.map((account) => ({
      id: account.id,
      challengeId: account.challengeId,
      challengeTitle: account.challenge?.title ?? "آزمون",
      status: account.status,
      balance: account.balance.toString(),
      equity: account.equity.toString(),
      replayCursor: account.replayCursor,
      updatedAt: account.updatedAt.toISOString(),
    })),
  });
}
