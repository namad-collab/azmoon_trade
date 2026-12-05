# Backend foundation

This branch introduces the first server-side foundation for Azmoon Trade.

## Stack
- Next.js App Router + TypeScript
- PostgreSQL + Prisma
- JWT session cookie (HttpOnly, SameSite=Lax)
- bcrypt password hashing and Zod request validation
- Docker Compose for local PostgreSQL

## Local setup
1. Install Node.js 20 and run `npm install`.
2. Copy `.env.example` to `.env`; set a random `JWT_SECRET` of at least 32 characters and set `APP_URL` to the exact origin used in the browser (for local development: `http://localhost:3000`).
3. Start PostgreSQL: `docker compose up -d db`.
4. Generate Prisma Client: `npm run db:generate`.
5. Create the initial migration: `npm run db:migrate`.
6. Start the app: `npm run dev`.

## Tests
Run `npm test` to execute the origin-policy, fixed-point P&L, challenge-risk, timezone-aware risk-day, and daily-baseline input-validation unit tests. CI runs these tests before the production build.

## API
- `GET /api/health`
- `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`
- `POST /api/organizer/request`
- `GET /api/challenges`, `POST /api/challenges`
- `POST /api/challenges/:id/join`
- `GET /api/admin/organizers/pending`
- `POST /api/admin/users/:id/approve-organizer`
- `GET /api/admin/challenges/pending`
- `POST /api/admin/challenges/:id/review`
- `POST /api/accounts/:id/replay/step` — advances exactly one server-held historical candle for the authenticated exam account

## Replay safety
The replay cursor, symbol and timeframe are stored server-side. Replay reads at most one candle per request from `ChallengeReplayCandle`, keyed by `(challengeId, sequence)`, rather than querying the shared market-candle series with an offset. Exam enrollment is blocked unless the dataset has a contiguous sequence beginning at zero (verified with count/min/max inside the enrollment transaction). Candle rows are challenge-scoped, ordered, and protected by database constraints for nonnegative sequence and internally consistent OHLC values. The rows must be populated from licensed historical data by a trusted import process before participants can enroll.

This is an initial replay primitive, not a finished anti-cheat system. The repository does not yet include a trusted import/verification pipeline for `ChallengeReplayCandle`; until one exists and loads a contiguous sequence starting at zero, exam enrollment remains unavailable. `hidePriceScale` is stored but not yet enforced; chart prices may still reveal the underlying instrument. A production deployment also needs stronger request throttling, concurrency/load testing, immutable audit retention, replay session policies, and server-side trade execution/risk validation.

## Challenge risk calculation (simulation only)

`src/lib/risk-math.js` contains a pure fixed-point evaluator. Monetary inputs must be decimal strings with at most two fractional digits; percentage inputs must be decimal strings with at most three fractional digits. It reports daily loss against the supplied daily-baseline equity, total loss against initial balance, floating loss as balance minus equity, profit target progress, and maximum open-position breaches. A limit is reached at equality. A breached loss/position rule takes precedence over a reached profit target.

Important boundaries:
- The caller must supply a trusted daily-baseline equity captured at the challenge's configured day boundary. `src/lib/risk-day.js` resolves a calendar-day key using the Challenge's explicit IANA timezone and handles daylight-saving changes. The timezone is stored on the Challenge as `riskTimeZone`, validated when the challenge is created, and defaults to UTC. The immutable daily baseline persistence helper validates its input, writes the first trusted snapshot for an account/day, and records an audit event. It must be called only with an equity snapshot captured at the actual configured day boundary; the current replay flow does not yet have historical equity snapshots or a scheduler, so it deliberately does not fabricate a baseline from the first request of the day.
- The caller must supply server-calculated balance/equity and open-position count. This helper does not read the database or calculate open-trade P&L.
- Fees, contract multipliers, slippage, financing, and instrument-specific point/tick conventions are not modeled.
- The helper is not yet wired into trade execution or account status transitions. It is not a production risk-control system and must not be used for real-money trading.

## Security and remaining work
- The browser-only prototype in index.html is not connected to this backend.
- Challenge review uses a conditional state transition inside a serializable transaction so only one reviewer can approve/reject a pending challenge; review queues and public challenge listings are capped at 100 records per response, and expired challenges are omitted from the public listing.
- Replay step distinguishes serialization conflicts (409) from unexpected server failures (500). It still reads from the shared MarketCandle symbol/timeframe series using an offset cursor; a production exam needs an explicit immutable per-challenge replay dataset/window and stronger concealment design. Hiding symbol metadata does not make OHLC values anonymous, and `hidePriceScale` is not enforced by this API.
- Public registration always creates a regular USER; never grant ADMIN through public input.
- Same-origin checks are applied to browser mutation routes using the canonical `APP_URL`; requests without an `Origin` header are rejected. Keep this value aligned with the public application origin.
- Add distributed rate limiting, email verification, password reset, integration/security tests and monitoring before public launch.
- Never send future market candles or hidden exam metadata to a participant browser. Server must own replay cursor, fills, risk checks and leaderboard calculations.
- Use HTTPS and a strong unique JWT secret in production.
