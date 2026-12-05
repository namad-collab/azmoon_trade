import { prisma } from "@/lib/prisma";
import { createRateLimitKey } from "@/lib/rate-limit-key";

type RateLimitResult = {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
};

/**
 * PostgreSQL-backed fixed-window limiter. One atomic UPSERT serializes updates
 * for a key across app instances; no process-local memory or untrusted proxy IP
 * headers are involved. Identifiers are SHA-256 hashed before persistence.
 */
export async function consumeRateLimit(input: {
  scope: string;
  identifier: string;
  limit: number;
  windowMs: number;
  now?: Date;
}): Promise<RateLimitResult> {
  const { scope, identifier, limit, windowMs } = input;
  const now = input.now ?? new Date();
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100_000) {
    throw new RangeError("Rate limit must be a positive bounded integer");
  }
  if (!Number.isSafeInteger(windowMs) || windowMs < 1_000 || windowMs > 31_536_000_000) {
    throw new RangeError("Rate-limit window is outside supported bounds");
  }
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new TypeError("Rate-limit clock must be a valid Date");
  }

  const key = createRateLimitKey(scope, identifier);
  const cutoff = new Date(now.getTime() - windowMs);
  const expiresAt = new Date(now.getTime() + windowMs);
  const rows = await prisma.$queryRaw<Array<{ count: number; windowStartedAt: Date }>>`
    INSERT INTO "RateLimitBucket" ("key", "windowStartedAt", "count", "expiresAt")
    VALUES (${key}, ${now}, 1, ${expiresAt})
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE
        WHEN "RateLimitBucket"."windowStartedAt" <= ${cutoff} THEN 1
        ELSE "RateLimitBucket"."count" + 1
      END,
      "windowStartedAt" = CASE
        WHEN "RateLimitBucket"."windowStartedAt" <= ${cutoff} THEN ${now}
        ELSE "RateLimitBucket"."windowStartedAt"
      END,
      "expiresAt" = CASE
        WHEN "RateLimitBucket"."windowStartedAt" <= ${cutoff} THEN ${expiresAt}
        ELSE "RateLimitBucket"."expiresAt"
      END
    RETURNING "count", "windowStartedAt"
  `;
  const row = rows[0];
  if (!row) throw new Error("Rate-limit storage returned no row");
  const resetAt = row.windowStartedAt.getTime() + windowMs;
  return {
    allowed: row.count <= limit,
    remaining: Math.max(0, limit - row.count),
    retryAfterSeconds: Math.max(1, Math.ceil((resetAt - now.getTime()) / 1000)),
  };
}

export function rateLimitResponseHeaders(result: RateLimitResult): HeadersInit {
  return {
    "Retry-After": String(result.retryAfterSeconds),
    "X-RateLimit-Remaining": String(result.remaining),
  };
}
