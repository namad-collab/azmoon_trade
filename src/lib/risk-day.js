/**
 * Resolve the calendar-day key for a risk baseline in an explicit IANA timezone.
 * The timezone must come from trusted challenge configuration, never the client.
 */
export function getRiskDayKey(at, timeZone) {
  if (!(at instanceof Date) || Number.isNaN(at.getTime())) {
    throw new TypeError("at must be a valid Date");
  }
  if (typeof timeZone !== "string" || timeZone.trim() === "") {
    throw new TypeError("timeZone must be a non-empty IANA timezone");
  }

  let parts;
  try {
    parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      calendar: "gregory",
      numberingSystem: "latn",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(at);
  } catch {
    throw new RangeError("timeZone must be a supported IANA timezone");
  }

  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}
