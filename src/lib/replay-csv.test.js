import test from "node:test";
import assert from "node:assert/strict";
import { parseReplayCsv } from "./replay-csv.js";

const header = "time,open,high,low,close,volume";
const validRows = [
  "2026-01-01T00:00:00Z,1.10000,1.10100,1.09900,1.10050,12.5",
  "2026-01-01T00:01:00Z,1.10050,1.10200,1.10000,1.10150,10",
];

test("parses valid candles into a zero-based sequence", () => {
  const rows = parseReplayCsv(header + "\n" + validRows.join("\n"));
  assert.equal(rows.length, 2);
  assert.equal(rows[0].sequence, 0);
  assert.equal(rows[1].sequence, 1);
  assert.equal(rows[0].open, "1.10000");
  assert.equal(rows[0].volume, "12.5");
});

test("validates timeframe spacing and allows whole-interval gaps", () => {
  const validM1 = header + "\\n2026-01-01T00:00:00Z,1,1.1,0.9,1.05,1\\n2026-01-01T00:05:00Z,1.05,1.1,1,1.08,1";
  assert.equal(parseReplayCsv(validM1, { timeframe: "M1" }).length, 2);
  const invalidM1 = header + "\\n2026-01-01T00:00:00Z,1,1.1,0.9,1.05,1\\n2026-01-01T00:01:30Z,1.05,1.1,1,1.08,1";
  assert.throws(() => parseReplayCsv(invalidM1, { timeframe: "M1" }), /whole multiple/);
  const validM5 = header + "\\n2026-01-01T00:00:00Z,1,1.1,0.9,1.05,1\\n2026-01-01T00:10:00Z,1.05,1.1,1,1.08,1";
  assert.equal(parseReplayCsv(validM5, { timeframe: "M5" }).length, 2);
  assert.throws(() => parseReplayCsv(validM5, { timeframe: "X1" }), /Unsupported replay timeframe/);
});

test("accepts a UTF-8 BOM and explicit UTC offsets", () => {
  const csv = "\uFEFF" + header + "\n2026-01-01T03:30:00+03:30,1,1.1,0.9,1.05,";
  const rows = parseReplayCsv(csv);
  assert.equal(rows[0].openedAt.toISOString(), "2026-01-01T00:00:00.000Z");
  assert.equal(rows[0].volume, null);
});

test("rejects invalid header, empty data, and malformed columns", () => {
  assert.throws(() => parseReplayCsv("date,open,high,low,close,volume\n" + validRows[0]), /header/);
  assert.throws(() => parseReplayCsv(header + "\n"), /no candle rows/);
  assert.throws(() => parseReplayCsv(header + "\n2026-01-01T00:00:00Z,1,2"), /6 comma-separated/);
});

test("rejects timestamps without timezone and non-increasing timestamps", () => {
  assert.throws(() => parseReplayCsv(header + "\n2026-01-01T00:00:00,1,2,0.5,1.5,1"), /ISO-8601/);
  assert.throws(() => parseReplayCsv(header + "\n2026-02-30T00:00:00Z,1,2,0.5,1.5,1"), /calendar date/);
  assert.throws(() => parseReplayCsv(header + "\n2999-01-01T00:00:00Z,1,2,0.5,1.5,1"), /future candles/);
  assert.throws(() => parseReplayCsv(header + "\n" + validRows[0] + "\n" + validRows[0]), /strictly increasing/);
});

test("rejects invalid OHLC relationships and non-positive prices", () => {
  assert.throws(() => parseReplayCsv(header + "\n2026-01-01T00:00:00Z,1,0.9,0.8,0.85,1"), /inconsistent OHLC/);
  assert.throws(() => parseReplayCsv(header + "\n2026-01-01T00:00:00Z,0,1,0,0.5,1"), /greater than zero/);
});

test("rejects excessive decimal precision and invalid decimal notation", () => {
  assert.throws(() => parseReplayCsv(header + "\n2026-01-01T00:00:00Z,1.12345678901,2,0.5,1.5,1"), /Invalid open decimal/);
  assert.throws(() => parseReplayCsv(header + "\n2026-01-01T00:00:00Z,1e2,200,50,150,1"), /Invalid open decimal/);
  assert.throws(() => parseReplayCsv(header + "\n2026-01-01T00:00:00Z,1,2,0.5,1.5,-1"), /Invalid volume decimal/);
});
