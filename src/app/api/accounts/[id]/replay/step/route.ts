import { rejectCrossOriginMutation } from "@/lib/request-security";
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isSupportedReplayTimeframe } from "@/lib/replay-validation.js";
import { getRiskDayKey } from "@/lib/risk-day.js";
import { persistDailyRiskBaseline } from "@/lib/risk-baseline";
import { calculateAccountSnapshot } from "@/lib/simulation-engine.js";
import { evaluateChallengeRisk } from "@/lib/risk-math.js";
import { calculateTradePnl } from "@/lib/trade-math.js";
import { calculateReturnPct, centsToMoney, moneyToCents } from "@/lib/simulation-engine.js";
import { normalizeCandleForHiddenScale } from "@/lib/price-display.js";

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const blocked = rejectCrossOriginMutation(request);
  if (blocked) return blocked;

  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "ابتدا وارد حساب شوید." }, { status: 401 });

  const { id } = await context.params;
  const now = new Date();

  try {
    const result = await prisma.$transaction(async (tx) => {
      const account = await tx.account.findFirst({
        where: { id, userId: user.id, mode: "EXAM", status: "ACTIVE" },
        include: { challenge: true },
      });
      if (!account?.challenge) {
        return { error: "حساب آزمون فعال یافت نشد.", status: 404 as const };
      }

      const challenge = account.challenge;
      if (
        !["PUBLISHED", "RUNNING"].includes(challenge.status) ||
        challenge.startsAt > now ||
        challenge.endsAt <= now
      ) {
        return { error: "این آزمون در حال حاضر فعال نیست.", status: 409 as const };
      }
      if (!account.replaySymbol || !account.replayTimeframe || !isSupportedReplayTimeframe(account.replayTimeframe) || !challenge.allowedTimeframes.includes(account.replayTimeframe)) {
        return { error: "تنظیمات بازپخش حساب ناقص است.", status: 409 as const };
      }
      if (account.lastReplayStepAt && now.getTime() - account.lastReplayStepAt.getTime() < 350) {
        return { error: "برای دریافت کندل بعدی کمی صبر کنید.", status: 429 as const };
      }

      const candle = await tx.challengeReplayCandle.findUnique({
        where: {
          challengeId_timeframe_sequence: { challengeId: challenge.id, timeframe: account.replayTimeframe!, sequence: account.replayCursor },
        },
      });
      if (!candle) return { error: "به انتهای داده‌های این آزمون رسیده‌اید.", status: 404 as const };

      let referencePrice: string | null = null;
      if (challenge.hidePriceScale) {
        const reference = await tx.challengeReplayCandle.findUnique({
          where: { challengeId_timeframe_sequence: { challengeId: challenge.id, timeframe: account.replayTimeframe!, sequence: 0 } },
          select: { close: true },
        });
        referencePrice = reference?.close.toString() ?? null;
        if (!referencePrice) return { error: "مبنای نمایش نمودار در دسترس نیست.", status: 409 as const };
      }

      const openTrades = await tx.trade.findMany({
        where: { accountId: account.id, status: "OPEN" },
        select: { id: true, side: true, entryPrice: true, quantity: true, stopLoss: true, takeProfit: true },
      });

      // Reconstruct the equity immediately before this candle from the previous
      // replay close. Sequence zero starts at the account's initial balance.
      let boundaryEquity = account.balance.toString();
      if (account.replayCursor > 0) {
        const previousCandle = await tx.challengeReplayCandle.findUnique({
          where: {
            challengeId_timeframe_sequence: { challengeId: challenge.id, timeframe: account.replayTimeframe!, sequence: account.replayCursor - 1 },
          },
          select: { close: true },
        });
        if (!previousCandle) {
          return { error: "توالی داده‌های بازپخش ناقص است.", status: 409 as const };
        }
        boundaryEquity = calculateAccountSnapshot({
          balance: account.balance.toString(),
          openTrades: openTrades.map((trade) => ({ ...trade, entryPrice: trade.entryPrice.toString(), quantity: trade.quantity.toString() })),
          markPrice: previousCandle.close.toString(),
        }).equity;
      }

      const dayKey = getRiskDayKey(candle.openedAt, challenge.riskTimeZone);
      const { baseline } = await persistDailyRiskBaseline(tx, {
        accountId: account.id,
        dayKey,
        baselineEquity: boundaryEquity,
        actorUserId: user.id,
      });

      // Evaluate protective orders against the newly revealed candle range.
      // If both SL and TP are touched by one OHLC candle, choose SL first:
      // intrabar path is unknown, so the simulator resolves ambiguity conservatively.
      let realizedOnThisCandle = BigInt(0);
      const remainingOpenTrades: typeof openTrades = [];
      const triggeredOrders: Array<{ tradeId: string; reason: "STOP_LOSS" | "TAKE_PROFIT"; exitPrice: string; realizedPnl: string }> = [];
      for (const trade of openTrades) {
        const stop = trade.stopLoss?.toString() ?? null;
        const target = trade.takeProfit?.toString() ?? null;
        const stopHit = stop !== null && (trade.side === "LONG"
          ? candle.low.lessThanOrEqualTo(stop)
          : candle.high.greaterThanOrEqualTo(stop));
        const targetHit = target !== null && (trade.side === "LONG"
          ? candle.high.greaterThanOrEqualTo(target)
          : candle.low.lessThanOrEqualTo(target));
        const reason = stopHit ? "STOP_LOSS" : targetHit ? "TAKE_PROFIT" : null;
        if (!reason) {
          remainingOpenTrades.push(trade);
          continue;
        }
        const exitPrice = reason === "STOP_LOSS" ? stop! : target!;
        const realizedPnl = calculateTradePnl({
          side: trade.side,
          entryPrice: trade.entryPrice.toString(),
          markPrice: exitPrice,
          quantity: trade.quantity.toString(),
        });
        realizedOnThisCandle += moneyToCents(realizedPnl);
        await tx.trade.update({
          where: { id: trade.id },
          data: { status: "CLOSED", exitPrice, realizedPnl, closedAt: now },
        });
        await tx.tradeEvent.create({
          data: {
            tradeId: trade.id,
            actorUserId: user.id,
            eventType: reason,
            payload: { exitPrice, realizedPnl, candleSequence: account.replayCursor, candleTime: candle.openedAt.toISOString(), ambiguousIntrabarResolution: stopHit && targetHit ? "STOP_LOSS_FIRST" : null },
          },
        });
        triggeredOrders.push({ tradeId: trade.id, reason, exitPrice, realizedPnl });
      }

      const balanceAfterOrders = centsToMoney(moneyToCents(account.balance.toString()) + realizedOnThisCandle);
      const snapshot = calculateAccountSnapshot({
        balance: balanceAfterOrders,
        openTrades: remainingOpenTrades.map((trade) => ({ ...trade, entryPrice: trade.entryPrice.toString(), quantity: trade.quantity.toString() })),
        markPrice: candle.close.toString(),
      });
      const risk = evaluateChallengeRisk({
        initialBalance: account.initialBalance.toString(),
        dailyBaselineEquity: baseline.baselineEquity.toString(),
        balance: snapshot.balance,
        equity: snapshot.equity,
        profitTargetPct: challenge.profitTargetPct.toString(),
        dailyLossLimitPct: challenge.dailyLossLimitPct.toString(),
        totalLossLimitPct: challenge.totalLossLimitPct.toString(),
        floatingRiskLimitPct: challenge.floatingRiskLimitPct?.toString() ?? null,
        maxOpenPositions: challenge.maxOpenPositions,
        openPositions: remainingOpenTrades.length,
      });

      const nextStatus = risk.status === "PASSED" ? "PASSED" : risk.status === "FAILED" ? "FAILED" : "ACTIVE";
      let finalBalance = snapshot.balance;
      let finalEquity = snapshot.equity;

      // A terminal result liquidates every open simulated position at this
      // already-delivered candle close, so no position remains stranded.
      if (nextStatus !== "ACTIVE" && remainingOpenTrades.length > 0) {
        let realizedTotal = BigInt(0);
        for (const trade of remainingOpenTrades) {
          const realizedPnl = calculateTradePnl({
            side: trade.side,
            entryPrice: trade.entryPrice.toString(),
            markPrice: candle.close.toString(),
            quantity: trade.quantity.toString(),
          });
          realizedTotal += moneyToCents(realizedPnl);
          await tx.trade.update({
            where: { id: trade.id },
            data: {
              status: "CLOSED",
              exitPrice: candle.close,
              realizedPnl,
              closedAt: now,
            },
          });
          await tx.tradeEvent.create({
            data: {
              tradeId: trade.id,
              actorUserId: user.id,
              eventType: "AUTO_CLOSED_ON_TERMINAL",
              payload: { exitPrice: candle.close.toString(), realizedPnl, reason: nextStatus },
            },
          });
        }
        finalBalance = centsToMoney(moneyToCents(snapshot.balance) + realizedTotal);
        finalEquity = finalBalance;
      }

      await tx.account.update({
        where: { id: account.id },
        data: {
          balance: finalBalance,
          equity: finalEquity,
          replayCursor: { increment: 1 },
          lastReplayStepAt: now,
          status: nextStatus,
        },
      });

      if (nextStatus !== "ACTIVE") {
        await tx.challengeParticipant.updateMany({
          where: { accountId: account.id },
          data: { status: nextStatus, finalReturnPct: calculateReturnPct({ initialBalance: account.initialBalance.toString(), finalBalance }) },
        });
        await tx.auditLog.create({
          data: {
            actorUserId: user.id,
            action: nextStatus === "PASSED" ? "ACCOUNT_PASSED" : "ACCOUNT_FAILED",
            entityType: "Account",
            entityId: account.id,
            metadata: {
              cursor: account.replayCursor,
              breachedRules: risk.breachedRules,
              metrics: risk.metrics,
              finalBalance,
            },
          },
        });
      }

      await tx.auditLog.create({
        data: {
          actorUserId: user.id,
          action: "REPLAY_CANDLE_ADVANCED",
          entityType: "Account",
          entityId: account.id,
          metadata: { cursor: account.replayCursor, dayKey, triggeredOrders },
        },
      });

      const rawCandle = {
        time: candle.openedAt.toISOString(),
        open: candle.open.toString(),
        high: candle.high.toString(),
        low: candle.low.toString(),
        close: candle.close.toString(),
        volume: candle.volume?.toString() ?? null,
      };
      const displayCandle = challenge.hidePriceScale
        ? normalizeCandleForHiddenScale(rawCandle, referencePrice!)
        : rawCandle;

      return {
        candle: displayCandle,
        cursor: account.replayCursor + 1,
        display: {
          symbol: challenge.hideSymbol ? null : challenge.symbol,
          timeframe: challenge.hideTimeframe ? null : account.replayTimeframe,
          priceScaleHidden: challenge.hidePriceScale,
        },
        account: { balance: finalBalance, equity: finalEquity, status: nextStatus },
        triggeredOrders,
        risk,
      };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    if ("error" in result) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return NextResponse.json({ error: "درخواست هم‌زمانی رخ داد؛ دوباره تلاش کنید." }, { status: 409 });
    }
    console.error("Replay step failed", error);
    return NextResponse.json({ error: "پیشروی نمودار انجام نشد؛ خطای داخلی رخ داده است." }, { status: 500 });
  }
}
