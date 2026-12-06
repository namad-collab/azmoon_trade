import { rejectCrossOriginMutation } from "@/lib/request-security";
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isSupportedReplayTimeframe } from "@/lib/replay-validation.js";

const schema = z.object({ timeframe: z.string().refine(isSupportedReplayTimeframe) }).strict();

export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const blocked = rejectCrossOriginMutation(request);
  if (blocked) return blocked;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "ابتدا وارد حساب شوید." }, { status: 401 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "تایم‌فریم انتخاب‌شده معتبر نیست." }, { status: 400 });
  const { id } = await context.params;

  try {
    const result = await prisma.$transaction(async (tx) => {
      const account = await tx.account.findFirst({
        where: { id, userId: user.id, mode: "EXAM", status: "ACTIVE" },
        include: { challenge: true },
      });
      if (!account?.challenge) return { error: "حساب آزمون فعال یافت نشد.", status: 404 as const };
      if (!account.challenge.allowedTimeframes.includes(parsed.data.timeframe)) {
        return { error: "این تایم‌فریم در تنظیمات آزمون فعال نشده است.", status: 400 as const };
      }
      if (account.replayTimeframe === parsed.data.timeframe) {
        return { timeframe: parsed.data.timeframe, replayCursor: account.replayCursor };
      }
      const openTrades = await tx.trade.count({ where: { accountId: id, status: "OPEN" } });
      if (openTrades > 0) {
        return { error: "برای تغییر تایم‌فریم، ابتدا موقعیت‌های باز را ببندید تا منطق حد ضرر و حد سود روی دادهٔ هم‌تایم‌فریم اجرا شود.", status: 409 as const };
      }

      let replayCursor = 0;
      if (account.replayCursor > 0 && account.replayTimeframe) {
        const lastVisible = await tx.challengeReplayCandle.findUnique({
          where: { challengeId_timeframe_sequence: { challengeId: account.challengeId!, timeframe: account.replayTimeframe, sequence: account.replayCursor - 1 } },
          select: { openedAt: true },
        });
        if (lastVisible) {
          const matching = await tx.challengeReplayCandle.findFirst({
            where: { challengeId: account.challengeId!, timeframe: parsed.data.timeframe, openedAt: { lte: lastVisible.openedAt } },
            orderBy: { openedAt: "desc" },
            select: { sequence: true },
          });
          replayCursor = matching ? matching.sequence + 1 : 0;
        }
      }
      const updated = await tx.account.update({
        where: { id },
        data: { replayTimeframe: parsed.data.timeframe, replayCursor, replaySymbol: account.challenge.symbol, lastReplayStepAt: null },
        select: { replayTimeframe: true, replayCursor: true },
      });
      await tx.auditLog.create({
        data: { actorUserId: user.id, action: "REPLAY_TIMEFRAME_CHANGED", entityType: "Account", entityId: id, metadata: { from: account.replayTimeframe, to: parsed.data.timeframe, replayCursor } },
      });
      return { timeframe: updated.replayTimeframe, replayCursor: updated.replayCursor };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return NextResponse.json({ error: "درخواست هم‌زمانی رخ داد؛ دوباره تلاش کنید." }, { status: 409 });
    }
    console.error("Replay timeframe change failed", error);
    return NextResponse.json({ error: "تغییر تایم‌فریم انجام نشد." }, { status: 500 });
  }
}
