import test from "node:test";
import assert from "node:assert/strict";
import { createRateLimitKey } from "./rate-limit-key.js";

const secret = "test-only-secret-with-at-least-32-characters";

test("rate-limit keys are deterministic and case-insensitive for identifiers", () => {
  assert.equal(
    createRateLimitKey("auth:login", "User@Example.com", secret),
    createRateLimitKey("auth:login", "user@example.com", secret),
  );
});

test("rate-limit keys separate scopes and use a secret HMAC", () => {
  const first = createRateLimitKey("auth:login", "user@example.com", secret);
  assert.notEqual(first, createRateLimitKey("auth:register", "user@example.com", secret));
  assert.notEqual(first, createRateLimitKey("auth:login", "user@example.com", "different-test-secret-at-least-32"));
  assert.equal(first.length, 64);
  assert.equal(first.includes("user"), false);
});

test("rejects invalid scope, identifiers and weak secrets", () => {
  assert.throws(() => createRateLimitKey("Auth Login", "user@example.com", secret));
  assert.throws(() => createRateLimitKey("auth:login", "", secret));
  assert.throws(() => createRateLimitKey("auth:login", "x".repeat(321), secret));
  assert.throws(() => createRateLimitKey("auth:login", "user@example.com", "short"));
});
