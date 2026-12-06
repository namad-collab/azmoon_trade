import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string; participantId: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "ابتدا وارد حساب شوید." }, { status: 401 });

  const { id, participantId } = await context.params;
  try {
    const challenge = await prisma.challenge.findFirst({
      where: {
        id,
        ...(user.role === "ADMIN" ? {} : { createdById: user.id }),
      },
      select: { id: true },
    });
    if (!challenge) {
      return NextResponse.json({ error: "آزمون یافت نشد یا دسترسی گزارش آن را ندارید." }, { status: 404 });
    }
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
            id: true,
            replaySymbol: true,
            replayTimeframe: true,
            trades: {
              select: {
                id: true,
                symbol: true,
                timeframe: true,
                side: true,
                status: true,
                quantity: true,
                entryPrice: true,
                stopLoss: true,
                takeProfit: true,
                exitPrice: true,
                realizedPnl: true,
                openedAt: true,
                closedAt: true,
                events: {
                  select: { id: true, eventType: true, payload: true, createdAt: true },
                  orderBy: { createdAt: "asc" },
                  take: 100,
                },
              },
              orderBy: [{ openedAt: "desc" }],
              take: 2000,
            },
          },
        },
      },
    });
    if (!participant) {
      return NextResponse.json({ error: "شرکت‌کننده‌ای با این مشخصات در آزمون وجود ندارد." }, { status: 404 });
    }

    return NextResponse.json({
      participant: {
        id: participant.id,
        displayName: participant.user.displayName,
        email: participant.user.email,
      },
      account: {
        id: participant.account.id,
        replaySymbol: participant.account.replaySymbol,
        replayTimeframe: participant.account.replayTimeframe,
      },
      trades: participant.account.trades.map((trade) => ({
        id: trade.id,
        symbol: trade.symbol,
        timeframe: trade.timeframe,
        side: trade.side,
        status: trade.status,
        quantity: trade.quantity.toString(),
        entryPrice: trade.entryPrice.toString(),
        stopLoss: trade.stopLoss?.toString() ?? null,
        takeProfit: trade.takeProfit?.toString() ?? null,
        exitPrice: trade.exitPrice?.toString() ?? null,
        realizedPnl: trade.realizedPnl?.toString() ?? null,
        openedAt: trade.openedAt.toISOString(),
        closedAt: trade.closedAt?.toISOString() ?? null,
        events: trade.events.map((event) => ({
          id: event.id.toString(),
          eventType: event.eventType,
          payload: event.payload,
          createdAt: event.createdAt.toISOString(),
        })),
      })),
      limits: { trades: 2000, eventsPerTrade: 100 },
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Organizer participant trade report failed", error);
    return NextResponse.json({ error: "دریافت جزئیات معاملات انجام نشد." }, { status: 500 });
  }
}
