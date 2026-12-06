const SCALE = 10n ** 10n;
const DISPLAY_SCALE = 10n ** 8n;

function toScaledPrice(value, label) {
  if (typeof value !== "string" || !/^(?:0|[1-9][0-9]{0,9})(?:\.[0-9]{1,10})?$/.test(value)) {
    throw new TypeError(label + " must be a positive DECIMAL(20,10) string");
  }
  const [whole, fraction = ""] = value.split(".");
  const scaled = BigInt(whole) * SCALE + BigInt(fraction.padEnd(10, "0"));
  if (scaled <= 0n) throw new RangeError(label + " must be greater than zero");
  return scaled;
}

/**
 * Convert an absolute market price to an index relative to the first replay
 * candle close. The real prices remain server-side for all P&L calculations.
 */
export function normalizePriceForHiddenScale(price, referencePrice) {
  const value = toScaledPrice(price, "price");
  const reference = toScaledPrice(referencePrice, "referencePrice");
  const indexed = (value * 100n * DISPLAY_SCALE + reference / 2n) / reference;
  const whole = indexed / DISPLAY_SCALE;
  const fraction = (indexed % DISPLAY_SCALE).toString().padStart(8, "0");
  return whole.toString() + "." + fraction;
}

export function normalizeCandleForHiddenScale(candle, referencePrice) {
  return {
    ...candle,
    open: normalizePriceForHiddenScale(candle.open, referencePrice),
    high: normalizePriceForHiddenScale(candle.high, referencePrice),
    low: normalizePriceForHiddenScale(candle.low, referencePrice),
    close: normalizePriceForHiddenScale(candle.close, referencePrice),
  };
}

/** Convert a displayed relative index back to the absolute replay price. */
export function denormalizePriceFromHiddenScale(displayPrice, referencePrice) {
  const display = toScaledPrice(displayPrice, "displayPrice");
  const reference = toScaledPrice(referencePrice, "referencePrice");
  const absolute = (display * reference + (50n * SCALE)) / (100n * SCALE);
  if (absolute <= 0n) throw new RangeError("denormalized price must be positive");
  const whole = absolute / SCALE;
  const fraction = (absolute % SCALE).toString().padStart(10, "0");
  return whole.toString() + "." + fraction;
}
