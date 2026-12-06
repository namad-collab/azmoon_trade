import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { Prisma, PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const suffix = randomUUID();
const email = `integration-${suffix}@example.invalid`;
let userId;
let challengeId;
const accountIds = [];
const rateLimitKeys = [];

async function cleanup() {
  if (rateLimitKeys.length) await prisma.rateLimitBucket.deleteMany({ where: { key: { in: rateLimitKeys } } });
  if (challengeId) {
    const accounts = await prisma.account.findMany({ where: { challengeId }, select: { id: true } });
    const ids = accounts.map((account) => account.id);
    if (ids.length) {
      await prisma.dailyRiskBaseline.deleteMany({ where: { accountId: { in: ids } } });
    }
    await prisma.challengeParticipant.deleteMany({ where: { challengeId } });
    await prisma.account.deleteMany({ where: { challengeId } });
    await prisma.challengeReplayCandle.deleteMany({ where: { challengeId } });
    await prisma.challenge.deleteMany({ where: { id: challengeId } });
  }
  if (userId) await prisma.user.deleteMany({ where: { id: userId } });
}

try {
  const user = await prisma.user.create({
    data: { email, passwordHash: "integration-only", displayName: "Integration Test" },
    select: { id: true },
  });
  userId = user.id;

  const now = new Date();
  const challenge = await prisma.challenge.create({
    data: {
      createdById: userId,
      title: "Integration fixture",
      description: "Temporary CI fixture",
      status: "DRAFT",
      symbol: "EURUSD",
      allowedTimeframes: ["M1", "M5"],
      startingBalance: "10000.00",
      startsAt: new Date(now.getTime() - 60_000),
      endsAt: new Date(now.getTime() + 3_600_000),
      profitTargetPct: "5.000",
      dailyLossLimitPct: "5.000",
      totalLossLimitPct: "10.000",
    },
    select: { id: true },
  });
  challengeId = challenge.id;

  const enroll = () => prisma.$transaction(async (tx) => {
    const account = await tx.account.create({
      data: {
        userId,
        challengeId,
        mode: "EXAM",
        initialBalance: "10000.00",
        balance: "10000.00",
        equity: "10000.00",
        replaySymbol: "EURUSD",
        replayTimeframe: "M1",
      },
      select: { id: true },
    });
    await tx.challengeParticipant.create({
      data: { challengeId, userId, accountId: account.id, status: "ACTIVE" },
    });
    return account.id;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

  const enrollmentResults = await Promise.allSettled([enroll(), enroll()]);
  const successfulEnrollments = enrollmentResults.filter((result) => result.status === "fulfilled");
  const rejectedEnrollments = enrollmentResults.filter((result) => result.status === "rejected");
  assert.equal(successfulEnrollments.length, 1, "exactly one concurrent enrollment must succeed");
  assert.equal(rejectedEnrollments.length, 1, "the competing enrollment must be rejected");
  const expectedConflict = rejectedEnrollments[0].reason;
  assert(
    expectedConflict instanceof Prisma.PrismaClientKnownRequestError &&
      ["P2002", "P2034"].includes(expectedConflict.code),
    "the losing enrollment must fail through a database uniqueness or serialization conflict",
  );
  accountIds.push(successfulEnrollments[0].value);

  const participantCount = await prisma.challengeParticipant.count({ where: { challengeId, userId } });
  const accountCount = await prisma.account.count({ where: { challengeId, userId } });
  assert.equal(participantCount, 1);
  assert.equal(accountCount, 1);

  const accountId = accountIds[0];
  const dayKey = now.toISOString().slice(0, 10);
  const baselineWrites = await prisma.dailyRiskBaseline.createMany({
    data: [
      { accountId, dayKey, baselineEquity: "10000.00" },
      { accountId, dayKey, baselineEquity: "9999.00" },
    ],
    skipDuplicates: true,
  });
  assert.equal(baselineWrites.count, 1, "account/day baseline must be unique");
  assert.equal(await prisma.dailyRiskBaseline.count({ where: { accountId, dayKey } }), 1);

  const firstTime = new Date(now.getTime() - 120_000);
  await prisma.challengeReplayCandle.createMany({
    data: [
      { challengeId, timeframe: "M1", sequence: 0, openedAt: firstTime, open: "1.10000", high: "1.10100", low: "1.09900", close: "1.10050" },
      { challengeId, timeframe: "M1", sequence: 1, openedAt: new Date(firstTime.getTime() + 60_000), open: "1.10050", high: "1.10200", low: "1.10000", close: "1.10150" },
      { challengeId, timeframe: "M5", sequence: 0, openedAt: firstTime, open: "1.10000", high: "1.10100", low: "1.09900", close: "1.10050" },
      { challengeId, timeframe: "M5", sequence: 1, openedAt: new Date(firstTime.getTime() + 300_000), open: "1.10050", high: "1.10200", low: "1.10000", close: "1.10150" },
    ],
  });
  const contiguous = await prisma.challengeReplayCandle.aggregate({
    where: { challengeId, timeframe: "M1" },
    _count: { _all: true },
    _min: { sequence: true },
    _max: { sequence: true },
  });
  assert.equal(contiguous._count._all, 2);
  assert.equal(contiguous._min.sequence, 0);
  assert.equal(contiguous._max.sequence, 1);
  assert.equal(contiguous._count._all, contiguous._max.sequence + 1);

  await prisma.challengeReplayCandle.delete({ where: { challengeId_timeframe_sequence: { challengeId, timeframe: "M1", sequence: 1 } } });
  await prisma.challengeReplayCandle.create({
    data: {
      challengeId,
      timeframe: "M1",
      sequence: 2,
      openedAt: new Date(firstTime.getTime() + 120_000),
      open: "1.10150",
      high: "1.10300",
      low: "1.10100",
      close: "1.10250",
    },
  });
  const gapped = await prisma.challengeReplayCandle.aggregate({
    where: { challengeId, timeframe: "M1" },
    _count: { _all: true },
    _min: { sequence: true },
    _max: { sequence: true },
  });
  assert.equal(gapped._min.sequence, 0);
  assert.equal(gapped._max.sequence, 2);
  assert.notEqual(gapped._count._all, gapped._max.sequence + 1, "a sequence gap must fail the publication/enrollment contiguity rule");
  const independentM5 = await prisma.challengeReplayCandle.aggregate({
    where: { challengeId, timeframe: "M5" }, _count: { _all: true },
    _min: { sequence: true }, _max: { sequence: true },
  });
  assert.equal(independentM5._count._all, 2);
  assert.equal(independentM5._min.sequence, 0);
  assert.equal(independentM5._max.sequence, 1);
  assert.equal(independentM5._count._all, independentM5._max.sequence + 1,
    "an M1 gap must not affect the independent M5 dataset");

  // Exercise the same atomic PostgreSQL UPSERT used by the application limiter.
  // Concurrent calls must each receive a unique, monotonically increasing count.
  const rateKey = createHash("sha256").update("integration-rate-limit-" + suffix).digest("hex");
  rateLimitKeys.push(rateKey);
  const rateNow = new Date();
  const rateWindowMs = 60_000;
  const rateCutoff = new Date(rateNow.getTime() - rateWindowMs);
  const rateExpiry = new Date(rateNow.getTime() + rateWindowMs);
  const consumeBucket = () => prisma.$queryRaw`
    INSERT INTO "RateLimitBucket" ("key", "windowStartedAt", "count", "expiresAt")
    VALUES (${rateKey}, ${rateNow}, 1, ${rateExpiry})
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE WHEN "RateLimitBucket"."windowStartedAt" <= ${rateCutoff}
        THEN 1 ELSE "RateLimitBucket"."count" + 1 END,
      "windowStartedAt" = CASE WHEN "RateLimitBucket"."windowStartedAt" <= ${rateCutoff}
        THEN ${rateNow} ELSE "RateLimitBucket"."windowStartedAt" END,
      "expiresAt" = CASE WHEN "RateLimitBucket"."windowStartedAt" <= ${rateCutoff}
        THEN ${rateExpiry} ELSE "RateLimitBucket"."expiresAt" END
    RETURNING "count"
  `;
  const concurrentHits = await Promise.all(Array.from({ length: 12 }, () => consumeBucket()));
  const observedCounts = concurrentHits.map((rows) => Number(rows[0].count)).sort((a, b) => a - b);
  assert.deepEqual(observedCounts, Array.from({ length: 12 }, (_, index) => index + 1));
  assert.equal(observedCounts.filter((count) => count <= 5).length, 5,
    "a limit of five must allow exactly five concurrent requests");

  await prisma.rateLimitBucket.update({
    where: { key: rateKey },
    data: {
      windowStartedAt: new Date(rateNow.getTime() - rateWindowMs - 1),
      count: 99,
    },
  });
  const resetHit = await consumeBucket();
  assert.equal(Number(resetHit[0].count), 1, "an expired rate-limit window must reset atomically");

  process.stdout.write("Database integration checks passed: concurrent enrollment, unique daily baseline, independent M1/M5 replay sequences, gap isolation and atomic concurrent rate limiting.\\n");
} finally {
  try {
    await cleanup();
  } finally {
    await prisma.$disconnect();
  }
}
