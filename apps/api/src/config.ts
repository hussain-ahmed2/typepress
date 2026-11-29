/**
 * Environment Configuration — Zod-validated environment variables.
 *
 * All required env vars are validated at startup. If any are missing,
 * the process crashes immediately with a clear error message.
 * Optional vars have sensible defaults for local development.
 */
import 'dotenv/config';
import { z } from 'zod';

export const env_schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().default(8000),
  API_HOST: z.string().default('0.0.0.0'),
  DATABASE_URL: z.string(),
  REDIS_URL: z.string(),
  SESSION_SECRET: z.string().min(32).default('dev-only-session-secret-change-in-production-32'),
  SESSION_COOKIE_NAME: z.string().default('typepress.sid'),
  SESSION_COOKIE_SECURE: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => {
      if (value === undefined) return undefined;
      return value === 'true';
    }),
  SESSION_STORE: z.enum(['redis', 'memory']).optional(),
  ADMIN_URL: z.string().default('http://localhost:6000'),
  PLUGINS_DIR: z.string().optional(),
  CSRF_PROTECTION: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => {
      if (value === undefined) return undefined;
      return value === 'true';
    }),
  CSRF_TRUSTED_ORIGINS: z.string().optional(),
  // Storage: local filesystem (default) or S3-compatible object storage (MinIO/S3).
  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  STORAGE_LOCAL_PATH: z.string().default('uploads'),
  STORAGE_PUBLIC_URL: z.string().default('/uploads'),
  MINIO_ENDPOINT: z.string().default('localhost'),
  MINIO_PORT: z.coerce.number().default(9000),
  MINIO_ACCESS_KEY: z.string().default('minioadmin'),
  MINIO_SECRET_KEY: z.string().default('minioadmin'),
  MINIO_BUCKET: z.string().default('typepress-media'),
  MINIO_USE_SSL: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  MINIO_REGION: z.string().default('us-east-1'),
  // SMTP: optional; when unset, email service falls back to safe dev logging.
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FROM: z.string().optional(),
  SMTP_SECURE: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => {
      if (value === undefined) return undefined;
      return value === 'true';
    }),
}).superRefine((env, ctx) => {
  // ADMIN_URL is used for CORS/CSRF origin trust; it must be a concrete origin, never wildcard.
  const admin_origin = normalize_origin(env.ADMIN_URL);
  if (env.ADMIN_URL.trim() === '*' || !admin_origin) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['ADMIN_URL'],
      message: 'ADMIN_URL must be a valid absolute URL origin and cannot be "*"',
    });
  }

  if (env.CSRF_TRUSTED_ORIGINS) {
    for (const entry of env.CSRF_TRUSTED_ORIGINS.split(',')) {
      const trimmed = entry.trim();
      if (!trimmed) continue;
      if (trimmed === '*' || !normalize_origin(trimmed)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['CSRF_TRUSTED_ORIGINS'],
          message: `CSRF_TRUSTED_ORIGINS contains invalid origin: "${trimmed}"`,
        });
      }
    }
  }

  // Fail closed for insecure defaults and missing critical secrets in production.
  if (env.NODE_ENV === 'production') {
    if (env.SESSION_SECRET === 'dev-only-session-secret-change-in-production-32') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['SESSION_SECRET'],
        message: 'SESSION_SECRET must be set to a strong secret in production',
      });
    }
    if (!env.DATABASE_URL.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['DATABASE_URL'],
        message: 'DATABASE_URL must be set in production',
      });
    }
    if (!env.REDIS_URL.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['REDIS_URL'],
        message: 'REDIS_URL must be set in production',
      });
    }
  }
});

/** Normalize a URL to its origin; returns null for invalid or wildcard values. */
function normalize_origin(value: string): string | null {
  if (value.trim() === '*') return null;
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

/** Parse and normalize environment config. Exported for targeted security tests. */
export function parse_config(env: NodeJS.ProcessEnv) {
  const parsed_config = env_schema.parse(env);
  return {
    ...parsed_config,
    SESSION_STORE: parsed_config.SESSION_STORE ?? (parsed_config.NODE_ENV === 'production' ? 'redis' : 'memory'),
  };
}

export const config = parse_config(process.env);
