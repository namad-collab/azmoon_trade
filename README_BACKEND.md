# Backend foundation

This branch introduces the first server-side foundation for Azmoon Trade.

## Stack
- Next.js App Router + TypeScript
- PostgreSQL + Prisma
- JWT session cookie (HttpOnly, SameSite=Lax, fixed issuer/audience and HS256-only verification)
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
Run `npm test` to execute the origin-policy, fixed-point P&L, challenge-risk, timezone-aware risk-day, daily-baseline input-validation, replay CSV validation, simulation snapshot, final-return percentage precision, leaderboard tie/ranking, rate-limit identifier hashing, and hidden price-scale normalization unit tests. Run `npm run test:integration` against a migrated PostgreSQL database to verify concurrent enrollment uniqueness, daily-baseline uniqueness, replay-sequence contiguity, and atomic concurrent rate-limit updates. CI runs both unit and database integration tests before the production build.

## API
- `GET /api/health`
- `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`
- `POST /api/organizer/request`
- `GET /api/challenges`, `POST /api/challenges`
- `POST /api/challenges/:id/join`
- `GET /api/challenges/:id/leaderboard` — returns the top 100 participants with pseudonymous labels, live/final return percentages and competition ranking (ties share rank)
- `GET /api/admin/organizers/pending`
- `POST /api/admin/users/:id/approve-organizer`
- `GET /api/admin/challenges/pending` — includes per-timeframe replay candle counts for pending reviews
- `POST /api/admin/challenges/replay-import` — admin-only multipart CSV upload for a challenge and one configured timeframe
- `POST /api/admin/challenges/:id/review`
- `GET /api/accounts` — lists the authenticated user's exam accounts
- `GET /api/accounts/:id/replay/history` — returns only candles already delivered to the authenticated account
- `POST /api/accounts/:id/replay/step` — advances exactly one server-held historical candle and recalculates simulation equity/risk
- `GET /api/accounts/:id/trades` — returns owner-scoped trade history and unrealized P&L at the latest delivered close
- `POST /api/accounts/:id/trades/open` — opens a simulated LONG/SHORT position at the last candle close already delivered to the participant
- `POST /api/accounts/:id/trades/:tradeId/close` — closes an owned open position at the last candle close already delivered to the participant
- `POST /api/accounts/:id/finalize` — finalizes an account after challenge end or replay-data exhaustion, liquidating remaining positions at the last delivered close

## Replay safety
The replay cursor, symbol and timeframe are stored server-side. Replay reads at most one candle per request from `ChallengeReplayCandle`, keyed by `(challengeId, timeframe, sequence)`, rather than querying the shared market-candle series with an offset. Each configured timeframe has an independent zero-based contiguous sequence and timestamp series. Exam enrollment validates the participant's selected timeframe inside the enrollment transaction; challenge publication validates every configured timeframe. Timestamp gaps must be whole multiples of the selected timeframe interval, while whole-interval gaps are permitted for market closures. Without an exchange/session calendar this cannot prove that every market-open candle is present. Candle rows are challenge- and timeframe-scoped, ordered, and protected by database constraints for nonnegative sequence and internally consistent OHLC values. The rows are populated from licensed historical data using either the trusted local CLI importer or the admin-panel CSV upload described below. Both paths validate CSV structure, ISO-8601 timestamps, strictly increasing candle times, positive decimal prices, OHLC consistency, timeframe spacing, and numeric precision before atomically replacing a pre-publication dataset. They generate contiguous zero-based sequence values and record an audit event.

This is an initial replay primitive, not a finished anti-cheat system. The importer must be run only by a trusted operator on a machine with database access, using data the operator is licensed to use. It validates ordering and candle values, but it does not independently prove the vendor source, licensing, completeness of the historical period, or that the timestamps match the declared timeframe. When `hidePriceScale` is enabled, replay candles and displayed trade entry/exit prices are normalized to an index with the first replay candle close as 100; calculations and persisted prices remain unchanged on the server. This conceals absolute price levels from these participant APIs, but relative price movement and P&L remain visible and may still help identify an instrument. A production deployment also needs stronger request throttling, concurrency/load testing, immutable audit retention, and replay session policies.

## Replay dataset import

The CSV file must be UTF-8 with this exact header and six columns (no quoted/comma-containing fields):

```csv
time,open,high,low,close,volume
2026-01-05T00:00:00Z,1.10000,1.10100,1.09900,1.10050,12.5
2026-01-05T00:01:00Z,1.10050,1.10200,1.10000,1.10150,10
```

Timestamps must be ISO-8601 with `Z` or an explicit UTC offset and strictly increase in file order; future-dated candles are rejected. Price fields must be positive decimal values fitting DECIMAL(20,10); volume may be empty and otherwise must fit DECIMAL(24,8). Sequence numbers are generated from zero in file order. Timestamp gaps must be whole multiples of the selected timeframe interval; whole-interval session closures are permitted. Without an exchange/session calendar the validator cannot prove that every market-open candle is present.

