# Deployment Guide

This guide covers practical deployment steps for Typepress. For environment variables, migrations, health checks, logs, and security controls, see [Operations](./operations.md).

## Prerequisites

- Docker and Docker Compose (recommended for infrastructure)
- Node.js 24+ and pnpm 9+ (for building/running from source)
- PostgreSQL 16+ and Redis 7+ (managed or self-hosted)
- TLS certificate and reverse proxy for production

## Development / Local Stack

```bash
# Install dependencies
pnpm install

# Start infrastructure (Postgres, Redis, MinIO)
pnpm docker:up

# Configure environment
cp .env.example .env

# Generate and apply migrations
pnpm db:generate
pnpm db:migrate

# Optional: seed development data
pnpm db:seed

# Start apps
pnpm dev
```

Default local ports (from `.env.example` / compose):

| Service | Port |
|---|---:|
| API | 8000 |
| Admin | 8001 |
| Renderer | 8002 |
| PostgreSQL (Docker) | 5433 |
| Redis (Docker) | 6380 |
| MinIO API | 9000 |
| MinIO Console | 9001 |

## Production Deployment

### 1. Configure Environment

Create a production env file or inject environment variables through your platform secrets manager.

```bash
cp .env.example .env.production
```

Set at minimum:

- `NODE_ENV=production`
- `DATABASE_URL` (managed PostgreSQL or production DB)
- `REDIS_URL` (managed Redis; required for multi-instance/session consistency)
- `SESSION_SECRET` (strong random secret)
- `ADMIN_URL` and `CSRF_TRUSTED_ORIGINS` (explicit trusted origins)
- `NEXT_PUBLIC_API_URL` / app URLs as needed by your deployment

Generate secrets safely:

```bash
openssl rand -hex 32  # SESSION_SECRET
openssl rand -hex 24  # DB/password secrets
```

### 2. Build

```bash
pnpm install --frozen-lockfile
pnpm build
```

CI should run the same quality gates before deployment: lint, build, tests, and migration drift check (see `.github/workflows/ci.yml`).

### 3. Run Migrations

Apply migrations before switching traffic to new app code:

```bash
pnpm db:migrate
```

If you deploy with containers, run the migration as a one-off release task/job using the same image/version as the API.

### 4. Start Services

Start API, admin, and renderer with your process manager or container platform. Ensure:

- API is reachable by admin/renderer/server-side code.
- Public URLs are configured correctly.
- Health checks point to `GET /health` on the API.

### 5. Reverse Proxy / TLS

Terminate TLS at a reverse proxy or ingress. Route traffic based on your topology, for example:

- `/api` → API service
- `/socket.io` → API service (WebSocket upgrade enabled)
- `/admin` → Admin app
- `/` → Renderer app

Use HTTPS in production and set HSTS/security headers at the edge as appropriate.

## Docker Compose (Production Template)

`docker/docker-compose.prod.yml` provides a starting template for containerized deployments. Review and adapt it before use:

- Verify referenced Dockerfiles/build contexts exist in your deployment setup.
- Provide required secrets (`POSTGRES_PASSWORD`, `SESSION_SECRET`, etc.) via env/secret manager.
- Add/confirm health checks and restart policies for your platform.
- Place TLS termination in front of nginx/ingress.

```bash
docker compose -f docker/docker-compose.prod.yml up -d
docker compose -f docker/docker-compose.prod.yml ps
```

## Health Checks and Observability

- **API liveness:** `GET /health`
- **GraphQL:** `POST /api/graphql` with `query { health { status uptime } }`
- **Logs:** collect stdout/stderr; API uses structured logging and redacts sensitive fields.

See [Operations](./operations.md) for details.

## Backup and Recovery

At minimum, back up PostgreSQL regularly and test restores.

```bash
# Example logical backup (adjust host/user/db for your environment)
pg_dump "$DATABASE_URL" | gzip > "backup-$(date +%Y%m%d-%H%M%S).sql.gz"
```

Recovery checklist:

1. Restore database backup to a safe environment.
2. Run `pnpm db:migrate` only if needed for the target app version.
3. Validate `/health`, auth, and critical content flows.
4. Document RPO/RTO and backup retention.

## Deployment Checklist

- [ ] CI quality gates pass.
- [ ] Secrets configured in secret manager (not committed).
- [ ] Migrations applied successfully.
- [ ] `/health` returns OK after deploy.
- [ ] Logs and alerts are wired up.
- [ ] Backup/restore path tested.
- [ ] TLS, CORS/CSRF origins, and security headers verified.
