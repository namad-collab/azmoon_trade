import { rejectCrossOriginMutation } from "@/lib/request-security";
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getRiskDayKey } from "@/lib/risk-day.js";
import { calculateAccountSnapshot } from "@/lib/simulation-engine.js";
import { evaluateChallengeRisk } from "@/lib/risk-math.js";
import { calculateTradePnl } from "@/lib/trade-math.js";

const schema = z.object({
  side: z.enum(["LONG", "SHORT"]),
  quantity: z.string().min(1).max(25),
});

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const blocked = rejectCrossOriginMutation(request);
  if (blocked) return blocked;

  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "ابتدا وارد حساب شوید." }, { status: 401 });

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "اطلاعات معامله معتبر نیست." }, { status: 400 });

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
      if (
        !["PUBLISHED", "RUNNING"].includes(challenge.status) ||
        challenge.startsAt > now || challenge.endsAt <= now
      ) {
        return { error: "این آزمون در حال حاضر فعال نیست.", status: 409 as const };
      }
      if (account.replayCursor < 1) {
        return { error: "ابتدا حداقل یک کندل را در نمودار مشاهده کنید.", status: 409 as const };
      }

      const mark = await tx.challengeReplayCandle.findUnique({
        where: {
          challengeId_sequence: {
            challengeId: challenge.id,
            sequence: account.replayCursor - 1,
          },
        },
        select: { close: true, openedAt: true },
      });
      if (!mark) return { error: "قیمت معتبر بازپخش در دسترس نیست.", status: 409 as const };

      const dayKey = getRiskDayKey(mark.openedAt, challenge.riskTimeZone);
      const baseline = await tx.dailyRiskBaseline.findUnique({
        where: { accountId_dayKey: { accountId, dayKey } },
      });
      if (!baseline) {
        return { error: "خط مبنای ریسک روزانه هنوز ثبت نشده است؛ یک کندل دیگر دریافت کنید.", status: 409 as const };
      }

      const openTrades = await tx.trade.findMany({
        where: { accountId, status: "OPEN" },
        select: { id: true, side: true, entryPrice: true, quantity: true },
      });
      const snapshot = calculateAccountSnapshot({
        balance: account.balance.toString(),
        openTrades,
        markPrice: mark.close.toString(),
      });

      // Validate quantity/precision and ensure the server-provided replay price is usable.
      calculateTradePnl({
        side: parsed.data.side,
        entryPrice: mark.close.toString(),
        markPrice: mark.close.toString(),
        quantity: parsed.data.quantity,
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
        openPositions: openTrades.length + 1,
      });

      if (risk.status !== "ACTIVE") {
        const terminalStatus = risk.status === "PASSED" ? "PASSED" : "FAILED";
        await tx.account.update({ where: { id: accountId }, data: { equity: snapshot.equity, status: terminalStatus } });
        await tx.challengeParticipant.updateMany({ where: { accountId }, data: { status: terminalStatus } });
        await tx.auditLog.create({
          data: {
            actorUserId: user.id,
            action: terminalStatus === "PASSED" ? "ACCOUNT_PASSED" : "ACCOUNT_FAILED",
            entityType: "Account",
            entityId: accountId,
            metadata: { breachedRules: risk.breachedRules, metrics: risk.metrics },
          },
        });
        return { error: "با وضعیت فعلی حساب، امکان گشودن موقعیت جدید وجود ندارد.", status: 409 as const };
      }

      const trade = await tx.trade.create({
        data: {
          accountId,
          symbol: account.replaySymbol ?? challenge.symbol,
          timeframe: account.replayTimeframe ?? challenge.allowedTimeframes[0],
          side: parsed.data.side,
          quantity: parsed.data.quantity,
          entryPrice: mark.close,
        },
      });
      await tx.account.update({
        where: { id: accountId },
        data: { balance: snapshot.balance, equity: snapshot.equity },
      });
      await tx.tradeEvent.create({
        data: {
          tradeId: trade.id,
          actorUserId: user.id,
          eventType: "OPENED",
          payload: { entryPrice: mark.close.toString(), quantity: parsed.data.quantity, side: parsed.data.side },
        },
      });
      await tx.auditLog.create({
        data: {
          actorUserId: user.id,
          action: "SIMULATED_TRADE_OPENED",
          entityType: "Trade",
          entityId: trade.id,
          metadata: { accountId, replaySequence: account.replayCursor - 1 },
        },
      });
      return {
        trade: {
          id: trade.id,
          side: trade.side,
          quantity: trade.quantity.toString(),
          entryPrice: trade.entryPrice.toString(),
          status: trade.status,
          openedAt: trade.openedAt.toISOString(),
        },
        account: { balance: snapshot.balance, equity: snapshot.equity },
      };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return NextResponse.json({ error: "درخواست هم‌زمانی رخ داد؛ دوباره تلاش کنید." }, { status: 409 });
    }
    if (error instanceof TypeError || error instanceof RangeError || error instanceof z.ZodError) {
      return NextResponse.json({ error: "حجم یا اطلاعات معامله معتبر نیست." }, { status: 400 });
    }
    console.error("Simulated trade open failed", error);
    return NextResponse.json({ error: "ثبت معاملهٔ شبیه‌سازی‌شده انجام نشد." }, { status: 500 });
  }
}
