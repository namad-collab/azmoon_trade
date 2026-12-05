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
Run `npm test` to execute the origin-policy unit tests. CI runs these tests before the production build.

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
The replay cursor, symbol and timeframe are stored server-side. The endpoint returns at most one candle per request, checks account ownership and challenge schedule, applies a short step interval, and omits hidden symbol/timeframe metadata from the response. The MarketCandle table must be populated with licensed historical data before this endpoint can serve charts.

This is an initial replay primitive, not a finished anti-cheat system. hidePriceScale is stored but not yet enforced; chart prices may still reveal the underlying instrument. A production deployment also needs stronger request throttling, concurrency/load testing, immutable audit retention, replay session policies, and server-side trade execution/risk validation.

## Security and remaining work
- The browser-only prototype in index.html is not connected to this backend.
- Public registration always creates a regular USER; never grant ADMIN through public input.
- Same-origin checks are applied to browser mutation routes using the canonical `APP_URL`; requests without an `Origin` header are rejected. Keep this value aligned with the public application origin.
- Add distributed rate limiting, email verification, password reset, integration/security tests and monitoring before public launch.
- Never send future market candles or hidden exam metadata to a participant browser. Server must own replay cursor, fills, risk checks and leaderboard calculations.
- Use HTTPS and a strong unique JWT secret in production.
