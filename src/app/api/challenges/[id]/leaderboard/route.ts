import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { calculateReturnPct } from "@/lib/simulation-engine.js";
import { rankLeaderboardEntries } from "@/lib/leaderboard.js";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const challenge = await prisma.challenge.findFirst({
    where: { id, status: { in: ["PUBLISHED", "RUNNING", "FINISHED"] } },
    select: { id: true, title: true, status: true },
  });
  if (!challenge) {
    return NextResponse.json({ error: "آزمون یا جدول نتایج آن در دسترس نیست." }, { status: 404 });
  }

  try {
    const participants = await prisma.challengeParticipant.findMany({
      where: {
        challengeId: id,
        status: { in: ["ACTIVE", "PASSED", "FAILED"] },
      },
      select: {
        accountId: true,
        status: true,
        registeredAt: true,
        finalReturnPct: true,
        account: {
          select: {
            initialBalance: true,
            equity: true,
          },
        },
      },
      orderBy: [
        { account: { equity: "desc" } },
        { registeredAt: "asc" },
      ],
      take: 100,
    });

    const ranked = rankLeaderboardEntries(participants.map((participant) => ({
      accountId: participant.accountId,
      status: participant.status,
      registeredAt: participant.registeredAt.toISOString(),
      initialBalance: participant.account.initialBalance.toString(),
      equity: participant.account.equity.toString(),
      finalReturnPct: participant.finalReturnPct?.toString() ?? null,
    })));

    return NextResponse.json({
      challenge,
      entries: ranked.map((entry, index) => ({
        rank: entry.rank,
        label: `شرکت‌کننده ${index + 1}`,
        status: entry.status,
        returnPct: entry.finalReturnPct ?? calculateReturnPct({
          initialBalance: entry.initialBalance,
          finalBalance: entry.equity,
        }),
      })),
      limit: 100,
    });
  } catch (error) {
    console.error("Leaderboard query failed", error);
    return NextResponse.json({ error: "دریافت جدول نتایج انجام نشد." }, { status: 500 });
  }
}
