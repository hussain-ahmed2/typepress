# Security Guide

## Overview

Typepress implements multiple security layers to protect against common web vulnerabilities.

## Security Features

### 1. Password Security

**bcrypt Hashing**
- Cost factor: 12 (recommended minimum)
- Automatic salt generation
- Constant-time comparison

**Password Requirements**
- Minimum 8 characters
- At least 1 uppercase letter
- At least 1 lowercase letter
- At least 1 number

```typescript
// Password validation in auth service
const result = service.validate_password_strength(password);
if (!result.valid) {
  return { success: false, error: result.error };
}
```

### 2. Session Security

**Secure Cookies**
```typescript
await app.register(session, {
  secret: config.SESSION_SECRET,
  cookie: {
    secure: true,      // HTTPS only in production
    httpOnly: true,    // No JavaScript access
    sameSite: 'lax',   // CSRF protection
    maxAge: 24 * 60 * 60 * 1000, // 24 hours
  },
});
```

**Session Regeneration**
- Session ID regenerated on login (prevents session fixation)
- Session destroyed on logout

### 3. Rate Limiting

```typescript
// Global: 100 requests/minute
// Auth: 5 attempts/minute
// Search: 30 requests/minute
await app.register(rateLimit, {
  max: 100,
  timeWindow: '1 minute',
});
```

### 4. Account Lockout

- 5 failed login attempts → account locked
- 15-minute lockout duration
- Automatic unlock after timeout

```typescript
// In auth service
if (this.is_account_locked(email)) {
  return { error: 'ACCOUNT_LOCKED', message: 'Try again in 15 minutes' };
}
```

### 5. Security Headers (Helmet)

```typescript
await app.register(helmet, {
  contentSecurityPolicy: false, // Configure per-app
  crossOriginEmbedderPolicy: false,
});
```

Headers included:
- X-Content-Type-Options: nosniff
- X-Frame-Options: DENY
- X-XSS-Protection: 1; mode=block
- Strict-Transport-Security (HSTS)
- Referrer-Policy

### 5a. Next.js CSP AllowLists (Admin/Renderer)

Admin and renderer apps set Content-Security-Policy in `next.config.ts` with env-driven origin allowlists. Production avoids broad `https:`/`http:`/`ws:` scheme sources where possible.

| Env var | CSP directive(s) | Notes |
|---|---|---|
| `CSP_CONNECT_ORIGINS` | `connect-src` | Extra API/websocket/telemetry origins |
| `CSP_MEDIA_ORIGINS` | `img-src`, `media-src` | CDN/object-storage media origins |
| `CSP_SCRIPT_ORIGINS` | `script-src` | Trusted script CDN origins |
| `CSP_STYLE_ORIGINS` | `style-src` | Trusted style CDN origins |
| `CSP_FONT_ORIGINS` | `font-src` | Trusted font CDN origins |
| `CSP_FRAME_ORIGINS` | `frame-src` (renderer) | Embed providers; admin keeps `frame-src 'none'` |

Defaults/ergonomics:
- `NEXT_PUBLIC_API_URL` origin is auto-included for connect/img/media; its ws(s) equivalent is added to connect-src.
- `STORAGE_PUBLIC_URL` origin is auto-included for img/media when absolute.
- Development allows loopback origins (`localhost`, `127.0.0.1`, any port) for local API/media/embeds and includes `'unsafe-eval'` for Next.js dev tooling.
- `script-src` keeps `'unsafe-inline'` and `style-src` keeps `'unsafe-inline'` for Next.js/Tailwind/shadcn compatibility; nonce-based strict CSP would require middleware nonce plumbing.

### 6. Input Validation

All inputs validated with Zod schemas:

```typescript
const schema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
});

const result = schema.safeParse(input);
if (!result.success) {
  return reply.status(400).send({ error: 'VALIDATION_ERROR' });
}
```

### 7. CORS Configuration

```typescript
await app.register(cors, {
  origin: config.trusted_origins, // ADMIN_URL + CSRF_TRUSTED_ORIGINS, normalized/deduped
  credentials: true,
});
```

## Security Checklist

### Authentication
- [x] Password hashing with bcrypt (cost 12)
- [x] Session regeneration on login
- [x] Account lockout after failed attempts
- [x] Password complexity validation
- [x] Secure cookie flags

### Authorization
- [x] Capability-based permissions
- [x] Role-based access control
- [x] Admin-only endpoints protected

### Input Validation
- [x] Zod schemas on all inputs
- [x] Request size limits
- [x] SQL injection prevention (Drizzle parameterized queries)

### Transport Security
- [x] HTTPS in production
- [x] HSTS headers
- [x] CORS configured

### Rate Limiting
- [x] Global rate limit
- [x] Auth-specific rate limit
- [x] Search rate limit

## Production Recommendations

### Environment Variables

```env
# Use strong, unique secrets
SESSION_SECRET=$(openssl rand -hex 32)
POSTGRES_PASSWORD=$(openssl rand -hex 16)

# Enable HTTPS
COOKIE_SECURE=true

# Restrict CORS/CSRF trusted origins (never use *)
ADMIN_URL=https://admin.yourdomain.com
# CSRF_TRUSTED_ORIGINS=https://admin.yourdomain.com,https://ops.yourdomain.com
```

### Docker Security

```yaml
services:
  api:
    environment:
      NODE_ENV: production
      COOKIE_SECURE: "true"
    # Don't expose unnecessary ports
    # Use read-only filesystem where possible
```

### Database Security

```bash
# Use strong passwords
# Limit database user permissions
# Enable SSL for connections
# Regular backups
```

## Common Vulnerabilities Prevented

| Vulnerability | Prevention |
|---|---|
| SQL Injection | Drizzle parameterized queries / `sql` tags |
| XSS | Input validation, CSP headers |
| CSRF | SameSite cookies, CORS |
| Brute Force | Rate limiting, account lockout |
| Session Fixation | Session regeneration on login |
| Password Cracking | bcrypt with cost factor 12 |
| Man-in-the-Middle | HTTPS, HSTS |
| Clickjacking | X-Frame-Options: DENY |
