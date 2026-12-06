import { createHmac } from "node:crypto";

/**
 * HMAC identifiers so email addresses cannot be recovered with a simple
 * dictionary of SHA-256 hashes. The application secret is never persisted.
 */
export function createRateLimitKey(scope, identifier, secret = process.env.JWT_SECRET) {
  if (typeof scope !== "string" || !/^[a-z0-9:_-]{1,48}$/.test(scope)) {
    throw new TypeError("Invalid rate-limit scope");
  }
  if (typeof identifier !== "string" || identifier.length < 1 || identifier.length > 320) {
    throw new TypeError("Invalid rate-limit identifier");
  }
  if (typeof secret !== "string" || secret.length < 32) {
    throw new TypeError("A strong rate-limit HMAC secret is required");
  }
  return createHmac("sha256", secret)
    .update(scope + "\0" + identifier.trim().toLowerCase(), "utf8")
    .digest("hex");
}
