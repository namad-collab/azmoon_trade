/**
 * Exact fixed-point P&L helpers for the educational simulation engine.
 * Prices use up to 10 decimal places and quantities up to 6, matching Prisma.
 * Inputs must be decimal strings: JavaScript floating-point values are rejected.
 */

const PRICE_SCALE = 10n ** 10n;
const QUANTITY_SCALE = 10n ** 6n;
const PNL_CENT_DIVISOR = 10n ** 14n;

function parseFixed(value, scaleDigits, label) {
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

  const whole = BigInt(match[1]);
  const fractional = BigInt((fraction + "0".repeat(scaleDigits)).slice(0, scaleDigits) || "0");
  return whole * (10n ** BigInt(scaleDigits)) + fractional;
}

function formatCents(cents) {
  if (cents === 0n) return "0.00";
  const sign = cents < 0n ? "-" : "";
  const absolute = cents < 0n ? -cents : cents;
  return `${sign}${absolute / 100n}.${(absolute % 100n).toString().padStart(2, "0")}`;
}

/**
 * Calculate gross P&L, rounded half-up to the nearest account currency cent.
 *
 * @param {{side: "LONG" | "SHORT", entryPrice: string, markPrice: string, quantity: string}} input
 * @returns {string} Signed P&L with exactly two decimal places.
 */
export function calculateTradePnl({ side, entryPrice, markPrice, quantity }) {
  if (side !== "LONG" && side !== "SHORT") {
    throw new TypeError("side must be LONG or SHORT");
  }

  const entry = parseFixed(entryPrice, 10, "entryPrice");
  const mark = parseFixed(markPrice, 10, "markPrice");
  const units = parseFixed(quantity, 6, "quantity");

  if (entry <= 0n || mark <= 0n) {
    throw new RangeError("prices must be greater than zero");
  }
  if (units <= 0n) {
    throw new RangeError("quantity must be greater than zero");
  }

  const direction = side === "LONG" ? 1n : -1n;
  const rawPnl = (mark - entry) * units * direction;
  const absolute = rawPnl < 0n ? -rawPnl : rawPnl;
  const roundedCents = (absolute + PNL_CENT_DIVISOR / 2n) / PNL_CENT_DIVISOR;
  return formatCents(rawPnl < 0n ? -roundedCents : roundedCents);
}
