import { create_logger } from './logger';
/**
 * Rate Limiting — Configurable rate limits for API endpoints.
 *
 * Defaults:
 *   - Global: 100 requests/minute
 *   - Auth (/api/auth/*): 10 requests/minute unless a route sets an explicit limit
 *
 * Route-specific limits can override defaults via Fastify route config:
 *   config: { rateLimit: { max, timeWindow } }
 *
 * Multi-instance: when a Redis client is provided, @fastify/rate-limit uses it
 * as shared store so limits apply across instances.
 */
import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance } from 'fastify';
import type Redis from 'ioredis';

const log = create_logger('Security');

interface RateLimitRouteConfig {
  rateLimit?: {
    max?: number;
    timeWindow?: string | number;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

/** Parse a positive integer env var with a safe fallback. */
function parse_positive_int(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export async function register_rate_limiting(app: FastifyInstance, redis?: Redis): Promise<void> {
  const global_max = parse_positive_int(process.env.RATE_LIMIT_GLOBAL, 100);
  const auth_max = parse_positive_int(process.env.RATE_LIMIT_AUTH, 10);

  // Apply stricter default for auth endpoints unless the route explicitly configures rateLimit.
  app.addHook('onRoute', (route_options) => {
    const url = route_options.url;
    if (typeof url !== 'string' || !url.startsWith('/api/auth')) return;

    const existing_config = (route_options.config ?? {}) as RateLimitRouteConfig;
    if (existing_config.rateLimit) return;

    route_options.config = {
      ...existing_config,
      rateLimit: {
        max: auth_max,
        timeWindow: '1 minute',
      },
    };
  });

  await app.register(rateLimit, {
    global: true,
    max: global_max,
    timeWindow: '1 minute',
    // Use Redis as shared store when available for multi-instance consistency.
    ...(redis ? { redis } : {}),
    addHeaders: {
      'x-ratelimit-limit': true,
      'x-ratelimit-remaining': true,
      'x-ratelimit-reset': true,
      'retry-after': true,
    },
    errorResponseBuilder: (_request, context) => {
      const error = new Error(
        `Rate limit exceeded. Try again in ${Math.ceil(context.ttl / 1000)} seconds.`,
      ) as Error & { statusCode: number };
      error.statusCode = context.statusCode;
      return error;
    },
  });

  log.info(
    `Rate limiting enabled (global=${global_max}/min, auth_default=${auth_max}/min, store=${redis ? 'redis' : 'memory'})`,
  );
}
