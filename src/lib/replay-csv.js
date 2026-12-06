const MAX_ROWS = 200_000;
const HEADER = "time,open,high,low,close,volume";
import { validateReplayRows } from "./replay-validation.js";

function fail(message) {
  throw new Error(message);
}

function decimalToScaled(value, scale, maxIntegerDigits, field, allowZero = true) {
  const raw = value.trim();
  const pattern = new RegExp("^(?:0|[1-9]\\d{0," + (maxIntegerDigits - 1) + "})(?:\\.\\d{1," + scale + "})?$");
  if (!pattern.test(raw)) fail("Invalid " + field + " decimal: " + raw);
  const [whole, fraction = ""] = raw.split(".");
  const scaled = BigInt(whole) * (10n ** BigInt(scale)) + BigInt(fraction.padEnd(scale, "0"));
  if (!allowZero && scaled <= 0n) fail(field + " must be greater than zero");
  return scaled;
}

/** Parse strict, headered CSV into a chronological zero-based replay sequence. */
export function parseReplayCsv(text, options = {}) {
  const timeframe = options.timeframe ?? null;
  if (typeof text !== "string") fail("CSV input must be text");
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  if (lines[0]?.trim() !== HEADER) {
    fail("CSV header must be exactly: " + HEADER);
  }
  const rows = [];
  let previousTime = -Infinity;

  for (let lineIndex = 1; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex].trim();
    if (!line) continue;
    if (rows.length >= MAX_ROWS) fail("CSV exceeds the " + MAX_ROWS + " row limit");

    const columns = line.split(",");
    if (columns.length !== 6) fail("Line " + (lineIndex + 1) + ": expected 6 comma-separated columns");
    const [timeRaw, openRaw, highRaw, lowRaw, closeRaw, volumeRaw] = columns.map((v) => v.trim());

    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/i.test(timeRaw)) {
      fail("Line " + (lineIndex + 1) + ": timestamp must be ISO-8601 with Z or an explicit UTC offset");
    }
    const calendarDate = timeRaw.slice(0, 10);
    const parsedCalendarDate = new Date(calendarDate + "T00:00:00.000Z");
    if (
      Number.isNaN(parsedCalendarDate.getTime()) ||
      parsedCalendarDate.toISOString().slice(0, 10) !== calendarDate
    ) {
      fail("Line " + (lineIndex + 1) + ": invalid calendar date");
    }
    const openedAt = new Date(timeRaw);
    const time = openedAt.getTime();
    if (!Number.isFinite(time)) fail("Line " + (lineIndex + 1) + ": invalid timestamp");
    if (time > Date.now()) fail("Line " + (lineIndex + 1) + ": future candles are not allowed");
    if (time <= previousTime) fail("Line " + (lineIndex + 1) + ": timestamps must be strictly increasing");
    previousTime = time;

    const open = decimalToScaled(openRaw, 10, 10, "open", false);
    const high = decimalToScaled(highRaw, 10, 10, "high", false);
    const low = decimalToScaled(lowRaw, 10, 10, "low", false);
    const close = decimalToScaled(closeRaw, 10, 10, "close", false);
    if (high < low || high < open || high < close || low > open || low > close) {
      fail("Line " + (lineIndex + 1) + ": inconsistent OHLC values");
    }
    if (volumeRaw) decimalToScaled(volumeRaw, 8, 16, "volume");

    rows.push({
      sequence: rows.length,
      openedAt,
      open: openRaw,
      high: highRaw,
      low: lowRaw,
      close: closeRaw,
      volume: volumeRaw || null,
    });
  }

  if (rows.length === 0) fail("CSV contains no candle rows");
  if (timeframe) validateReplayRows(rows, timeframe);
  return rows;
}
