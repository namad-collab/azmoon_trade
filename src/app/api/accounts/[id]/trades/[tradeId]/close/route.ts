import { rejectCrossOriginMutation } from "@/lib/request-security";
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isSupportedReplayTimeframe } from "@/lib/replay-validation.js";
import { getRiskDayKey } from "@/lib/risk-day.js";
import { calculateAccountSnapshot, calculateReturnPct, centsToMoney, moneyToCents } from "@/lib/simulation-engine.js";
import { evaluateChallengeRisk } from "@/lib/risk-math.js";
import { calculateTradePnl } from "@/lib/trade-math.js";
import { normalizePriceForHiddenScale } from "@/lib/price-display.js";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string; tradeId: string }> },
) {
  const blocked = rejectCrossOriginMutation(request);
  if (blocked) return blocked;

  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "ابتدا وارد حساب شوید." }, { status: 401 });

  const { id: accountId, tradeId } = await context.params;
  const now = new Date();

  try {
    const result = await prisma.$transaction(async (tx) => {
      const account = await tx.account.findFirst({
        where: { id: accountId, userId: user.id, mode: "EXAM", status: "ACTIVE" },
        include: { challenge: true },
      });
      if (!account?.challenge) return { error: "حساب آزمون فعال یافت نشد.", status: 404 as const };

      const challenge = account.challenge;
      if (
        !["PUBLISHED", "RUNNING"].includes(challenge.status) ||
        challenge.startsAt > now || challenge.endsAt <= now
      ) {
        return { error: "این آزمون در حال حاضر فعال نیست.", status: 409 as const };
      }
      if (!account.replayTimeframe || !isSupportedReplayTimeframe(account.replayTimeframe) || !challenge.allowedTimeframes.includes(account.replayTimeframe)) {
        return { error: "تایم‌فریم بازپخش حساب معتبر نیست.", status: 409 as const };
      }
      if (account.replayCursor < 1) {
        return { error: "ابتدا حداقل یک کندل را در نمودار مشاهده کنید.", status: 409 as const };
      }

      const mark = await tx.challengeReplayCandle.findUnique({
        where: {
          challengeId_timeframe_sequence: { challengeId: challenge.id, timeframe: account.replayTimeframe!, sequence: account.replayCursor - 1 },
        },
        select: { close: true, openedAt: true },
      });
      if (!mark) return { error: "قیمت معتبر بازپخش در دسترس نیست.", status: 409 as const };

      let displayExitPrice = mark.close.toString();
      if (challenge.hidePriceScale) {
        const reference = await tx.challengeReplayCandle.findUnique({
          where: { challengeId_timeframe_sequence: { challengeId: challenge.id, timeframe: account.replayTimeframe!, sequence: 0 } },
          select: { close: true },
        });
        if (!reference) return { error: "مبنای نمایش قیمت در دسترس نیست.", status: 409 as const };
        displayExitPrice = normalizePriceForHiddenScale(mark.close.toString(), reference.close.toString());
      }

      const trade = await tx.trade.findFirst({
        where: { id: tradeId, accountId, status: "OPEN" },
      });
      if (!trade) return { error: "موقعیت باز موردنظر یافت نشد.", status: 404 as const };

      const dayKey = getRiskDayKey(mark.openedAt, challenge.riskTimeZone);
      const baseline = await tx.dailyRiskBaseline.findUnique({
        where: { accountId_dayKey: { accountId, dayKey } },
      });
      if (!baseline) {
        return { error: "خط مبنای ریسک روزانه هنوز ثبت نشده است؛ یک کندل دیگر دریافت کنید.", status: 409 as const };
      }

      const realizedPnl = calculateTradePnl({
        side: trade.side,
        entryPrice: trade.entryPrice.toString(),
        markPrice: mark.close.toString(),
        quantity: trade.quantity.toString(),
      });
      const newBalance = centsToMoney(
        moneyToCents(account.balance.toString()) + moneyToCents(realizedPnl),
      );

      const remainingTrades = await tx.trade.findMany({
        where: { accountId, status: "OPEN", id: { not: tradeId } },
        select: { id: true, side: true, entryPrice: true, quantity: true },
      });
      const snapshot = calculateAccountSnapshot({
        balance: newBalance,
        openTrades: remainingTrades.map((trade) => ({ ...trade, entryPrice: trade.entryPrice.toString(), quantity: trade.quantity.toString() })),
        markPrice: mark.close.toString(),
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
        openPositions: remainingTrades.length,
      });
      const nextStatus = risk.status === "PASSED" ? "PASSED" : risk.status === "FAILED" ? "FAILED" : "ACTIVE";
      let finalBalance = snapshot.balance;
      let finalEquity = snapshot.equity;

      if (nextStatus !== "ACTIVE" && remainingTrades.length > 0) {
        let remainingPnl = BigInt(0);
        for (const openTrade of remainingTrades) {
          const pnl = calculateTradePnl({
            side: openTrade.side,
            entryPrice: openTrade.entryPrice.toString(),
            markPrice: mark.close.toString(),
            quantity: openTrade.quantity.toString(),
          });
          remainingPnl += moneyToCents(pnl);
          await tx.trade.update({
            where: { id: openTrade.id },
            data: { status: "CLOSED", exitPrice: mark.close, realizedPnl: pnl, closedAt: now },
          });
          await tx.tradeEvent.create({
            data: {
              tradeId: openTrade.id,
              actorUserId: user.id,
              eventType: "AUTO_CLOSED_ON_TERMINAL",
              payload: { exitPrice: mark.close.toString(), realizedPnl: pnl, reason: nextStatus },
            },
          });
        }
        finalBalance = centsToMoney(moneyToCents(snapshot.balance) + remainingPnl);
        finalEquity = finalBalance;
      }

      const closed = await tx.trade.updateMany({
        where: { id: tradeId, accountId, status: "OPEN" },
        data: {
          status: "CLOSED",
          exitPrice: mark.close,
          realizedPnl,
          closedAt: now,
        },
      });
      if (closed.count !== 1) return { error: "وضعیت موقعیت هم‌زمان تغییر کرده است.", status: 409 as const };

      await tx.account.update({
        where: { id: accountId },
        data: { balance: finalBalance, equity: finalEquity, status: nextStatus },
      });
      await tx.tradeEvent.create({
        data: {
          tradeId,
          actorUserId: user.id,
          eventType: "CLOSED",
          payload: {
            exitPrice: mark.close.toString(),
            realizedPnl,
            balance: finalBalance,
            equity: finalEquity,
          },
        },
      });
      await tx.auditLog.create({
        data: {
          actorUserId: user.id,
          action: "SIMULATED_TRADE_CLOSED",
          entityType: "Trade",
          entityId: tradeId,
          metadata: { accountId, replaySequence: account.replayCursor - 1, realizedPnl },
        },
      });

      if (nextStatus !== "ACTIVE") {
        await tx.challengeParticipant.updateMany({
          where: { accountId },
          data: { status: nextStatus, finalReturnPct: calculateReturnPct({ initialBalance: account.initialBalance.toString(), finalBalance }) },
        });
        await tx.auditLog.create({
          data: {
            actorUserId: user.id,
            action: nextStatus === "PASSED" ? "ACCOUNT_PASSED" : "ACCOUNT_FAILED",
            entityType: "Account",
            entityId: accountId,
            metadata: { breachedRules: risk.breachedRules, metrics: risk.metrics },
          },
        });
      }

      return {
        trade: { id: tradeId, status: "CLOSED", exitPrice: displayExitPrice, realizedPnl, closedAt: now.toISOString() },
        account: { balance: finalBalance, equity: finalEquity, status: nextStatus },
        risk,
      };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return NextResponse.json({ error: "درخواست هم‌زمانی رخ داد؛ دوباره تلاش کنید." }, { status: 409 });
    }
    if (error instanceof TypeError || error instanceof RangeError) {
      return NextResponse.json({ error: "مقادیر حساب برای محاسبهٔ معامله معتبر نیست." }, { status: 400 });
    }
    console.error("Simulated trade close failed", error);
    return NextResponse.json({ error: "بستن معاملهٔ شبیه‌سازی‌شده انجام نشد." }, { status: 500 });
  }
}
