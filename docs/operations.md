# Operations Guide

This guide covers environment configuration, database migrations, health checks, logs, and operational security for Typepress.

## Environment and Configuration

### Source of Truth

- **Template:** [`.env.example`](../.env.example) — canonical list of supported environment variables.
- **Runtime config:** `apps/api/src/config.ts` validates API environment with Zod.
- **Database config:** `packages/db/drizzle.config.ts` uses `DATABASE_URL` for Drizzle Kit.

Copy the template before local development:

```bash
cp .env.example .env
```

### Core Variables

| Variable | Purpose | Notes |
|---|---|---|
| `DATABASE_URL` | PostgreSQL connection string | Required for API runtime, `db:migrate`, `db:push`, `db:seed`, `db:studio`. |
| `REDIS_URL` | Redis connection string | Used by session/cache integrations when Redis session store is enabled. |
| `SESSION_SECRET` | Session/cookie signing secret | **Required in production.** Use a long random value. |
| `SESSION_STORE` | `redis` or `memory` | Defaults: `redis` in production, `memory` in dev/test. Memory store is not suitable for multi-instance production. |
| `API_PORT` / `API_HOST` | API bind settings | Default `8000` / `0.0.0.0`. |
| `ADMIN_URL` | Trusted admin origin | Used by CORS/CSRF trust configuration. |
| `CSRF_TRUSTED_ORIGINS` | Extra trusted origins | Comma-separated; normalize and keep minimal. |
| `NEXT_PUBLIC_API_URL` | Browser API base URL | Used by admin/renderer clients and CSP allowlist defaults. |
| `STORAGE_DRIVER` | `local` or `s3` | Local filesystem or S3/MinIO-compatible storage. |

### Security-Sensitive Configuration

- Never commit `.env` files or secrets.
- Use strong, unique secrets in production (`SESSION_SECRET`, database credentials, MinIO/S3 credentials).
- Set `NODE_ENV=production` for production deployments.
- Keep `ADMIN_URL`/`CSRF_TRUSTED_ORIGINS` explicit; do not use wildcard origins.
- Configure CSP allowlists (`CSP_*_ORIGINS`) when using external CDNs, object storage, telemetry, or embeds.

## Database Migrations

Typepress uses Drizzle ORM. The schema source of truth is `packages/db/src/schema.ts`.

### Standard Workflow

```bash
# 1. Edit schema
# packages/db/src/schema.ts

# 2. Generate SQL migration (no live DB connection required)
pnpm db:generate

# 3. Review generated SQL in packages/db/drizzle/
# 4. Apply migration to a running database
pnpm db:migrate
```

### Command Reference

| Command | Requires DB | Purpose |
|---|---:|---|
| `pnpm db:generate` | No | Generate SQL migrations from schema changes. |
| `pnpm db:migrate` | Yes | Apply committed migrations. |
| `pnpm db:push` | Yes | Push schema directly; prototyping only, no migration files. |
| `pnpm db:seed` | Yes | Seed development/admin data. |
| `pnpm db:studio` | Yes | Open Drizzle Studio. |

### Migration Rules

- **Never edit generated migrations.** Create a new migration instead.
- **Commit generated migrations** under `packages/db/drizzle/`.
- **CI drift check:** CI runs `pnpm db:generate` and fails if it produces uncommitted schema/migration changes.
- **Production:** run `pnpm db:migrate` during deployment before routing traffic to new app code, unless a change is explicitly backward-compatible in staged rollout.

## Health Checks

### API Health Endpoint

The API exposes `GET /health` (no auth) for liveness/operational checks.

Example response fields:

- `status` — `"ok"` when the endpoint responds.
- `timestamp` — server time in ISO format.
- `uptime` — process uptime in seconds.
- `plugins` — loaded plugin summary.
- `plugin_details` — plugin status/details including errors where available.
- `features` — registered feature names.

Example:

```bash
curl -fsS http://localhost:8000/health
```

### GraphQL Health

The GraphQL schema also includes a `health` query for API-level checks:

```graphql
query {
  health {
    status
    uptime
  }
}
```

### Docker Compose Health Checks

`docker/docker-compose.yml` includes health checks for infrastructure services:

- **Postgres:** `pg_isready -U typepress -d typepress`
- **Redis:** `redis-cli ping`
- **MinIO:** `mc ready local`

Check service status:

```bash
docker compose -f docker/docker-compose.yml ps
docker compose -f docker/docker-compose.yml logs -f
```

For production compose, verify service health and add external monitoring/probes at the load balancer or orchestrator level. The API `/health` endpoint is the recommended probe target.

## Logs and Observability

### API Logging

- Fastify is configured with structured logging.
- The custom logger (`apps/api/src/infrastructure/logger.ts`) emits JSON logs in production and readable colored logs in development.
- Sensitive keys matching common secret/token patterns are redacted as `[REDACTED]`.
- Error handling logs full server-side details while returning safe client-facing errors in production.

### Operational Log Practices

- **Do not log secrets:** passwords, session secrets, API keys, tokens, cookies, authorization headers.
- **Include correlation context** where available (request IDs, user IDs, event names) without logging sensitive payloads.
- **Collect stdout/stderr** from containers/process managers and ship to your log platform.
- **Monitor health and error rates:** alert on `/health` failures, elevated 5xx rates, auth abuse/rate-limit spikes, and migration failures.

### Recommended Signals

| Signal | Source | Why it matters |
|---|---|---|
| API liveness | `GET /health` | Detect process/container failure. |
| HTTP 5xx rate | API logs/proxy metrics | Detect regressions and outages. |
| Auth failures/rate limits | API logs | Detect brute-force or abuse. |
| DB connectivity/migration errors | Deploy logs, API logs | Detect startup/deploy failures. |
| Queue/cache dependency health | Redis/Postgres health checks | Detect infrastructure degradation. |

## Security Notes

### Baseline Controls

- **Passwords:** Argon2id for new hashes; legacy bcrypt verification with rehash-on-login is supported where present.
- **Validation:** Zod validation at API boundaries; reject invalid input early.
- **Access control:** Deny by default; use `require_auth`/capability checks and server-side object authorization.
- **Rate limiting:** Global and sensitive-route rate limiting (especially auth).
- **Sessions:** Secure cookie settings, session regeneration/rotation on auth-sensitive events.
- **Logging:** Sensitive-field redaction in logger; avoid raw secret logging.
- **Headers/CSP:** Helmet/security headers and env-driven CSP allowlists in Next.js apps.

### Deployment Security Checklist

- [ ] `SESSION_SECRET` is strong and unique.
- [ ] `NODE_ENV=production`.
- [ ] HTTPS/TLS enabled at edge/reverse proxy.
- [ ] CORS/CSRF trusted origins are explicit.
- [ ] Database/Redis/MinIO credentials are rotated and not committed.
- [ ] Database backups and restore procedure are tested.
- [ ] `/health` is monitored; logs are centralized.
- [ ] Dependency and vulnerability scanning runs in CI.

## CI Quality Gates

GitHub Actions workflow: `.github/workflows/ci.yml`.

It runs on pushes to main/master/develop and on pull requests:

1. `pnpm install --frozen-lockfile`
2. `pnpm lint`
3. `pnpm build`
4. `pnpm test:run`
5. `pnpm db:generate` + migration drift check

This provides a practical baseline gate before merge/deploy.
