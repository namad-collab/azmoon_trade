import { Prisma } from "@prisma/client";

/**
 * Persist the first trusted equity snapshot for an account/calendar day.
 * Call only from server code at the actual configured day boundary; do not
 * substitute the first user request of a day for a historical boundary snapshot.
 */
export async function persistDailyRiskBaseline(
  tx: Prisma.TransactionClient,
  input: {
    accountId: string;
    dayKey: string;
    baselineEquity: string;
    actorUserId?: string;
  },
) {
  if (!/^[0-9a-f-]{36}$/i.test(input.accountId)) {
    throw new TypeError("accountId must be a UUID");
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.dayKey)) {
    throw new TypeError("dayKey must use YYYY-MM-DD format");
  }
  if (!/^\d+(?:\.\d{1,2})?$/.test(input.baselineEquity)) {
    throw new TypeError("baselineEquity must be a non-negative decimal string with at most 2 decimals");
  }

  const created = await tx.dailyRiskBaseline.createMany({
    data: [{
      accountId: input.accountId,
      dayKey: input.dayKey,
      baselineEquity: input.baselineEquity,
    }],
    skipDuplicates: true,
  });

  const baseline = await tx.dailyRiskBaseline.findUniqueOrThrow({
    where: {
      accountId_dayKey: {
        accountId: input.accountId,
        dayKey: input.dayKey,
      },
    },
  });

  if (created.count === 1) {
    await tx.auditLog.create({
      data: {
        actorUserId: input.actorUserId,
        action: "DAILY_RISK_BASELINE_CAPTURED",
        entityType: "Account",
        entityId: input.accountId,
        metadata: {
          dayKey: input.dayKey,
          baselineEquity: input.baselineEquity,
        },
      },
    });
  }

  return { baseline, created: created.count === 1 };
}
