import test from "node:test";
import assert from "node:assert/strict";
import { getRiskDayKey } from "./risk-day.js";

test("uses UTC calendar day when UTC is configured", () => {
  assert.equal(getRiskDayKey(new Date("2026-12-05T23:30:00.000Z"), "UTC"), "2026-12-05");
});

test("resolves the challenge-local day rather than the server UTC day", () => {
  assert.equal(getRiskDayKey(new Date("2026-12-05T23:30:00.000Z"), "Europe/Berlin"), "2026-12-06");
});

test("handles daylight-saving transitions using the IANA timezone database", () => {
  assert.equal(getRiskDayKey(new Date("2026-03-29T00:30:00.000Z"), "Europe/Berlin"), "2026-03-29");
  assert.equal(getRiskDayKey(new Date("2026-03-29T22:30:00.000Z"), "Europe/Berlin"), "2026-03-30");
});

test("rejects invalid dates and timezone identifiers", () => {
  assert.throws(() => getRiskDayKey(new Date("invalid"), "UTC"), /valid Date/);
  assert.throws(() => getRiskDayKey(new Date(), ""), /non-empty IANA timezone/);
  assert.throws(() => getRiskDayKey(new Date(), "Mars/Olympus"), /supported IANA timezone/);
});