**Admin-panel upload (recommended):** sign in with an administrator account, open the management panel, find the challenge under “آزمون‌های در انتظار بررسی”, choose a separate CSV file for each configured timeframe, and select “بارگذاری”. The endpoint accepts multipart form data, files up to 20 MiB, and at most 200,000 rows. It is administrator-only, applies the same parser and timeframe validation as the CLI, records an audit event, and replaces only the selected timeframe. It refuses uploads after publication/rejection or once participants/accounts exist. The review queue shows the imported candle count for each timeframe. Approval remains blocked until every configured timeframe has a valid dataset.

**Trusted local CLI alternative:** after database migrations and Prisma Client generation, run from a trusted machine with `DATABASE_URL` configured:

```bash
npm run replay:import -- <challenge-uuid> <timeframe> <csv-file>
```

The CLI accepts at most 200,000 rows, uses a serializable transaction, and only operates on DRAFT/PENDING_REVIEW challenges with no accounts or participants. The explicit timeframe must be included in the challenge's `allowedTimeframes`; only that timeframe's rows are replaced, leaving other timeframe datasets untouched. A failed import rolls back the replacement. All challenges, including those created by admins, remain pending review until an admin approves them after valid datasets have been loaded.

## Database migration status

A complete initial PostgreSQL baseline migration is now included. CI runs `prisma migrate deploy` against a clean PostgreSQL service and verifies the required tables afterward. Existing deployed databases, if any, must still be explicitly baselined before adopting this new migration history; do not run it blindly against a database with existing tables.

## Simulated trade engine

Trade requests never accept an entry or exit price from the browser. Opening and manual closing use the close of the most recently delivered challenge replay candle (replayCursor - 1); this is the explicit LAST_VISIBLE_CANDLE_CLOSE execution policy. Stop-loss and take-profit triggers are evaluated only when the next replay candle is delivered, never against hidden future data. The server validates ownership, account/challenge state, quantity precision and the current challenge-day baseline inside a serializable transaction.

On every replay step the server marks open positions to the new candle close, calculates gross unrealized P&L with fixed-point arithmetic, updates account equity, and evaluates daily loss, total loss, floating loss, profit target and maximum open positions. The daily baseline for a replay day is captured from the previous delivered close (or initial balance for the first candle) when the first candle of that day is reached; the baseline is immutable for that account/day. A PASSED or FAILED result is terminal and liquidates remaining simulated positions at that already-delivered candle close. Terminal participant records persist the final return percentage, rounded to four decimal places, for later result reporting.

Limitations: this is a simplified educational simulator. P&L is gross price-difference times quantity; fees, spreads, contract multipliers, leverage, financing, margin, slippage, tick sizes and instrument-specific conventions are not modeled. Risk is evaluated at replay candle closes; intrabar excursions are not evaluated. Protective stop-loss and take-profit levels can be attached to simulated positions. The server evaluates them against each newly revealed replay candle's OHLC range; stop loss takes precedence if both levels are touched within the same candle because the intrabar path is unknown. Adverse stop gaps and favorable target gaps are filled at the candle open. This is a deterministic OHLC approximation, not tick-level execution; partial fills and intrabar sequencing are not modeled. Do not interpret these results as broker execution or real-money risk controls.

## Challenge risk calculation (simulation only)

`src/lib/risk-math.js` contains a pure fixed-point evaluator. Monetary inputs must be decimal strings with at most two fractional digits; percentage inputs must be decimal strings with at most three fractional digits. It reports daily loss against the supplied daily-baseline equity, total loss against initial balance, floating loss as balance minus equity, profit target progress, and maximum open-position breaches. A limit is reached at equality. A breached loss/position rule takes precedence over a reached profit target.

Important boundaries:
- The Challenge stores an explicit IANA `riskTimeZone` (validated at creation; UTC by default). `src/lib/risk-day.js` derives each replay candle's calendar-day key in that timezone, including daylight-saving transitions. When replay reaches the first candle of a new challenge-local day, the server captures the prior delivered close's calculated equity as that account/day's immutable baseline; sequence zero uses the account's initial balance. This is a historical replay boundary, not a wall-clock scheduler for live trading. The baseline is persisted once per account/day and audited inside the replay transaction.
- The replay, simulated trade-open, trade-close and finalization routes calculate balance/equity and open-position counts on the server and pass those values to the pure evaluator. The evaluator itself does not query the database or calculate P&L.
- Fees, contract multipliers, slippage, financing, and instrument-specific point/tick conventions are not modeled.
- These checks are wired into the educational simulation flow only. They are not production risk controls and must not be used for real-money trading.

