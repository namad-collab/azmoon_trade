/**
 * Pure, fixed-point risk evaluation for the educational challenge simulator.
 *
 * Monetary values are decimal strings with at most 2 fractional digits.
 * Percentages are decimal strings with at most 3 fractional digits.
 * This module does not persist daily baselines or calculate market P&L.
 */

function parseScaled(value, scaleDigits, label) {
  if (typeof value !== "string") {
    throw new TypeError(`${label} must be provided as a decimal string`);
  }
  const normalized = value.trim();
  const match = /^(\d+)(?:\.(\d+))?$/.exec(normalized);
  if (!match) {
    throw new TypeError(`${label} must be a non-negative decimal string`);
  }
  const fraction = match[2] ?? "";
  if (fraction.length > scaleDigits) {
    throw new RangeError(`${label} supports at most ${scaleDigits} decimal places`);
  }
  const scale = 10n ** BigInt(scaleDigits);
  const fractional = BigInt((fraction + "0".repeat(scaleDigits)).slice(0, scaleDigits) || "0");
  return BigInt(match[1]) * scale + fractional;
}

function parsePositiveMoney(value, label) {
  const parsed = parseScaled(value, 2, label);
  if (parsed <= 0n) throw new RangeError(`${label} must be greater than zero`);
  return parsed;
}

function parseSignedMoney(value, label) {
  if (typeof value !== "string") {
    throw new TypeError(`${label} must be provided as a decimal string`);
  }
  const normalized = value.trim();
  const negative = normalized.startsWith("-");
  const absolute = negative ? normalized.slice(1) : normalized;
  const parsed = parseScaled(absolute, 2, label);
  return negative ? -parsed : parsed;
}

function parsePositivePercent(value, label) {
  const parsed = parseScaled(value, 3, label);
  if (parsed <= 0n) throw new RangeError(`${label} must be greater than zero`);
  return parsed;
}

function formatMoney(cents) {
  const absolute = cents < 0n ? -cents : cents;
  const sign = cents < 0n ? "-" : "";
  return `${sign}${absolute / 100n}.${(absolute % 100n).toString().padStart(2, "0")}`;
}

function reachedPercentLimit(amountCents, baseCents, percentMilli) {
  // percentMilli stores percent * 1000; equality counts as a breach/reached target.
  return amountCents * 100_000n >= baseCents * percentMilli;
}

/**
 * Evaluate challenge limits from a server-calculated account snapshot.
 *
 * dailyBaselineEquity must be captured by trusted server logic at the configured
 * challenge-day boundary. currentEquity must be calculated server-side from
 * balance plus open-position P&L. Fees, multipliers and instrument conventions
 * are intentionally outside this helper until modeled consistently.
 *
 * @returns {{status:"ACTIVE"|"PASSED"|"FAILED", breachedRules:string[], metrics:object}}
 */
/**
 * @param {{
 *   initialBalance: string,
 *   dailyBaselineEquity: string,
 *   balance: string,
 *   equity: string,
 *   profitTargetPct: string,
 *   dailyLossLimitPct: string,
 *   totalLossLimitPct: string,
 *   floatingRiskLimitPct?: string | null,
 *   maxOpenPositions?: number | null,
 *   openPositions?: number
 * }} input
 */
export function evaluateChallengeRisk({
  initialBalance,
  dailyBaselineEquity,
  balance,
  equity,
  profitTargetPct,
  dailyLossLimitPct,
  totalLossLimitPct,
  floatingRiskLimitPct = null,
  maxOpenPositions = null,
  openPositions = 0,
}) {
  const initial = parsePositiveMoney(initialBalance, "initialBalance");
  const dailyBaseline = parsePositiveMoney(dailyBaselineEquity, "dailyBaselineEquity");
  const currentBalance = parseSignedMoney(balance, "balance");
  const currentEquity = parseSignedMoney(equity, "equity");
  const profitTarget = parsePositivePercent(profitTargetPct, "profitTargetPct");
  const dailyLimit = parsePositivePercent(dailyLossLimitPct, "dailyLossLimitPct");
  const totalLimit = parsePositivePercent(totalLossLimitPct, "totalLossLimitPct");
  const floatingLimit = floatingRiskLimitPct === null
    ? null
    : parsePositivePercent(floatingRiskLimitPct, "floatingRiskLimitPct");

  if (!Number.isSafeInteger(openPositions) || openPositions < 0) {
    throw new RangeError("openPositions must be a non-negative safe integer");
  }
  if (maxOpenPositions !== null &&
      (!Number.isSafeInteger(maxOpenPositions) || maxOpenPositions < 1)) {
    throw new RangeError("maxOpenPositions must be null or a positive safe integer");
  }

  const dailyLoss = dailyBaseline > currentEquity ? dailyBaseline - currentEquity : 0n;
  const totalLoss = initial > currentEquity ? initial - currentEquity : 0n;
  const floatingLoss = currentBalance > currentEquity ? currentBalance - currentEquity : 0n;
  const profit = currentEquity > initial ? currentEquity - initial : 0n;

  const breachedRules = [];
  if (reachedPercentLimit(dailyLoss, dailyBaseline, dailyLimit)) {
    breachedRules.push("DAILY_LOSS_LIMIT");
  }
  if (reachedPercentLimit(totalLoss, initial, totalLimit)) {
    breachedRules.push("TOTAL_LOSS_LIMIT");
  }
  if (floatingLimit !== null &&
      reachedPercentLimit(floatingLoss, initial, floatingLimit)) {
    breachedRules.push("FLOATING_RISK_LIMIT");
  }
  if (maxOpenPositions !== null && openPositions > maxOpenPositions) {
    breachedRules.push("MAX_OPEN_POSITIONS");
  }

  const targetReached = reachedPercentLimit(profit, initial, profitTarget);
  const status = breachedRules.length > 0 ? "FAILED" : targetReached ? "PASSED" : "ACTIVE";

  return {
    status,
    breachedRules,
    metrics: {
      dailyLoss: formatMoney(dailyLoss),
      totalLoss: formatMoney(totalLoss),
      floatingLoss: formatMoney(floatingLoss),
      profit: formatMoney(profit),
      profitTargetReached: targetReached,
    },
  };
}
