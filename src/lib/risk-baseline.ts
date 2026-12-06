import { Prisma } from "@prisma/client";
import { validateDailyRiskBaselineInput } from "./risk-baseline-validation.js";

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
  validateDailyRiskBaselineInput(input);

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
