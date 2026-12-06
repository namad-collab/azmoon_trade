import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const [tables] = await prisma.$queryRaw`
    SELECT
      to_regclass('public."User"') IS NOT NULL AS "user",
      to_regclass('public."Challenge"') IS NOT NULL AS "challenge",
      to_regclass('public."Account"') IS NOT NULL AS "account",
      to_regclass('public."Trade"') IS NOT NULL AS "trade",
      to_regclass('public."TradeEvent"') IS NOT NULL AS "tradeEvent",
      to_regclass('public."DailyRiskBaseline"') IS NOT NULL AS "dailyRiskBaseline",
      to_regclass('public."ChallengeReplayCandle"') IS NOT NULL AS "challengeReplayCandle",
      to_regclass('public."AuditLog"') IS NOT NULL AS "auditLog"
  `;

  const missing = Object.entries(tables)
    .filter(([, exists]) => exists !== true)
    .map(([name]) => name);

  if (missing.length > 0) {
    throw new Error("Missing required database tables: " + missing.join(", "));
  }

  process.stdout.write("Database schema smoke test passed.\n");
}

main()
  .catch((error) => {
    process.stderr.write("Database schema verification failed: " + error.message + "\n");
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
