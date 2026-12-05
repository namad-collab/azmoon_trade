import { createHash } from "node:crypto";

/**
 * Hash rate-limit identifiers so emails and other caller identifiers are never
 * persisted in plaintext. Scope separation prevents cross-endpoint collisions.
 */
export function createRateLimitKey(scope, identifier) {
  if (typeof scope !== "string" || !/^[a-z0-9:_-]{1,48}$/.test(scope)) {
    throw new TypeError("Invalid rate-limit scope");
  }
  if (typeof identifier !== "string" || identifier.length < 1 || identifier.length > 320) {
    throw new TypeError("Invalid rate-limit identifier");
  }
  return createHash("sha256")
    .update(scope + "\0" + identifier.trim().toLowerCase(), "utf8")
    .digest("hex");
}
