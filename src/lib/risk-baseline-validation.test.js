import test from "node:test";
import assert from "node:assert/strict";
import { validateDailyRiskBaselineInput } from "./risk-baseline-validation.js";

const valid = {
  accountId: "550e8400-e29b-41d4-a716-446655440000",
  dayKey: "2026-12-05",
  baselineEquity: "10000.00",
};

test("accepts valid baseline input including zero equity", () => {
  assert.equal(validateDailyRiskBaselineInput(valid), true);
  assert.equal(validateDailyRiskBaselineInput({ ...valid, baselineEquity: "0" }), true);
});

test("rejects malformed UUIDs and calendar dates", () => {
  assert.throws(() => validateDailyRiskBaselineInput({ ...valid, accountId: "not-a-uuid" }), /UUID/);
  assert.throws(() => validateDailyRiskBaselineInput({ ...valid, dayKey: "2026-02-30" }), /calendar date/);
});

test("rejects values outside DECIMAL(18,2) or with excess precision", () => {
  for (const baselineEquity of ["-1", "1.234", "10000000000000000", "01.00", "1e3"]) {
    assert.throws(() => validateDailyRiskBaselineInput({ ...valid, baselineEquity }));
  }
});

test("validates optional audit actor UUID", () => {
  assert.equal(validateDailyRiskBaselineInput({ ...valid, actorUserId: valid.accountId }), true);
  assert.throws(() => validateDailyRiskBaselineInput({ ...valid, actorUserId: "bad" }), /actorUserId/);
});
