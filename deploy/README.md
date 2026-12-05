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

Generate two independent random values and put one in `POSTGRES_PASSWORD` and the other in `JWT_SECRET`. Set `DOMAIN` and `ACME_EMAIL` to your real domain and operational email. Keep `.env.production` private; it is excluded from Docker build context and must never be committed.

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

The public registration endpoint intentionally cannot grant ADMIN. Register a normal account through the site first. Then use the one-time bootstrap procedure described in the repository README after the admin bootstrap script is added. Never place admin credentials in source control or in the public application environment.

## Backups and maintenance

- Back up PostgreSQL daily to encrypted off-server storage and test restoration before inviting users.
- Keep `.env.production`, database backups and Caddy state out of public repositories.
- Apply application updates only after CI passes; take a database backup before migrations.
- Monitor disk space, database health, Caddy certificate renewal and application logs.
- Restrict SSH and the Docker socket to trusted administrators.

## Release limitations

This profile provides transport security and a persistent database, not full operational assurance. Email verification/password reset, external security review, load testing, immutable audit retention, alerting, a tested backup/restore runbook and licensed replay datasets are still release gates for a broad public launch. Use a limited supervised beta until those controls are complete. The application is an educational simulation only: it does not connect to brokers or execute real-money orders.
