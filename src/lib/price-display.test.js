import test from "node:test";
import assert from "node:assert/strict";
import { denormalizePriceFromHiddenScale, normalizeCandleForHiddenScale, normalizePriceForHiddenScale } from "./price-display.js";

test("normalizes prices to an index of 100 at the reference close", () => {
  assert.equal(normalizePriceForHiddenScale("1.2500000000", "1.2500000000"), "100.00000000");
  assert.equal(normalizePriceForHiddenScale("1.5000000000", "1.2500000000"), "120.00000000");
  assert.equal(normalizePriceForHiddenScale("1.1875000000", "1.2500000000"), "95.00000000");
});

test("normalizes all OHLC fields but preserves time and volume", () => {
  const result = normalizeCandleForHiddenScale({
    time: "2026-01-01T00:00:00.000Z",
    open: "1.0000000000",
    high: "1.1000000000",
    low: "0.9000000000",
    close: "1.0500000000",
    volume: "12.5",
  }, "1.0000000000");
  assert.deepEqual(result, {
    time: "2026-01-01T00:00:00.000Z",
    open: "100.00000000",
    high: "110.00000000",
    low: "90.00000000",
    close: "105.00000000",
    volume: "12.5",
  });
});

test("rejects invalid or zero reference prices", () => {
  assert.throws(() => normalizePriceForHiddenScale("1", "0"), /greater than zero/);
  assert.throws(() => normalizePriceForHiddenScale("1e2", "1"), /DECIMAL/);
});

test("denormalizes hidden-scale indices back to absolute replay prices", () => {
  assert.equal(denormalizePriceFromHiddenScale("100.00000000", "1.2500000000"), "1.2500000000");
  assert.equal(denormalizePriceFromHiddenScale("120.00000000", "1.2500000000"), "1.5000000000");
  assert.equal(denormalizePriceFromHiddenScale("95.00000000", "1.2500000000"), "1.1875000000");
});

test("rejects invalid hidden-scale values during reverse conversion", () => {
  assert.throws(() => denormalizePriceFromHiddenScale("0", "1.25"), /greater than zero/);
  assert.throws(() => denormalizePriceFromHiddenScale("1e2", "1.25"), /DECIMAL/);
});
