import { rejectCrossOriginMutation } from "@/lib/request-security";
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isSupportedReplayTimeframe } from "@/lib/replay-validation.js";
import { getRiskDayKey } from "@/lib/risk-day.js";
import { calculateAccountSnapshot } from "@/lib/simulation-engine.js";
import { evaluateChallengeRisk } from "@/lib/risk-math.js";
import { calculateTradePnl } from "@/lib/trade-math.js";
import { normalizePriceForHiddenScale, denormalizePriceFromHiddenScale } from "@/lib/price-display.js";
import { validateProtectiveOrderLevels } from "@/lib/protective-orders.js";

const schema = z.object({
  side: z.enum(["LONG", "SHORT"]),
  quantity: z.string().regex(/^(?:0|[1-9][0-9]{0,11})(?:[.][0-9]{1,6})?$/).optional(),
  riskPercent: z.string().regex(/^(?:0|[1-9][0-9]{0,2})(?:[.][0-9]{1,4})?$/).nullable().optional(),
  stopLoss: z.string().regex(/^(?:0|[1-9][0-9]{0,9})(?:[.][0-9]{1,10})?$/).optional().nullable(),
  takeProfit: z.string().regex(/^(?:0|[1-9][0-9]{0,9})(?:[.][0-9]{1,10})?$/).optional().nullable(),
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
      if (challenge.maxOpenPositions !== null && openTrades.length >= challenge.maxOpenPositions) {
        return { error: "به سقف موقعیت‌های باز این آزمون رسیده‌اید.", status: 409 as const };
      }

      const snapshot = calculateAccountSnapshot({
        balance: account.balance.toString(),
        openTrades: openTrades.map((trade) => ({ ...trade, entryPrice: trade.entryPrice.toString(), quantity: trade.quantity.toString() })),
        markPrice: mark.close.toString(),
      });

      let referencePrice: string | null = null;
      if (challenge.hidePriceScale) {
        const reference = await tx.challengeReplayCandle.findUnique({
          where: { challengeId_timeframe_sequence: { challengeId: challenge.id, timeframe: account.replayTimeframe!, sequence: 0 } },
          select: { close: true },
        });
        if (!reference) return { error: "مبنای نمایش قیمت در دسترس نیست.", status: 409 as const };
        referencePrice = reference.close.toString();
      }
      const stopLoss = parsed.data.stopLoss == null ? null : referencePrice
        ? denormalizePriceFromHiddenScale(parsed.data.stopLoss, referencePrice)
        : parsed.data.stopLoss;
      const takeProfit = parsed.data.takeProfit == null ? null : referencePrice
        ? denormalizePriceFromHiddenScale(parsed.data.takeProfit, referencePrice)
        : parsed.data.takeProfit;
      let quantity = parsed.data.quantity ?? "1";
      if (parsed.data.riskPercent) {
        if (!stopLoss) return { error: "برای محاسبه حجم بر اساس درصد اکوییتی، حد ضرر لازم است.", status: 400 as const };
        const distance = new Prisma.Decimal(mark.close.toString()).minus(stopLoss).abs();
        if (distance.lte(0) || new Prisma.Decimal(parsed.data.riskPercent).lte(0)) {
          return { error: "درصد ریسک و فاصله حد ضرر باید بزرگ‌تر از صفر باشند.", status: 400 as const };
        }
        quantity = new Prisma.Decimal(snapshot.equity)
          .mul(parsed.data.riskPercent)
          .div(100)
          .div(distance)
          .toDecimalPlaces(6, Prisma.Decimal.ROUND_DOWN)
          .toFixed(6);
        if (new Prisma.Decimal(quantity).lte(0)) {
          return { error: "حجم محاسبه‌شده کمتر از دقت مجاز سامانه است؛ درصد ریسک یا فاصله حد ضرر را تغییر دهید.", status: 400 as const };
        }
      }

      // Validate server-derived quantity and the server-provided replay price.
      calculateTradePnl({
        side: parsed.data.side,
        entryPrice: mark.close.toString(),
        markPrice: mark.close.toString(),
        quantity,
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

      if (risk.status !== "ACTIVE") {
        return { error: "وضعیت فعلی حساب اجازهٔ گشودن موقعیت جدید را نمی‌دهد؛ کندل بعدی وضعیت آزمون را نهایی می‌کند.", status: 409 as const };
      }

      const displayEntryPrice = referencePrice
        ? normalizePriceForHiddenScale(mark.close.toString(), referencePrice)
        : mark.close.toString();

      const entryPrice = mark.close.toString();
      try {
        validateProtectiveOrderLevels({ side: parsed.data.side, entryPrice, stopLoss, takeProfit });
      } catch {
        return { error: "حد ضرر و حد سود باید در سمت صحیح قیمت ورود قرار بگیرند.", status: 400 as const };
      }

      const trade = await tx.trade.create({
        data: {
          accountId,
          symbol: account.replaySymbol ?? challenge.symbol,
          timeframe: account.replayTimeframe,
          side: parsed.data.side,
          quantity,
          entryPrice: mark.close,
          stopLoss,
          takeProfit,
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
          payload: { entryPrice: mark.close.toString(), quantity, side: parsed.data.side, stopLoss, takeProfit, riskPercent: parsed.data.riskPercent ?? null, candleTime: mark.openedAt.toISOString(), candleSequence: account.replayCursor - 1, execution: "LAST_VISIBLE_CANDLE_CLOSE" },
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
          entryPrice: displayEntryPrice,
          stopLoss: trade.stopLoss?.toString() ?? null,
          takeProfit: trade.takeProfit?.toString() ?? null,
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
