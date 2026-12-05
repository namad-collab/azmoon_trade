import test from "node:test";
import assert from "node:assert/strict";
import { calculateTradePnl } from "./trade-math.js";

test("calculates a profitable long position", () => {
  assert.equal(calculateTradePnl({
    side: "LONG",
    entryPrice: "100.00",
    markPrice: "105.50",
    quantity: "2",
  }), "11.00");
});

test("calculates a losing long position", () => {
  assert.equal(calculateTradePnl({
    side: "LONG",
    entryPrice: "105",
    markPrice: "100",
    quantity: "1.5",
  }), "-7.50");
});

test("calculates a profitable short position", () => {
  assert.equal(calculateTradePnl({
    side: "SHORT",
    entryPrice: "250",
    markPrice: "240",
    quantity: "0.25",
  }), "2.50");
});

test("calculates a losing short position", () => {
  assert.equal(calculateTradePnl({
    side: "SHORT",
    entryPrice: "240",
    markPrice: "250",
    quantity: "0.25",
  }), "-2.50");
});

test("preserves small decimal inputs without floating-point arithmetic", () => {
  assert.equal(calculateTradePnl({
    side: "LONG",
    entryPrice: "1.0000000001",
    markPrice: "1.0000000002",
    quantity: "100000.000000",
  }), "0.01");
});

test("rounds half-cent results away from zero", () => {
  assert.equal(calculateTradePnl({
    side: "LONG",
    entryPrice: "10",
    markPrice: "10.005",
    quantity: "1",
  }), "0.01");
  assert.equal(calculateTradePnl({
    side: "SHORT",
    entryPrice: "10",
    markPrice: "10.005",
    quantity: "1",
  }), "-0.01");
});

test("returns zero when mark and entry prices are equal", () => {
  assert.equal(calculateTradePnl({
    side: "LONG",
    entryPrice: "10.25",
    markPrice: "10.25",
    quantity: "3",
  }), "0.00");
});

test("rejects unsupported sides", () => {
  assert.throws(() => calculateTradePnl({
    side: "BUY",
    entryPrice: "10",
    markPrice: "11",
    quantity: "1",
  }), /side must be LONG or SHORT/);
});

test("rejects zero or negative-effective quantities and prices", () => {
  assert.throws(() => calculateTradePnl({
    side: "LONG",
    entryPrice: "10",
    markPrice: "11",
    quantity: "0",
  }), /quantity must be greater than zero/);
  assert.throws(() => calculateTradePnl({
    side: "LONG",
    entryPrice: "0",
    markPrice: "11",
    quantity: "1",
  }), /prices must be greater than zero/);
});

test("rejects floating-point inputs and excessive decimal precision", () => {
  assert.throws(() => calculateTradePnl({
    side: "LONG",
    entryPrice: 10,
    markPrice: "11",
    quantity: "1",
  }), /decimal string/);
  assert.throws(() => calculateTradePnl({
    side: "LONG",
    entryPrice: "10.00000000001",
    markPrice: "11",
    quantity: "1",
  }), /at most 10 decimal places/);
  assert.throws(() => calculateTradePnl({
    side: "LONG",
    entryPrice: "10",
    markPrice: "11",
    quantity: "1.0000001",
  }), /at most 6 decimal places/);
});
