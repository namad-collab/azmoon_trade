import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isSupportedReplayTimeframe } from "@/lib/replay-validation.js";
import { normalizeCandleForHiddenScale } from "@/lib/price-display.js";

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
  if (!account.replayTimeframe || !isSupportedReplayTimeframe(account.replayTimeframe) || !account.challenge.allowedTimeframes.includes(account.replayTimeframe)) {
    return NextResponse.json({ error: "تایم‌فریم بازپخش حساب معتبر نیست." }, { status: 409 });
  }

  const rows = account.replayCursor > 0
    ? await prisma.challengeReplayCandle.findMany({
        where: { challengeId: account.challenge.id, timeframe: account.replayTimeframe!, sequence: { lt: account.replayCursor } },
        orderBy: { sequence: "desc" },
        take: 1000,
        select: { openedAt: true, open: true, high: true, low: true, close: true, volume: true },
      })
    : [];

  const orderedRows = rows.reverse();
  let referencePrice: string | null = null;
  if (account.challenge.hidePriceScale && account.replayCursor > 0) {
    const reference = await prisma.challengeReplayCandle.findUnique({
      where: { challengeId_timeframe_sequence: { challengeId: account.challenge.id, timeframe: account.replayTimeframe!, sequence: 0 } },
      select: { close: true },
    });
    referencePrice = reference?.close.toString() ?? null;
    if (!referencePrice) {
      return NextResponse.json({ error: "مبنای نمایش نمودار در دسترس نیست." }, { status: 409 });
    }
  }

  const candles = orderedRows.map((candle) => {
    const value = {
      time: candle.openedAt.toISOString(),
      open: candle.open.toString(),
      high: candle.high.toString(),
      low: candle.low.toString(),
      close: candle.close.toString(),
      volume: candle.volume?.toString() ?? null,
    };
    return account.challenge!.hidePriceScale
      ? normalizeCandleForHiddenScale(value, referencePrice!)
      : value;
  });

  return NextResponse.json({
    candles,
    display: {
      symbol: account.challenge.hideSymbol ? null : account.challenge.symbol,
      timeframe: account.challenge.hideTimeframe ? null : account.replayTimeframe,
      priceScaleHidden: account.challenge.hidePriceScale,
    },
  });
}
