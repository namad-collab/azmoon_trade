import { rejectCrossOriginMutation } from "@/lib/request-security";
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isSupportedReplayTimeframe } from "@/lib/replay-validation.js";
import { validateProtectiveOrderLevels } from "@/lib/protective-orders.js";
import { denormalizePriceFromHiddenScale } from "@/lib/price-display.js";

const price = z.string().regex(/^(?:0|[1-9][0-9]{0,9})(?:[.][0-9]{1,10})?$/).nullable();
const schema = z.object({ stopLoss: price, takeProfit: price }).strict();

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string; tradeId: string }> },
) {
  const blocked = rejectCrossOriginMutation(request);
  if (blocked) return blocked;

  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "ابتدا وارد حساب شوید." }, { status: 401 });

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "سطوح حفاظتی معتبر نیستند." }, { status: 400 });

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
      if (!["PUBLISHED", "RUNNING"].includes(challenge.status) || challenge.startsAt > now || challenge.endsAt <= now) {
        return { error: "این آزمون در حال حاضر فعال نیست.", status: 409 as const };
      }
      if (!account.replayTimeframe || !isSupportedReplayTimeframe(account.replayTimeframe) || !challenge.allowedTimeframes.includes(account.replayTimeframe)) {
        return { error: "تایم‌فریم بازپخش حساب معتبر نیست.", status: 409 as const };
      }
      if (account.replayCursor < 1) return { error: "ابتدا حداقل یک کندل دریافت کنید.", status: 409 as const };

      const trade = await tx.trade.findFirst({ where: { id: tradeId, accountId, status: "OPEN" } });
      if (!trade) return { error: "موقعیت باز موردنظر یافت نشد.", status: 404 as const };
      const mark = await tx.challengeReplayCandle.findUnique({
        where: { challengeId_timeframe_sequence: { challengeId: challenge.id, timeframe: account.replayTimeframe, sequence: account.replayCursor - 1 } },
        select: { close: true },
      });
      if (!mark) return { error: "قیمت معتبر بازپخش در دسترس نیست.", status: 409 };

      let stopLoss = parsed.data.stopLoss;
      let takeProfit = parsed.data.takeProfit;
      if (challenge.hidePriceScale && (stopLoss !== null || takeProfit !== null)) {
        const reference = await tx.challengeReplayCandle.findUnique({
          where: { challengeId_timeframe_sequence: { challengeId: challenge.id, timeframe: account.replayTimeframe, sequence: 0 } },
          select: { close: true },
        });
        if (!reference) return { error: "مبنای نمایش قیمت در دسترس نیست.", status: 409 };
        stopLoss = stopLoss === null ? null : denormalizePriceFromHiddenScale(stopLoss, reference.close.toString());
        takeProfit = takeProfit === null ? null : denormalizePriceFromHiddenScale(takeProfit, reference.close.toString());
      }

      try {
        validateProtectiveOrderLevels({
          side: trade.side,
          entryPrice: trade.entryPrice.toString(),
          stopLoss,
          takeProfit,
        });
      } catch {
        return { error: "حد ضرر و حد سود باید در سمت صحیح قیمت ورود قرار بگیرند.", status: 400 as const };
      }

      const updated = await tx.trade.update({
        where: { id: tradeId },
        data: { stopLoss, takeProfit },
      });
      await tx.tradeEvent.create({
        data: {
          tradeId,
          actorUserId: user.id,
          eventType: "PROTECTIVE_ORDERS_UPDATED",
          payload: {
            previousStopLoss: trade.stopLoss?.toString() ?? null,
            previousTakeProfit: trade.takeProfit?.toString() ?? null,
            stopLoss,
            takeProfit,
            replaySequence: account.replayCursor - 1,
            markPrice: mark.close.toString(),
          },
        },
      });
      await tx.auditLog.create({
        data: {
          actorUserId: user.id,
          action: "SIMULATED_TRADE_PROTECTION_UPDATED",
          entityType: "Trade",
          entityId: tradeId,
          metadata: { accountId, replaySequence: account.replayCursor - 1 },
        },
      });
      return { trade: { id: updated.id, stopLoss: updated.stopLoss?.toString() ?? null, takeProfit: updated.takeProfit?.toString() ?? null } };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return NextResponse.json({ error: "درخواست هم‌زمانی رخ داد؛ دوباره تلاش کنید." }, { status: 409 });
    }
    console.error("Protective order update failed", error);
    return NextResponse.json({ error: "به‌روزرسانی حد ضرر و حد سود انجام نشد." }, { status: 500 });
  }
}
