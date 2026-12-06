import test from "node:test";
import assert from "node:assert/strict";
import { evaluateProtectiveOrder, validateProtectiveOrderLevels } from "./protective-orders.js";

const candle = { open: "100", high: "106", low: "94" };

test("long stop loss is triggered by candle low", () => {
  assert.deepEqual(evaluateProtectiveOrder({ side: "LONG", ...candle, stopLoss: "95", takeProfit: "105" }), {
    reason: "STOP_LOSS", exitPrice: "95", ambiguousIntrabarResolution: "STOP_LOSS_FIRST",
  });
});

test("long take profit is triggered when stop is not touched", () => {
  assert.deepEqual(evaluateProtectiveOrder({ side: "LONG", open: "100", high: "106", low: "98", stopLoss: "95", takeProfit: "105" }), {
    reason: "TAKE_PROFIT", exitPrice: "105", ambiguousIntrabarResolution: null,
  });
});

test("short stop loss and take profit use inverse price directions", () => {
  assert.deepEqual(evaluateProtectiveOrder({ side: "SHORT", open: "100", high: "106", low: "98", stopLoss: "105", takeProfit: "95" }), {
    reason: "STOP_LOSS", exitPrice: "105", ambiguousIntrabarResolution: null,
  });
});

test("stop loss wins if both levels are inside one candle range", () => {
  assert.equal(evaluateProtectiveOrder({ side: "LONG", open: "100", high: "106", low: "94", stopLoss: "95", takeProfit: "105" }).reason, "STOP_LOSS");
});

test("adverse gaps fill stop orders at the candle open", () => {
  assert.deepEqual(evaluateProtectiveOrder({ side: "LONG", open: "92", high: "94", low: "90", stopLoss: "95", takeProfit: "110" }), {
    reason: "STOP_LOSS", exitPrice: "92", ambiguousIntrabarResolution: null,
  });
});

test("favorable gaps fill target orders at the candle open", () => {
  assert.deepEqual(evaluateProtectiveOrder({ side: "LONG", open: "107", high: "109", low: "106", stopLoss: "95", takeProfit: "105" }), {
    reason: "TAKE_PROFIT", exitPrice: "107", ambiguousIntrabarResolution: null,
  });
});

test("uses exact decimal comparisons and rejects inconsistent candles", () => {
  assert.equal(evaluateProtectiveOrder({ side: "LONG", open: "1.0000000001", high: "1.0000000003", low: "1.0000000000", stopLoss: "1.0000000002", takeProfit: null }).reason, "STOP_LOSS");
  assert.throws(() => evaluateProtectiveOrder({ side: "LONG", open: "100", high: "99", low: "98", stopLoss: "95", takeProfit: null }), /inconsistent/);
});

test("validates LONG and SHORT protective levels with exact decimals", () => {
  assert.equal(validateProtectiveOrderLevels({ side: "LONG", entryPrice: "1.0000000002", stopLoss: "1.0000000001", takeProfit: "1.0000000003" }), true);
  assert.equal(validateProtectiveOrderLevels({ side: "SHORT", entryPrice: "1.0000000002", stopLoss: "1.0000000003", takeProfit: "1.0000000001" }), true);
  assert.throws(() => validateProtectiveOrderLevels({ side: "LONG", entryPrice: "1.0000000002", stopLoss: "1.0000000003", takeProfit: null }), /stopLoss/);
  assert.throws(() => validateProtectiveOrderLevels({ side: "SHORT", entryPrice: "1.0000000002", stopLoss: null, takeProfit: "1.0000000003" }), /takeProfit/);
});