## Security and remaining work
- The Next.js home dashboard at `/` is connected to authentication, challenge, replay and simulated trade APIs. Organizer requests, challenge creation and admin review panels are available. The dashboard renders a responsive canvas candlestick chart with replay play/pause and speed controls, latest-visible-candle execution, and active entry/stop-loss/take-profit overlays. The chart is an incremental custom implementation, not full TradingView parity. The legacy `index.html` remains a static prototype.
- Challenge review uses a conditional state transition inside a serializable transaction so only one reviewer can approve/reject a pending challenge; review queues and public challenge listings are capped at 100 records per response. Public listings retain PUBLISHED/RUNNING challenges after their organizer-defined `endsAt`, mark them as ended in the UI, and disable new enrollment; historical candle timestamps never determine challenge end status. The join API independently enforces the organizer-defined start/end window, while existing participants retain access to their accounts and replay history.
- Replay step reads challenge-scoped candles by exact sequence and distinguishes serialization conflicts (409) from unexpected server failures (500). Challenge creation always enters `PENDING_REVIEW`; admin approval is blocked until the replay dataset is contiguous from sequence zero. When `hidePriceScale` is enabled, replay/history/step and trade display APIs return normalized relative prices rather than absolute OHLC/entry/exit levels. Server-side calculations continue to use the original stored prices. Relative movement and P&L can still reveal characteristics of the underlying instrument, so this is price-level concealment rather than full anonymization.
- Public registration creates only a regular USER and is opt-in via `REGISTRATION_ENABLED=true` (false/ unset means closed); never grant ADMIN through public input. Production Compose defaults registration to closed for a supervised beta. Session JWTs are restricted to the application issuer/audience and HS256 algorithm during verification.
- Same-origin checks are applied to browser mutation routes using the canonical `APP_URL`; requests without an `Origin` header are rejected. Keep this value aligned with the public application origin. Global browser headers disable MIME sniffing and framing, restrict referrer disclosure, and disable camera/microphone/geolocation permissions.
- Login attempts use PostgreSQL-backed atomic fixed-window limits (8 attempts per normalized email per 15 minutes, plus a 600-request global safety ceiling per 15 minutes). Registration uses 3 attempts per normalized email per hour, plus a 100-request global ceiling per hour. Identifiers are HMAC-SHA-256 hashed with the server secret before storage; no forwarded-IP header is trusted. If rate-limit storage is unavailable, login and registration fail closed with HTTP 503. Expired rate-limit rows should be periodically purged with `DELETE FROM "RateLimitBucket" WHERE "expiresAt" < NOW()` as database maintenance.
- Pending organizer-review results are capped at 100 records. Organizer-role requests use a conditional state transition in a serializable transaction, preventing repeated/concurrent requests from emitting duplicate audit events. Registration also handles the database unique-email race as HTTP 409.
- PostgreSQL integration checks exercise concurrent enrollment (one winner), account/day baseline uniqueness, and both contiguous and gapped replay sequences. These checks run in CI against the migrated PostgreSQL service.
- The authentication endpoints now use database-backed shared rate limiting, but the global ceilings are coarse abuse controls rather than per-network controls. If network-level throttling is needed, configure it at a trusted edge/reverse proxy; do not trust arbitrary forwarded-IP headers. Email verification, password reset, broader endpoint-level security tests and monitoring remain required before public launch.
- A production Docker image and single-server Compose profile are provided in `Dockerfile` and `deploy/`. PostgreSQL is private to the Compose network; Caddy terminates HTTPS. The app container applies Prisma migrations before starting. Configure real secrets and DNS as described in [deploy/README.md](deploy/README.md); do not commit `.env.production`.
- Never send future market candles or hidden exam metadata to a participant browser. Server must own replay cursor, fills, risk checks and leaderboard calculations.
- Use HTTPS and a strong unique JWT secret in production.


## Interactive replay chart (initial professional chart layer)

The participant chart now uses a responsive canvas renderer with a TradingView-inspired dark trading layout. It displays historical candles and volume, price-axis grid labels, a crosshair, horizontal pan through the visible replay window, zoom controls, and active trade entry/stop-loss/take-profit levels. Drawing tools let the participant click the chart to populate stop-loss and take-profit prices, including a two-click risk/reward workflow that previews risk and reward zones against the last visible candle close. These controls are presentation and order-entry aids; the server remains authoritative for execution price, protective-level validation, risk checks, and replay-triggered exits. Market orders execute at the close of the latest candle already revealed by Replay, never at a future candle price.

This is an incremental chart foundation, not a claim of full TradingView feature parity. Trendline and horizontal-level drawings are saved in browser local storage, scoped to the account, challenge, and timeframe; they can be selected and deleted individually or cleared together. Trendline endpoints can be dragged independently, and horizontal levels can be moved vertically. A two-point measurement tool displays absolute and percentage price change, candle distance across the loaded replay history, and elapsed time. Vertical price zoom is independent from candle-count zoom: use the price-axis zoom controls or Shift+mouse-wheel over the chart; the latest-price reset restores the default scale. When a valid stop-loss and take-profit are set, the chart displays their risk/reward ratio relative to the last visible candle close. Drawings are browser/device-local and are not synchronized across devices. A full indicator catalog, multi-pane layouts, advanced scale modes, and deeper replay navigation remain future work. Existing open-position SL/TP lines can be dragged on the chart; releasing a line persists the new levels through an owner-scoped, same-origin API that validates the levels against the stored entry price and writes trade/audit events. The account panel also provides editable SL/TP fields. When hidden price scale is enabled, chart-index values are converted back to absolute stored prices on the server before validation.
