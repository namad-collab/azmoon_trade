import { rejectCrossOriginMutation } from "@/lib/request-security";
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

class ChallengeUnavailableError extends Error {}
class ParticipantAlreadyJoinedError extends Error {}
class ReplayDatasetUnavailableError extends Error {}

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const blocked = rejectCrossOriginMutation(request);
  if (blocked) return blocked;

  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "ابتدا وارد حساب شوید." }, { status: 401 });
  }

  const { id } = await context.params;

  try {
    const result = await prisma.$transaction(async (tx) => {
      // Re-read eligibility inside the transaction so a stale preflight read
      // cannot authorize joining after an organizer/admin changes the challenge.
      const challenge = await tx.challenge.findUnique({ where: { id } });
      const now = new Date();
      if (
        !challenge ||
        !["PUBLISHED", "RUNNING"].includes(challenge.status) ||
        challenge.startsAt > now ||
        challenge.endsAt <= now
      ) {
        throw new ChallengeUnavailableError();
      }

      const replayDataset = await tx.challengeReplayCandle.aggregate({
        where: { challengeId: id },
        _count: { _all: true },
        _min: { sequence: true },
        _max: { sequence: true },
      });
      const replayCount = replayDataset._count._all;
      const firstSequence = replayDataset._min.sequence;
      const lastSequence = replayDataset._max.sequence;
      // Unique integer sequences plus min=0 and count=max+1 prove there are no gaps.
      if (
        replayCount === 0 ||
        firstSequence !== 0 ||
        lastSequence === null ||
        replayCount !== lastSequence + 1
      ) {
        throw new ReplayDatasetUnavailableError();
      }

      const existing = await tx.challengeParticipant.findUnique({
        where: { challengeId_userId: { challengeId: id, userId: user.id } },
      });
      if (existing) {
        throw new ParticipantAlreadyJoinedError();
      }

      const account = await tx.account.create({
        data: {
          userId: user.id,
          challengeId: id,
          mode: "EXAM",
          initialBalance: challenge.startingBalance,
          balance: challenge.startingBalance,
          equity: challenge.startingBalance,
          replaySymbol: challenge.symbol,
          replayTimeframe: challenge.allowedTimeframes[0],
          replayCursor: 0,
        },
      });
      const participant = await tx.challengeParticipant.create({
        data: { challengeId: id, userId: user.id, accountId: account.id, status: "ACTIVE" },
      });
      await tx.auditLog.create({
        data: { actorUserId: user.id, action: "CHALLENGE_JOINED", entityType: "Challenge", entityId: id },
      });
      return { account, participant };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    return NextResponse.json({
      account: {
        id: result.account.id,
        mode: result.account.mode,
        status: result.account.status,
        initialBalance: result.account.initialBalance,
        balance: result.account.balance,
        equity: result.account.equity,
      },
      participant: result.participant,
    }, { status:  201 });
  } catch (error) {
    if (error instanceof ChallengeUnavailableError) {
      return NextResponse.json({ error: "این آزمون در حال حاضر قابل ثبت‌نام نیست." }, { status: 404 });
    }
    if (error instanceof ReplayDatasetUnavailableError) {
      return NextResponse.json({ error: "دادهٔ تاریخی این آزمون هنوز آماده نیست." }, { status: 409 });
    }
    if (error instanceof ParticipantAlreadyJoinedError) {
      return NextResponse.json({ error: "قبلاً در این آزمون ثبت‌نام کرده‌اید." }, { status: 409 });
    }
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      (error.code === "P2002" || error.code === "P2034")
    ) {
      return NextResponse.json({ error: "قبلاً در این آزمون ثبت‌نام کرده‌اید یا درخواست هم‌زمانی رخ داده است." }, { status: 409 });
    }
    console.error("Challenge join failed", error);
    return NextResponse.json({ error: "ثبت‌نام انجام نشد؛ خطای داخلی رخ داده است." }, { status: 500 });
  }
}
