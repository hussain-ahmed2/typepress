# Security Guide

This document summarizes Typepress security controls and deployment expectations. For operational procedures (env, migrations, health checks, logs), see [Operations](./operations.md).

## Security Principles

- **Deny by default:** every protected endpoint requires explicit authentication/authorization.
- **Validate at boundaries:** all external input is validated (Zod at API boundaries).
- **Least privilege:** capabilities/roles limit access to sensitive operations.
- **Defense in depth:** secure defaults, rate limiting, secure headers, redacted logs, and CI quality gates.

## Authentication and Passwords

### Password Hashing

- **Primary algorithm:** Argon2id via `@node-rs/argon2`.
- **Legacy compatibility:** legacy bcrypt hashes can be verified and rehashed on successful login (transparent migration path).
- **No plaintext password storage.**

### Password Policy

The auth service enforces defense-in-depth password checks, including:

- Minimum length: 12 characters
- Maximum length: 128 characters
- At least one uppercase, one lowercase, and one number
- No whitespace

Always enforce strong password policies at API validation and service layers.

### Auth Abuse Protection

- **Global rate limit:** default 100 requests/minute (configurable via `RATE_LIMIT_GLOBAL`).
- **Auth route default:** 10 requests/minute for `/api/auth/*` unless a route sets an explicit limit (configurable via `RATE_LIMIT_AUTH`).
- **Store:** Redis-backed rate limiting when Redis is configured; in-memory fallback otherwise.
- **Account protections:** lockout/cooldown and generic auth errors to reduce brute-force and enumeration risk.

## Sessions and CSRF/CORS

- Configure `SESSION_SECRET` with a strong random value in production.
- Use secure cookie settings in production (`HttpOnly`, `Secure`, appropriate `SameSite`).
- Set `SESSION_STORE=redis` for multi-instance production deployments.
- Keep CORS/CSRF trusted origins explicit:
  - `ADMIN_URL` is always trusted.
  - `CSRF_TRUSTED_ORIGINS` can add comma-separated extra origins.
  - Do **not** use wildcard origins in production.

## Input Validation and Injection Prevention

- Validate body/query/params with Zod before processing.
- Use Drizzle parameterized queries / `sql` tags; never concatenate untrusted SQL.
- Prevent XSS by escaping/sanitizing untrusted content before rendering.
- Validate file paths, filenames, URLs, and MIME types for uploads and file access.
- Never pass untrusted input to shell commands.

## Security Headers and CSP

The API uses Helmet for security headers. Next.js admin/renderer configure CSP with env-driven allowlists.

Relevant CSP env vars:

| Variable | Purpose |
|---|---|
| `CSP_CONNECT_ORIGINS` | Extra `connect-src` origins (API, websocket, telemetry) |
| `CSP_MEDIA_ORIGINS` | Extra `img-src` / `media-src` origins |
| `CSP_SCRIPT_ORIGINS` | Extra `script-src` origins |
| `CSP_STYLE_ORIGINS` | Extra `style-src` origins |
| `CSP_FONT_ORIGINS` | Extra `font-src` origins |
| `CSP_FRAME_ORIGINS` | Extra `frame-src` origins for renderer embeds |

Notes:

- `NEXT_PUBLIC_API_URL` origin is auto-included for connect/img/media where configured.
- `STORAGE_PUBLIC_URL` origin is auto-included for img/media when absolute.
- Production should avoid broad scheme sources; use explicit trusted origins.

## Logging and Secrets

- Never commit `.env` files or credentials.
- Do not log secrets, passwords, raw tokens, session IDs, or sensitive PII.
- API logger redacts common sensitive keys (`password`, `secret`, `token`, `cookie`, `authorization`, API keys, etc.) as `[REDACTED]`.
- Fastify logger redaction and centralized error handling reduce accidental leakage.
- Return safe, generic errors to clients in production; keep detailed diagnostics server-side.

## API and Platform Hardening

- **Health endpoint:** `GET /health` for liveness checks; monitor it externally.
- **Body limits / upload validation:** enforce request size limits and validate uploads.
- **Dependency security:** keep dependencies updated; review high/critical advisories.
- **Backups:** back up PostgreSQL regularly and test restore procedures.
- **TLS:** terminate HTTPS at edge/reverse proxy; enable HSTS in production.

## CI Security/Quality Gates

GitHub Actions CI (`.github/workflows/ci.yml`) runs on push/PR:

- Install with locked dependencies
- Lint
- Build
- Tests (`pnpm test:run`)
- DB migration drift check (`pnpm db:generate` + uncommitted diff guard)

These gates catch regressions early; they do not replace security reviews, threat modeling, or dependency scanning.

## Security Checklist

### Authentication & Authorization
- [x] Argon2id password hashing with legacy bcrypt migration path
- [x] Password complexity/length validation
- [x] Rate limiting on global and auth routes
- [x] Capability-based authorization checks
- [x] Session/cookie hardening controls

### Data & Input Safety
- [x] Zod validation at API boundaries
- [x] Parameterized database access via Drizzle
- [x] Sensitive-field log redaction
- [x] CORS/CSRF trusted-origin configuration

### Operations
- [x] Health endpoint for monitoring
- [x] CI quality gates including migration drift check
- [ ] Centralized log/alert platform configured per deployment (environment-specific)
- [ ] Dependency vulnerability scanning/policy enforced per org (environment-specific)
