import test from "node:test";
import assert from "node:assert/strict";
import { createRateLimitKey } from "./rate-limit-key.js";

test("rate-limit keys are deterministic and case-insensitive for identifiers", () => {
  assert.equal(createRateLimitKey("auth:login", "User@Example.com"), createRateLimitKey("auth:login", "user@example.com"));
});

test("rate-limit keys separate scopes and do not expose identifiers", () => {
  const first = createRateLimitKey("auth:login", "user@example.com");
  assert.notEqual(first, createRateLimitKey("auth:register", "user@example.com"));
  assert.equal(first.length, 64);
  assert.equal(first.includes("user"), false);
});

test("rejects invalid scope and empty/oversized identifiers", () => {
  assert.throws(() => createRateLimitKey("Auth Login", "user@example.com"));
  assert.throws(() => createRateLimitKey("auth:login", ""));
  assert.throws(() => createRateLimitKey("auth:login", "x".repeat(321)));
});
