const PRICE_SCALE = 10n ** 10n;

function toUnits(value, label) {
  if (typeof value !== "string" || !/^(?:0|[1-9][0-9]{0,9})(?:\.[0-9]{1,10})?$/.test(value)) {
    throw new TypeError(`${label} must be a positive decimal string`);
  }
  const [whole, fraction = ""] = value.split(".");
  const units = BigInt(whole) * PRICE_SCALE + BigInt((fraction + "0".repeat(10)).slice(0, 10));
  if (units <= 0n) throw new RangeError(`${label} must be greater than zero`);
  return units;
}

/**
 * Resolve protective orders using only the newly revealed OHLC candle.
 * Stop loss wins when both levels are touched because intrabar order is unknown.
 * Gaps are filled at the candle open when that is worse for a stop or better for a limit target.
 */
export function evaluateProtectiveOrder({ side, open, high, low, stopLoss, takeProfit }) {
  if (side !== "LONG" && side !== "SHORT") throw new TypeError("side must be LONG or SHORT");
  const openUnits = toUnits(open, "open");
  const highUnits = toUnits(high, "high");
  const lowUnits = toUnits(low, "low");
  if (lowUnits > highUnits || openUnits < lowUnits || openUnits > highUnits) {
    throw new RangeError("candle OHLC values are inconsistent");
  }

  const stop = stopLoss === null || stopLoss === undefined ? null : toUnits(stopLoss, "stopLoss");
  const target = takeProfit === null || takeProfit === undefined ? null : toUnits(takeProfit, "takeProfit");
  const stopHit = stop !== null && (side === "LONG" ? lowUnits <= stop : highUnits >= stop);
  const targetHit = target !== null && (side === "LONG" ? highUnits >= target : lowUnits <= target);

  if (stopHit) {
    const gapThroughStop = side === "LONG" ? openUnits < stop : openUnits > stop;
    return {
      reason: "STOP_LOSS",
      exitPrice: gapThroughStop ? open : stopLoss,
      ambiguousIntrabarResolution: targetHit ? "STOP_LOSS_FIRST" : null,
    };
  }
  if (targetHit) {
    const favorableGap = side === "LONG" ? openUnits > target : openUnits < target;
    return {
      reason: "TAKE_PROFIT",
      exitPrice: favorableGap ? open : takeProfit,
      ambiguousIntrabarResolution: null,
    };
  }
  return null;
}

/** Validate that attached protective levels are on the correct side of the entry. */
export function validateProtectiveOrderLevels({ side, entryPrice, stopLoss, takeProfit }) {
  if (side !== "LONG" && side !== "SHORT") throw new TypeError("side must be LONG or SHORT");
  const entry = toUnits(entryPrice, "entryPrice");
  const stop = stopLoss === null || stopLoss === undefined ? null : toUnits(stopLoss, "stopLoss");
  const target = takeProfit === null || takeProfit === undefined ? null : toUnits(takeProfit, "takeProfit");
  if (stop !== null && (side === "LONG" ? stop >= entry : stop <= entry)) {
    throw new RangeError("stopLoss must be beyond entry in the loss direction");
  }
  if (target !== null && (side === "LONG" ? target <= entry : target >= entry)) {
    throw new RangeError("takeProfit must be beyond entry in the profit direction");
  }
  return true;
}
