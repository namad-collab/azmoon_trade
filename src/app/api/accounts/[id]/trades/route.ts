import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isSupportedReplayTimeframe } from "@/lib/replay-validation.js";
import { calculateTradePnl } from "@/lib/trade-math.js";
import { normalizePriceForHiddenScale } from "@/lib/price-display.js";

export async function GET(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "ابتدا وارد حساب شوید." }, { status: 401 });

  const { id: accountId } = await context.params;
  const account = await prisma.account.findFirst({
    where: { id: accountId, userId: user.id, mode: "EXAM" },
    include: { challenge: true },
  });
  if (!account || !account.challenge) {
    return NextResponse.json({ error: "حساب آزمون یافت نشد." }, { status: 404 });
  }

  const challenge = account.challenge;
  if (!account.replayTimeframe || !isSupportedReplayTimeframe(account.replayTimeframe) || !challenge.allowedTimeframes.includes(account.replayTimeframe)) {
    return NextResponse.json({ error: "تایم‌فریم بازپخش حساب معتبر نیست." }, { status: 409 });
  }

  const trades = await prisma.trade.findMany({
    where: { accountId },
    orderBy: { openedAt: "desc" },
    take: 1000,
    include: { events: { where: { eventType: "OPENED" }, orderBy: { createdAt: "asc" }, take: 1, select: { payload: true } } },
  });

  let markPrice: string | null = null;
  if (account.replayCursor > 0) {
    const mark = await prisma.challengeReplayCandle.findUnique({
      where: {
        challengeId_timeframe_sequence: { challengeId: challenge.id, timeframe: account.replayTimeframe!, sequence: account.replayCursor - 1 },
      },
      select: { close: true },
    });
    markPrice = mark?.close.toString() ?? null;
  }

  let referencePrice: string | null = null;
  if (challenge.hidePriceScale && account.replayCursor > 0) {
    const reference = await prisma.challengeReplayCandle.findUnique({
      where: { challengeId_timeframe_sequence: { challengeId: challenge.id, timeframe: account.replayTimeframe!, sequence: 0 } },
      select: { close: true },
    });
    referencePrice = reference?.close.toString() ?? null;
    if (!referencePrice) return NextResponse.json({ error: "مبنای نمایش قیمت در دسترس نیست." }, { status: 409 });
  }

  return NextResponse.json({
    account: {
      id: account.id,
      status: account.status,
      balance: account.balance.toString(),
      equity: account.equity.toString(),
      initialBalance: account.initialBalance.toString(),
      replayCursor: account.replayCursor,
      replayTimeframe: challenge.hideTimeframe ? null : account.replayTimeframe,
      replayTimeframe: challenge.hideTimeframe ? null : account.replayTimeframe,
    },
    trades: trades.map((trade) => ({
      id: trade.id,
      side: trade.side,
      quantity: trade.quantity.toString(),
      entryPrice: challenge.hidePriceScale && referencePrice ? normalizePriceForHiddenScale(trade.entryPrice.toString(), referencePrice) : trade.entryPrice.toString(),
      stopLoss: trade.stopLoss === null ? null : challenge.hidePriceScale && referencePrice ? normalizePriceForHiddenScale(trade.stopLoss.toString(), referencePrice) : trade.stopLoss.toString(),
      takeProfit: trade.takeProfit === null ? null : challenge.hidePriceScale && referencePrice ? normalizePriceForHiddenScale(trade.takeProfit.toString(), referencePrice) : trade.takeProfit.toString(),
      exitPrice: trade.exitPrice === null ? null : challenge.hidePriceScale && referencePrice ? normalizePriceForHiddenScale(trade.exitPrice.toString(), referencePrice) : trade.exitPrice.toString(),
      status: trade.status,
      realizedPnl: trade.realizedPnl?.toString() ?? null,
      unrealizedPnl: trade.status === "OPEN" && markPrice !== null
        ? calculateTradePnl({
            side: trade.side,
            entryPrice: trade.entryPrice.toString(),
            markPrice,
            quantity: trade.quantity.toString(),
          })
        : null,
      symbol: challenge.hideSymbol ? null : trade.symbol,
      timeframe: challenge.hideTimeframe ? null : trade.timeframe,
      openedAt: trade.openedAt.toISOString(),
      openedCandleTime: typeof trade.events[0]?.payload === "object" && trade.events[0]?.payload !== null && "candleTime" in trade.events[0].payload && typeof trade.events[0].payload.candleTime === "string" ? trade.events[0].payload.candleTime : null,
      openedCandleTime: typeof trade.events[0]?.payload === "object" && trade.events[0]?.payload !== null && "candleTime" in trade.events[0].payload && typeof trade.events[0].payload.candleTime === "string" ? trade.events[0].payload.candleTime : null,
      closedAt: trade.closedAt?.toISOString() ?? null,
    })),
  });
}
