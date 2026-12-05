import { readFile } from "node:fs/promises";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { parseReplayCsv } from "../src/lib/replay-csv.js";

const prisma = new PrismaClient();

async function main() {
  const challengeId = process.argv[2];
  const csvPath = process.argv[3];
  if (!challengeId || !csvPath) {
    throw new Error("Usage: npm run replay:import -- <challenge-uuid> <csv-file>");
  }

  const csv = await readFile(path.resolve(csvPath), "utf8");
  const rows = parseReplayCsv(csv);

  await prisma.$transaction(async (tx) => {
    const challenge = await tx.challenge.findUnique({
      where: { id: challengeId },
      select: {
        id: true,
        status: true,
        allowedTimeframes: true,
        _count: { select: { participants: true, accounts: true } },
      },
    });
    if (!challenge) throw new Error("Challenge not found");
    if (!["DRAFT", "PENDING_REVIEW"].includes(challenge.status)) {
      throw new Error("Replay data can only be imported before a challenge is published");
    }
    if (challenge._count.participants !== 0 || challenge._count.accounts !== 0) {
      throw new Error("Replay data cannot be replaced after an account or participant exists");
    }
    if (!challenge.allowedTimeframes[0]) throw new Error("Challenge has no configured timeframe");

    // Replace is allowed only before publication and before enrollment. All
    // deletes, inserts, and the audit record commit or roll back together.
    await tx.challengeReplayCandle.deleteMany({ where: { challengeId } });
    for (let offset = 0; offset < rows.length; offset += 1000) {
      await tx.challengeReplayCandle.createMany({
        data: rows.slice(offset, offset + 1000).map((row) => ({
          challengeId,
          ...row,
        })),
      });
    }
    await tx.auditLog.create({
      data: {
        action: "REPLAY_DATASET_IMPORTED",
        entityType: "Challenge",
        entityId: challengeId,
        metadata: {
          rowCount: rows.length,
          timeframe: challenge.allowedTimeframes[0],
          firstCandleAt: rows[0].openedAt.toISOString(),
          lastCandleAt: rows[rows.length - 1].openedAt.toISOString(),
          sourceFileName: path.basename(csvPath),
        },
      },
    });
  }, {
    isolationLevel: "Serializable",
    maxWait: 10_000,
    timeout: 120_000,
  });

  process.stdout.write(JSON.stringify({
    success: true,
    challengeId,
    rowCount: rows.length,
    firstCandleAt: rows[0].openedAt.toISOString(),
    lastCandleAt: rows[rows.length - 1].openedAt.toISOString(),
  }, null, 2) + "\n");
}

main()
  .catch((error) => {
    process.stderr.write("Replay import failed: " + error.message + "\n");
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
