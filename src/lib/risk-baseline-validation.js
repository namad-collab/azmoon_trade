const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MONEY_PATTERN = /^(?:0|[1-9]\\d{0,15})(?:\\.\\d{1,2})?$/;

/** Validate untrusted identifiers and values before persisting a daily baseline. */
export function validateDailyRiskBaselineInput(input) {
  if (!input || typeof input !== "object") {
    throw new TypeError("input must be an object");
  }
  if (typeof input.accountId !== "string" || !UUID_PATTERN.test(input.accountId)) {
    throw new TypeError("accountId must be a valid UUID");
  }
  if (typeof input.dayKey !== "string" || !/^\\d{4}-\\d{2}-\\d{2}$/.test(input.dayKey)) {
    throw new TypeError("dayKey must use YYYY-MM-DD format");
  }
  const parsedDay = new Date(input.dayKey + "T00:00:00.000Z");
  if (Number.isNaN(parsedDay.getTime()) || parsedDay.toISOString().slice(0, 10) !== input.dayKey) {
    throw new TypeError("dayKey must be a real calendar date");
  }
  if (typeof input.baselineEquity !== "string" || !MONEY_PATTERN.test(input.baselineEquity)) {
    throw new TypeError("baselineEquity must fit a non-negative DECIMAL(18,2) string");
  }
  if (input.actorUserId !== undefined && input.actorUserId !== null &&
      (typeof input.actorUserId !== "string" || !UUID_PATTERN.test(input.actorUserId))) {
    throw new TypeError("actorUserId must be a valid UUID when provided");
  }
  return true;
}
