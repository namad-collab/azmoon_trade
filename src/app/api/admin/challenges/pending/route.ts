import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const admin = await getCurrentUser();
  if (!admin || admin.role !== "ADMIN") {
    return NextResponse.json({ error: "دسترسی مدیر لازم است." }, { status: 403 });
  }

  const challenges = await prisma.challenge.findMany({
    where: { status: "PENDING_REVIEW" },
    select: {
      id: true,
      title: true,
      description: true,
      symbol: true,
      allowedTimeframes: true,
      startingBalance: true,
      startsAt: true,
      endsAt: true,
      createdAt: true,
      creator: { select: { id: true, email: true, displayName: true } },
    },
    orderBy: { createdAt: "asc" },
    take: 100,
  });

  const datasetRows = challenges.length === 0 ? [] : await prisma.challengeReplayCandle.groupBy({
    by: ["challengeId", "timeframe"],
    where: { challengeId: { in: challenges.map((challenge) => challenge.id) } },
    _count: { _all: true },
  });
  const datasetCounts = new Map(
    datasetRows.map((row) => [row.challengeId + ":" + row.timeframe, row._count._all]),
  );

  return NextResponse.json({
    challenges: challenges.map((challenge) => ({
      ...challenge,
      datasetCounts: Object.fromEntries(
        challenge.allowedTimeframes.map((timeframe) => [
          timeframe,
          datasetCounts.get(challenge.id + ":" + timeframe) ?? 0,
        ]),
      ),
    })),
  });
}
