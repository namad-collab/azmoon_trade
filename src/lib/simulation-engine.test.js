import test from "node:test";
import assert from "node:assert/strict";
import { calculateAccountSnapshot, centsToMoney, moneyToCents } from "./simulation-engine.js";

test("marks long and short positions at the latest replay close", () => {
  const result = calculateAccountSnapshot({
    balance: "10000.00",
    markPrice: "105",
    openTrades: [
      { id: "long", side: "LONG", entryPrice: "100", quantity: "2" },
      { id: "short", side: "SHORT", entryPrice: "110", quantity: "1" },
    ],
  });
  assert.equal(result.balance, "10000.00");
  assert.equal(result.unrealizedPnl, "15.00");
  assert.equal(result.equity, "10015.00");
  assert.deepEqual(result.positions, [
    { tradeId: "long", unrealizedPnl: "10.00" },
    { tradeId: "short", unrealizedPnl: "5.00" },
  ]);
});

test("supports negative equity in the educational simulation", () => {
  const result = calculateAccountSnapshot({
    balance: "5.00",
    markPrice: "1",
    openTrades: [{ id: "loss", side: "LONG", entryPrice: "10", quantity: "2" }],
  });
  assert.equal(result.unrealizedPnl, "-18.00");
  assert.equal(result.equity, "-13.00");
});

test("uses exact cents and validates account money bounds", () => {
  assert.equal(moneyToCents("-12.34"), -1234n);
  assert.equal(centsToMoney(-1234n), "-12.34");
  assert.throws(() => moneyToCents("1.001"), /at most two places/);
  assert.throws(() => centsToMoney(10n ** 18n), /DECIMAL/);
});

test("rejects incomplete or malformed snapshots", () => {
  assert.throws(() => calculateAccountSnapshot({ balance: 100, markPrice: "10", openTrades: [] }), /required/);
  assert.throws(() => calculateAccountSnapshot({
    balance: "100.00",
    markPrice: "0",
    openTrades: [{ id: "x", side: "LONG", entryPrice: "10", quantity: "1" }],
  }), /greater than zero/);
});
