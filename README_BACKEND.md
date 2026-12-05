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
2. Copy `.env.example` to `.env`; set a random `JWT_SECRET` of at least 32 characters.
3. Start PostgreSQL: `docker compose up -d db`.
4. Generate Prisma Client: `npm run db:generate`.
5. Create the initial migration: `npm run db:migrate`.
6. Start the app: `npm run dev`.

## API
- `GET /api/health`
- `POST /api/auth/register`
- `POST /api/auth/login`
- `POST /api/auth/logout`
- `GET /api/auth/me`
- `GET /api/challenges` — public published/running challenges
- `POST /api/challenges` — approved organizer/admin challenge submission
- `POST /api/admin/challenges/:id/review` — admin approval/rejection

## Security and remaining work
- The browser-only prototype in `index.html` is not connected to this backend.
- Public registration always creates a regular USER; never grant ADMIN through public input.
- Add rate limiting, email verification, password reset, CSRF/origin protection, automated tests and monitoring before public launch.
- The challenge listing intentionally omits symbol/timeframe fields for all public responses at this stage. Participant-specific allowed chart data must be served by a server-controlled replay API.
- Never send future market candles or hidden exam metadata to a participant browser. Server must own replay cursor, fills, risk checks and leaderboard calculations.
- Use HTTPS and a strong unique JWT secret in production.
