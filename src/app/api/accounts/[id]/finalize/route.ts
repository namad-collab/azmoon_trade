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

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const blocked = rejectCrossOriginMutation(request);
  if (blocked) return blocked;

  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "ابتدا وارد حساب شوید." }, { status: 401 });

  const { id: accountId } = await context.params;
  const now = new Date();

  try {
    const result = await prisma.$transaction(async (tx) => {
      const account = await tx.account.findFirst({
        where: { id: accountId, userId: user.id, mode: "EXAM", status: "ACTIVE" },
        include: { challenge: true },
      });
      if (!account?.challenge) return { error: "حساب آزمون فعال یافت نشد.", status: 404 as const };

      const challenge = account.challenge;
      if (!["PUBLISHED", "RUNNING", "FINISHED"].includes(challenge.status)) {
        return { error: "وضعیت آزمون اجازهٔ نهایی‌سازی حساب را نمی‌دهد.", status: 409 as const };
      }
      if (!account.replayTimeframe || !isSupportedReplayTimeframe(account.replayTimeframe) || !challenge.allowedTimeframes.includes(account.replayTimeframe)) {
        return { error: "تایم‌فریم بازپخش حساب معتبر نیست.", status: 409 as const };
      }
      if (account.replayCursor < 1) {
        return { error: "برای این حساب هنوز کندلی مشاهده نشده است.", status: 409 as const };
      }

      const nextCandle = await tx.challengeReplayCandle.findUnique({
        where: {
          challengeId_timeframe_sequence: { challengeId: challenge.id, timeframe: account.replayTimeframe!, sequence: account.replayCursor },
        },
        select: { sequence: true },
      });
      const challengeEnded = challenge.status === "FINISHED" || challenge.endsAt <= now;
      if (!challengeEnded && nextCandle) {
        return { error: "آزمون هنوز ادامه دارد و دادهٔ بازپخش دیگری موجود است.", status: 409 as const };
      }

      const lastCandle = await tx.challengeReplayCandle.findUnique({
        where: {
          challengeId_timeframe_sequence: { challengeId: challenge.id, timeframe: account.replayTimeframe!, sequence: account.replayCursor - 1 },
        },
        select: { close: true, openedAt: true },
      });
      if (!lastCandle) return { error: "آخرین قیمت معتبر بازپخش یافت نشد.", status: 409 as const };

      const dayKey = getRiskDayKey(lastCandle.openedAt, challenge.riskTimeZone);
      const baseline = await tx.dailyRiskBaseline.findUnique({
        where: { accountId_dayKey: { accountId, dayKey } },
      });
      if (!baseline) {
        return { error: "خط مبنای ریسک روزانه حساب موجود نیست؛ نهایی‌سازی متوقف شد.", status: 409 as const };
      }

      const openTrades = await tx.trade.findMany({
        where: { accountId, status: "OPEN" },
        select: { id: true, side: true, entryPrice: true, quantity: true },
      });
      const snapshot = calculateAccountSnapshot({
        balance: account.balance.toString(),
        openTrades: openTrades.map((trade) => ({
          ...trade,
          entryPrice: trade.entryPrice.toString(),
          quantity: trade.quantity.toString(),
        })),
        markPrice: lastCandle.close.toString(),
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
        openPositions: openTrades.length,
      });

      const finalStatus = risk.status === "PASSED" ? "PASSED" : "FAILED";
      let realizedTotal = BigInt(0);
      for (const trade of openTrades) {
        const realizedPnl = calculateTradePnl({
          side: trade.side,
          entryPrice: trade.entryPrice.toString(),
          markPrice: lastCandle.close.toString(),
          quantity: trade.quantity.toString(),
        });
        realizedTotal += moneyToCents(realizedPnl);
        await tx.trade.update({
          where: { id: trade.id },
          data: {
            status: "CLOSED",
            exitPrice: lastCandle.close,
            realizedPnl,
            closedAt: now,
          },
        });
        await tx.tradeEvent.create({
          data: {
            tradeId: trade.id,
            actorUserId: user.id,
            eventType: "AUTO_CLOSED_ON_FINALIZE",
            payload: { exitPrice: lastCandle.close.toString(), realizedPnl, reason: finalStatus },
          },
        });
      }

      const finalBalance = centsToMoney(moneyToCents(account.balance.toString()) + realizedTotal);
      await tx.account.update({
        where: { id: accountId },
        data: { balance: finalBalance, equity: finalBalance, status: finalStatus },
      });
      await tx.challengeParticipant.updateMany({
        where: { accountId },
        data: { status: finalStatus, finalReturnPct: calculateReturnPct({ initialBalance: account.initialBalance.toString(), finalBalance }) },
      });
      await tx.auditLog.create({
        data: {
          actorUserId: user.id,
          action: "ACCOUNT_FINALIZED",
          entityType: "Account",
          entityId: accountId,
          metadata: {
            finalStatus,
            reason: challengeEnded ? "CHALLENGE_ENDED" : "REPLAY_DATA_EXHAUSTED",
            finalBalance,
            replayCursor: account.replayCursor,
            breachedRules: risk.breachedRules,
            metrics: risk.metrics,
          },
        },
      });

      return {
        account: { id: accountId, status: finalStatus, balance: finalBalance, equity: finalBalance },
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
      return NextResponse.json({ error: "اطلاعات حساب برای نهایی‌سازی معتبر نیست." }, { status: 400 });
    }
    console.error("Account finalization failed", error);
    return NextResponse.json({ error: "نهایی‌سازی حساب انجام نشد." }, { status: 500 });
  }
}
