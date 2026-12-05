import { readFile } from "node:fs/promises";
import path from "node:path";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const MAX_ROWS = 200_000;
const HEADER = "time,open,high,low,close,volume";

function fail(message) {
  throw new Error(message);
}

function decimalToScaled(value, scale, maxIntegerDigits, field, allowZero = true) {
  const raw = value.trim();
  const pattern = new RegExp(`^(?:0|[1-9]\\d{0,${maxIntegerDigits - 1}})(?:\\.\\d{1,${scale}})?$`);
  if (!pattern.test(raw)) fail(`Invalid ${field} decimal: ${raw}`);
  const [whole, fraction = ""] = raw.split(".");
  const scaled = BigInt(whole) * (10n ** BigInt(scale)) + BigInt(fraction.padEnd(scale, "0"));
  if (!allowZero && scaled <= 0n) fail(`${field} must be greater than zero`);
  return scaled;
}

function parseCsv(text) {
  const lines = text.replace(/^\\uFEFF/, "").split(/\\r?\\n/);
  if (lines[0]?.trim() !== HEADER) {
    fail(`CSV header must be exactly: ${HEADER}`);
  }
  const rows = [];
  let previousTime = -Infinity;

  for (let lineIndex = 1; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex].trim();
    if (!line) continue;
    if (rows.length >= MAX_ROWS) fail(`CSV exceeds the ${MAX_ROWS} row limit`);

    const columns = line.split(",");
    if (columns.length !== 6) fail(`Line ${lineIndex + 1}: expected 6 comma-separated columns`);
    const [timeRaw, openRaw, highRaw, lowRaw, closeRaw, volumeRaw] = columns.map((v) => v.trim());

    if (!/(Z|[+-]\\d{2}:\\d{2})$/i.test(timeRaw)) {
      fail(`Line ${lineIndex + 1}: timestamp must include Z or an explicit UTC offset`);
    }
    const openedAt = new Date(timeRaw);
    const time = openedAt.getTime();
    if (!Number.isFinite(time)) fail(`Line ${lineIndex + 1}: invalid timestamp`);
    if (time <= previousTime) fail(`Line ${lineIndex + 1}: timestamps must be strictly increasing`);
    previousTime = time;

    const open = decimalToScaled(openRaw, 10, 10, "open", false);
    const high = decimalToScaled(highRaw, 10, 10, "high", false);
    const low = decimalToScaled(lowRaw, 10, 10, "low", false);
    const close = decimalToScaled(closeRaw, 10, 10, "close", false);
    if (high < low || high < open || high < close || low > open || low > close) {
      fail(`Line ${lineIndex + 1}: inconsistent OHLC values`);
    }
    if (volumeRaw) decimalToScaled(volumeRaw, 8, 16, "volume");

    rows.push({
      sequence: rows.length,
      openedAt,
      open: openRaw,
      high: highRaw,
      low: lowRaw,
      close: closeRaw,
      volume: volumeRaw || null,
    });
  }

  if (rows.length === 0) fail("CSV contains no candle rows");
  return rows;
}

async function main() {
  const challengeId = process.argv[2];
  const csvPath = process.argv[3];
  if (!challengeId || !csvPath) {
    fail("Usage: npm run replay:import -- <challenge-uuid> <csv-file>");
  }

  const csv = await readFile(path.resolve(csvPath), "utf8");
  const rows = parseCsv(csv);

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
    if (!challenge) fail("Challenge not found");
    if (!["DRAFT", "PENDING_REVIEW"].includes(challenge.status)) {
      fail("Replay data can only be imported before a challenge is published");
    }
    if (challenge._count.participants !== 0 || challenge._count.accounts !== 0) {
      fail("Replay data cannot be replaced after an account or participant exists");
    }
    if (!challenge.allowedTimeframes[0]) fail("Challenge has no configured timeframe");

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
  }, null, 2) + "\\n");
}

main()
  .catch((error) => {
    process.stderr.write(`Replay import failed: ${error.message}\\n`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
