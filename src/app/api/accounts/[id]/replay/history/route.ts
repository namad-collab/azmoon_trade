import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function GET(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "ابتدا وارد حساب شوید." }, { status: 401 });

  const { id: accountId } = await context.params;
  const account = await prisma.account.findFirst({
    where: { id: accountId, userId: user.id, mode: "EXAM" },
    include: { challenge: true },
  });
  if (!account?.challenge) {
    return NextResponse.json({ error: "حساب آزمون یافت نشد." }, { status: 404 });
  }

  const rows = account.replayCursor > 0
    ? await prisma.challengeReplayCandle.findMany({
        where: { challengeId: account.challenge.id, sequence: { lt: account.replayCursor } },
        orderBy: { sequence: "desc" },
        take: 40,
        select: { openedAt: true, open: true, high: true, low: true, close: true, volume: true },
      })
    : [];

  return NextResponse.json({
    candles: rows.reverse().map((candle) => ({
      time: candle.openedAt.toISOString(),
      open: candle.open.toString(),
      high: candle.high.toString(),
      low: candle.low.toString(),
      close: candle.close.toString(),
      volume: candle.volume?.toString() ?? null,
    })),
    display: {
      symbol: account.challenge.hideSymbol ? null : account.challenge.symbol,
      timeframe: account.challenge.hideTimeframe ? null : account.replayTimeframe,
    },
  });
}
