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
