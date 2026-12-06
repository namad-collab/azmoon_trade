import test from "node:test";
import assert from "node:assert/strict";
import { originPolicy } from "./origin-policy.js";

const appUrl = "https://exam.example.com";

test("accepts an exact same-origin browser request", () => {
  assert.equal(originPolicy({ fetchSite: "same-origin", origin: appUrl, appUrl }), null);
});

test("rejects cross-site fetch metadata", () => {
  assert.equal(originPolicy({ fetchSite: "cross-site", origin: appUrl, appUrl }), 403);
});

test("rejects a different origin, including a sibling subdomain", () => {
  assert.equal(originPolicy({ fetchSite: "same-site", origin: "https://evil.example.com", appUrl }), 403);
});

test("rejects requests without an Origin header", () => {
  assert.equal(originPolicy({ fetchSite: null, origin: null, appUrl }), 403);
});

test("fails closed when APP_URL is not configured", () => {
  assert.equal(originPolicy({ fetchSite: "same-origin", origin: appUrl, appUrl: undefined }), 503);
});

test("rejects malformed origins", () => {
  assert.equal(originPolicy({ fetchSite: "same-origin", origin: "not a url", appUrl }), 403);
});

test("compares normalized origins rather than URL paths", () => {
  assert.equal(originPolicy({ fetchSite: "same-origin", origin: "https://exam.example.com/any/path", appUrl: "https://exam.example.com/app" }), null);
});
