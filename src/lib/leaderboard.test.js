import test from "node:test";
import assert from "node:assert/strict";
import { rankLeaderboardEntries } from "./leaderboard.js";

test("ranks highest equity first and gives equal equity the same competition rank", () => {
  const result = rankLeaderboardEntries([
    { accountId: "c", equity: "10500.00", initialBalance: "10000.00", status: "ACTIVE", registeredAt: "2026-12-05T10:02:00.000Z" },
    { accountId: "a", equity: "11000.00", initialBalance: "10000.00", status: "PASSED", registeredAt: "2026-12-05T10:00:00.000Z" },
    { accountId: "b", equity: "11000.00", initialBalance: "10000.00", status: "ACTIVE", registeredAt: "2026-12-05T10:01:00.000Z" },
    { accountId: "d", equity: "9000.00", initialBalance: "10000.00", status: "FAILED", registeredAt: "2026-12-05T10:03:00.000Z" },
  ]);

  assert.deepEqual(result.map(({ accountId, rank }) => [accountId, rank]), [
    ["a", 1],
    ["b", 1],
    ["c", 3],
    ["d", 4],
  ]);
});

test("supports negative equity and rejects malformed entries", () => {
  const result = rankLeaderboardEntries([
    { accountId: "loss", equity: "-10.00", initialBalance: "100.00", status: "FAILED", registeredAt: "2026-12-05T10:00:00.000Z" },
    { accountId: "zero", equity: "0.00", initialBalance: "100.00", status: "ACTIVE", registeredAt: "2026-12-05T10:01:00.000Z" },
  ]);
  assert.deepEqual(result.map(({ accountId, rank }) => [accountId, rank]), [["zero", 1], ["loss", 2]]);
  assert.throws(() => rankLeaderboardEntries([{ accountId: "bad", equity: "not-money", initialBalance: "100.00", status: "ACTIVE", registeredAt: "x" }]));
});
