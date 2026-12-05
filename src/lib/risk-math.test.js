import test from "node:test";
import assert from "node:assert/strict";
import { evaluateChallengeRisk } from "./risk-math.js";

const base = {
  initialBalance: "10000.00",
  dailyBaselineEquity: "10000.00",
  balance: "10000.00",
  equity: "10000.00",
  profitTargetPct: "10.000",
  dailyLossLimitPct: "5.000",
  totalLossLimitPct: "10.000",
  floatingRiskLimitPct: "3.000",
  maxOpenPositions: 3,
  openPositions: 0,
};

test("returns ACTIVE while all limits remain clear", () => {
  assert.equal(evaluateChallengeRisk(base).status, "ACTIVE");
});

test("fails at the daily loss threshold, including equality", () => {
  const result = evaluateChallengeRisk({
    ...base,
    equity: "9500.00",
    balance: "9500.00",
  });
  assert.equal(result.status, "FAILED");
  assert.deepEqual(result.breachedRules, ["DAILY_LOSS_LIMIT"]);
  assert.equal(result.metrics.dailyLoss, "500.00");
});

test("uses initial balance as the total-loss baseline", () => {
  const result = evaluateChallengeRisk({
    ...base,
    dailyBaselineEquity: "9400.00",
    equity: "9000.00",
    balance: "9000.00",
  });
  assert.equal(result.status, "FAILED");
  assert.ok(result.breachedRules.includes("TOTAL_LOSS_LIMIT"));
  assert.ok(!result.breachedRules.includes("DAILY_LOSS_LIMIT"));
});

test("checks floating loss as balance minus equity", () => {
  const result = evaluateChallengeRisk({
    ...base,
    balance: "10000.00",
    equity: "9700.00",
  });
  assert.equal(result.status, "FAILED");
  assert.deepEqual(result.breachedRules, ["FLOATING_RISK_LIMIT"]);
  assert.equal(result.metrics.floatingLoss, "300.00");
});

test("passes when equity reaches the profit target and no limit is breached", () => {
  const result = evaluateChallengeRisk({
    ...base,
    balance: "11000.00",
    equity: "11000.00",
  });
  assert.equal(result.status, "PASSED");
  assert.deepEqual(result.breachedRules, []);
  assert.equal(result.metrics.profit, "1000.00");
  assert.equal(result.metrics.profitTargetReached, true);
});

test("a breached loss rule takes precedence over a reached profit target", () => {
  const result = evaluateChallengeRisk({
    ...base,
    dailyBaselineEquity: "12000.00",
    balance: "11000.00",
    equity: "11000.00",
  });
  assert.equal(result.status, "FAILED");
  assert.ok(result.breachedRules.includes("DAILY_LOSS_LIMIT"));
});

test("checks maximum open positions only when configured", () => {
  assert.deepEqual(evaluateChallengeRisk({
    ...base, maxOpenPositions: 2, openPositions: 3,
  }).breachedRules, ["MAX_OPEN_POSITIONS"]);
  assert.deepEqual(evaluateChallengeRisk({
    ...base, maxOpenPositions: null, openPositions: 100,
  }).breachedRules, []);
});

test("allows a null floating risk limit", () => {
  const result = evaluateChallengeRisk({
    ...base, floatingRiskLimitPct: null, balance: "10000.00", equity: "9000.00",
  });
  assert.ok(!result.breachedRules.includes("FLOATING_RISK_LIMIT"));
});

test("uses exact decimal arithmetic at fractional thresholds", () => {
  const result = evaluateChallengeRisk({
    ...base,
    initialBalance: "0.10",
    dailyBaselineEquity: "0.10",
    balance: "0.10",
    equity: "0.09",
    dailyLossLimitPct: "10.000",
    totalLossLimitPct: "50.000",
  });
  assert.equal(result.status, "FAILED");
  assert.ok(result.breachedRules.includes("DAILY_LOSS_LIMIT"));
});

test("rejects floating-point monetary inputs and invalid position counts", () => {
  assert.throws(() => evaluateChallengeRisk({ ...base, equity: 10000 }), /decimal string/);
  assert.throws(() => evaluateChallengeRisk({ ...base, openPositions: -1 }), /non-negative safe integer/);
  assert.throws(() => evaluateChallengeRisk({ ...base, maxOpenPositions: 0 }), /positive safe integer/);
});

test("rejects excessive decimal precision and zero baselines", () => {
  assert.throws(() => evaluateChallengeRisk({ ...base, equity: "10000.001" }), /at most 2 decimal places/);
  assert.throws(() => evaluateChallengeRisk({ ...base, initialBalance: "0" }), /greater than zero/);
});

test("does not report losses when equity exceeds balance or daily baseline", () => {
  const result = evaluateChallengeRisk({
    ...base,
    dailyBaselineEquity: "9500.00",
    balance: "9800.00",
    equity: "10000.00",
  });
  assert.equal(result.metrics.dailyLoss, "0.00");
  assert.equal(result.metrics.floatingLoss, "0.00");
  assert.equal(result.status, "ACTIVE");
});

test("rejects malformed signed monetary values and invalid percentage precision", () => {
  assert.throws(() => evaluateChallengeRisk({ ...base, equity: "--1.00" }), /non-negative decimal string/);
  assert.throws(() => evaluateChallengeRisk({ ...base, dailyLossLimitPct: "5.0001" }), /at most 3 decimal places/);
  assert.throws(() => evaluateChallengeRisk({ ...base, profitTargetPct: "0.000" }), /greater than zero/);
});

test("handles negative balance and equity after simulated losses", () => {
  const result = evaluateChallengeRisk({
    ...base,
    balance: "-5.00",
    equity: "-10.00",
  });
  assert.equal(result.status, "FAILED");
  assert.ok(result.breachedRules.includes("DAILY_LOSS_LIMIT"));
  assert.ok(result.breachedRules.includes("TOTAL_LOSS_LIMIT"));
  assert.equal(result.metrics.dailyLoss, "10010.00");
  assert.equal(result.metrics.floatingLoss, "5.00");
});
