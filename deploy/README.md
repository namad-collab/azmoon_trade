# Production deployment (Docker + PostgreSQL + Caddy)

This is a single-server deployment profile for a controlled beta. It is not a claim that the application has passed an independent production security review.

## Requirements

- A Linux server with Docker Engine and the Docker Compose plugin
- A domain name with DNS A record pointing to the server (and a correct AAAA record if IPv6 is enabled)
- Inbound TCP ports 80 and 443 available; UDP 443 is optional for HTTP/3
- At least 2 GB RAM recommended for building the Next.js image; build elsewhere and push the image if the server is smaller
- A trusted operator to maintain backups, updates and monitoring

## Configure secrets

From the repository root:

```bash
cp .env.production.example .env.production
openssl rand -hex 32
```

Generate two independent random values and put one in `POSTGRES_PASSWORD` and the other in `JWT_SECRET`. Set `DOMAIN` and `ACME_EMAIL` to your real domain and operational email. Keep `REGISTRATION_ENABLED=false` until the supervised beta is ready; switch it to `true` only when you intentionally open registration, then recreate the app service. Keep `.env.production` private; it is excluded from Docker build context and must never be committed.

The database password should remain hexadecimal so it can be embedded safely in `DATABASE_URL` without URL-encoding ambiguity.

## Start the service

Run from the repository root:

```bash
docker compose --env-file .env.production -f deploy/compose.production.yml config
docker compose --env-file .env.production -f deploy/compose.production.yml up -d --build
docker compose --env-file .env.production -f deploy/compose.production.yml ps
docker compose --env-file .env.production -f deploy/compose.production.yml logs -f app caddy
```

The application container waits for PostgreSQL, applies checked-in Prisma migrations, and then starts Next.js. Caddy obtains and renews HTTPS certificates after DNS and ports are correct. PostgreSQL is not published on a host port and is reachable only on the private Docker network.

Verify `https://YOUR_DOMAIN/api/health` returns HTTP 200 with `status=ok` and `database=connected`.

## Create the first administrator

The public registration endpoint intentionally cannot grant ADMIN. Create the first administrator directly with the guarded one-time script. From a trusted SSH shell on the server:

```bash
read -r -p "Admin email: " ADMIN_EMAIL
read -r -p "Admin display name: " ADMIN_DISPLAY_NAME
read -r -s -p "Admin password (12+ characters): " ADMIN_PASSWORD
printf '\\n'
export ADMIN_EMAIL ADMIN_DISPLAY_NAME ADMIN_PASSWORD
docker compose --env-file .env.production -f deploy/compose.production.yml exec \\
  -e ADMIN_EMAIL -e ADMIN_DISPLAY_NAME -e ADMIN_PASSWORD app npm run admin:bootstrap
unset ADMIN_EMAIL ADMIN_DISPLAY_NAME ADMIN_PASSWORD
```

The command refuses to run if an administrator already exists. Never put admin credentials in source control, the public application environment, or shell history.

## Backups and maintenance

- Back up PostgreSQL daily to encrypted off-server storage and test restoration before inviting users.
- Keep `.env.production`, database backups and Caddy state out of public repositories.
- Apply application updates only after CI passes; take a database backup before migrations.
- Monitor disk space, database health, Caddy certificate renewal and application logs.
- Restrict SSH and the Docker socket to trusted administrators.
- Remove expired authentication rate-limit records daily to keep the PostgreSQL table bounded. From the repository root, run this command from a trusted maintenance shell (and schedule it with the host's cron/systemd timer):

```bash
docker compose --env-file .env.production -f deploy/compose.production.yml exec -T app npm run db:cleanup-rate-limits
```

The cleanup deletes only rows whose `expiresAt` is earlier than the current server time; active rate-limit windows are retained.

## Release limitations

This profile provides transport security and a persistent database, not full operational assurance. Email verification/password reset, external security review, load testing, immutable audit retention, alerting, a tested backup/restore runbook and licensed replay datasets are still release gates for a broad public launch. Use a limited supervised beta until those controls are complete. The application is an educational simulation only: it does not connect to brokers or execute real-money orders.
