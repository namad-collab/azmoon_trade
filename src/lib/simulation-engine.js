import { calculateTradePnl } from "./trade-math.js";

/**
 * Gross-only simulation snapshot. The caller supplies only the latest replay
 * close already delivered to the participant; this function never fetches data.
 */
export function calculateAccountSnapshot({ balance, openTrades, markPrice }) {
  if (typeof balance !== "string" || !Array.isArray(openTrades) ||
      typeof markPrice !== "string") {
    throw new TypeError("balance, openTrades and markPrice are required");
  }

  let unrealizedCents = 0n;
  const positions = openTrades.map((trade) => {
    const pnl = calculateTradePnl({
      side: trade.side,
      entryPrice: trade.entryPrice,
      markPrice,
      quantity: trade.quantity,
    });
    const cents = moneyToCents(pnl, "unrealized P&L");
    unrealizedCents += cents;
    return { tradeId: trade.id, unrealizedPnl: pnl };
  });

  const balanceCents = moneyToCents(balance, "balance");
  const equityCents = balanceCents + unrealizedCents;
  return {
    balance: centsToMoney(balanceCents),
    equity: centsToMoney(equityCents),
    unrealizedPnl: centsToMoney(unrealizedCents),
    positions,
  };
}

export function moneyToCents(value, label = "money") {
  if (typeof value !== "string" || !/^-?(?:0|[1-9][0-9]{0,15})(?:[.][0-9]{1,2})?$/.test(value)) {
    throw new TypeError(label + " must be a decimal string with at most two places");
  }
  const negative = value.startsWith("-");
  const raw = negative ? value.slice(1) : value;
  const [whole, fraction = ""] = raw.split(".");
  const cents = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
  return negative ? -cents : cents;
}

export function centsToMoney(cents) {
  if (typeof cents !== "bigint") throw new TypeError("cents must be a BigInt");
  const absolute = cents < 0n ? -cents : cents;
  const result = (cents < 0n ? "-" : "") +
    (absolute / 100n).toString() + "." + (absolute % 100n).toString().padStart(2, "0");
  if (!/^-?(?:0|[1-9][0-9]{0,15})[.][0-9]{2}$/.test(result)) {
    throw new RangeError("Account money exceeds DECIMAL(18,2)");
  }
  return result;
}

/**
 * Final return percentage, rounded half away from zero to four decimal places.
 * The output fits the ChallengeParticipant DECIMAL(10,4) column or fails closed.
 */
export function calculateReturnPct({ initialBalance, finalBalance }) {
  const initialCents = moneyToCents(initialBalance, "initial balance");
  const finalCents = moneyToCents(finalBalance, "final balance");
  if (initialCents <= 0n) throw new RangeError("initial balance must be positive");

  const numerator = (finalCents - initialCents) * 1_000_000n;
  let scaled = numerator / initialCents;
  const remainder = numerator < 0n ? -(numerator % initialCents) : numerator % initialCents;
  if (remainder * 2n >= initialCents) scaled += numerator < 0n ? -1n : 1n;

  const negative = scaled < 0n;
  const absolute = negative ? -scaled : scaled;
  const whole = absolute / 10_000n;
  const fraction = (absolute % 10_000n).toString().padStart(4, "0");
  if (whole > 999_999n) throw new RangeError("Final return exceeds DECIMAL(10,4)");
  return (negative && absolute !== 0n ? "-" : "") + whole.toString() + "." + fraction;
}
