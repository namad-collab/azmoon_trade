import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { calculateTradePnl } from "@/lib/trade-math.js";
import { normalizePriceForHiddenScale } from "@/lib/price-display.js";

export const dynamic = "force-dynamic";

function csvCell(value: unknown) {
  const raw = value === null || value === undefined ? "" : String(value);
  const safe = /^\s*[=+@-]/.test(raw) && !/^-?\d+(?:\.\d+)?$/.test(raw) ? "'" + raw : raw;
  return '"' + safe.replace(/"/g, '""') + '"';
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string; participantId: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "ابتدا وارد حساب شوید." }, { status: 401 });

  const { id, participantId } = await context.params;
  try {
    const challenge = await prisma.challenge.findFirst({
      where: { id, ...(user.role === "ADMIN" ? {} : { createdById: user.id }) },
      select: { id: true, hidePriceScale: true },
    });
    if (!challenge) return NextResponse.json({ error: "آزمون یافت نشد یا دسترسی گزارش آن را ندارید." }, { status: 404 });
    if (user.role !== "ADMIN" && (user.role !== "ORGANIZER" || !user.organizerApprovedAt)) {
      return NextResponse.json({ error: "دسترسی برگزارکننده تأیید نشده است." }, { status: 403 });
    }

    const participant = await prisma.challengeParticipant.findFirst({
      where: { id: participantId, challengeId: id },
      select: {
        id: true,
        user: { select: { displayName: true, email: true } },
        account: {
          select: {
            id: true, replaySymbol: true, replayTimeframe: true, replayCursor: true,
            trades: {
              select: {
                id: true, symbol: true, timeframe: true, side: true, status: true,
                quantity: true, entryPrice: true, stopLoss: true, takeProfit: true,
                exitPrice: true, realizedPnl: true, openedAt: true, closedAt: true,
                events: {
                  select: { id: true, eventType: true, payload: true, createdAt: true },
                  orderBy: { createdAt: "asc" }, take: 100,
                },
              },
              orderBy: { openedAt: "desc" }, take: 2000,
            },
          },
        },
      },
    });
    if (!participant) return NextResponse.json({ error: "شرکت‌کننده‌ای با این مشخصات در آزمون وجود ندارد." }, { status: 404 });

    const account = participant.account;
    let markPrice: string | null = null;
    let markAt: string | null = null;
    if (account.replayTimeframe && account.replayCursor > 0) {
      const mark = await prisma.challengeReplayCandle.findUnique({
        where: { challengeId_timeframe_sequence: { challengeId: id, timeframe: account.replayTimeframe, sequence: account.replayCursor - 1 } },
        select: { close: true, openedAt: true },
      });
      if (mark) { markPrice = mark.close.toString(); markAt = mark.openedAt.toISOString(); }
    }
    let referencePrice: string | null = null;
    if (challenge.hidePriceScale && account.replayTimeframe && account.replayCursor > 0) {
      const reference = await prisma.challengeReplayCandle.findUnique({
        where: { challengeId_timeframe_sequence: { challengeId: id, timeframe: account.replayTimeframe, sequence: 0 } },
        select: { close: true },
      });
      referencePrice = reference?.close.toString() ?? null;
      if (!referencePrice) return NextResponse.json({ error: "مبنای نمایش قیمت در دسترس نیست." }, { status: 409 });
    }

    const trades = account.trades.map((trade) => {
      const unrealizedPnl = trade.status === "OPEN" && markPrice
        ? calculateTradePnl({ side: trade.side, entryPrice: trade.entryPrice.toString(), markPrice, quantity: trade.quantity.toString() })
        : null;
      const displayPrice = (value: { toString(): string } | null) => {
        if (value === null) return null;
        const raw = value.toString();
        return challenge.hidePriceScale && referencePrice ? normalizePriceForHiddenScale(raw, referencePrice) : raw;
      };
      return {
        id: trade.id, symbol: trade.symbol, timeframe: trade.timeframe, side: trade.side,
        status: trade.status, quantity: trade.quantity.toString(),
        entryPrice: displayPrice(trade.entryPrice), stopLoss: displayPrice(trade.stopLoss),
        takeProfit: displayPrice(trade.takeProfit), exitPrice: displayPrice(trade.exitPrice),
        realizedPnl: trade.realizedPnl?.toString() ?? null, unrealizedPnl,
        openedAt: trade.openedAt.toISOString(), closedAt: trade.closedAt?.toISOString() ?? null,
        events: trade.events.map((event) => ({
          id: event.id.toString(), eventType: event.eventType, payload: event.payload,
          createdAt: event.createdAt.toISOString(),
        })),
      };
    });

    if (new URL(request.url).searchParams.get("format") === "csv") {
      const columns = ["symbol","timeframe","side","status","quantity","entryPrice","stopLoss","takeProfit","exitPrice","realizedPnl","unrealizedPnl","openedAt","closedAt","eventCount"];
      const rows = trades.map((trade) => columns.map((key) => key === "eventCount"
        ? csvCell(trade.events.length)
        : csvCell(trade[key as keyof typeof trade])).join(","));
      return new NextResponse("\uFEFF" + [columns.join(","), ...rows].join("\r\n"), {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": 'attachment; filename="participant-trades.csv"',
          "Cache-Control": "no-store",
        },
      });
    }

    return NextResponse.json({
      participant: { id: participant.id, displayName: participant.user.displayName, email: participant.user.email },
      account: { id: account.id, replaySymbol: account.replaySymbol, replayTimeframe: account.replayTimeframe, replayCursor: account.replayCursor },
      mark: markPrice ? { price: challenge.hidePriceScale && referencePrice ? normalizePriceForHiddenScale(markPrice, referencePrice) : markPrice, at: markAt, sequence: account.replayCursor - 1 } : null,
      trades,
      limits: { trades: 2000, eventsPerTrade: 100 },
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Organizer participant trade report failed", error);
    return NextResponse.json({ error: "دریافت جزئیات معاملات انجام نشد." }, { status: 500 });
  }
}
