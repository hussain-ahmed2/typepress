import { create_logger } from './logger';
/**
 * Security Middleware — Security headers and response compression.
 *
 * Adds:
 *   - Helmet security headers appropriate for a JSON API
 *   - HSTS in production
 *   - Response compression (gzip/br)
 *
 * Notes:
 * - CSP is set to an API-safe restrictive policy (no browser rendering expected).
 * - crossOriginResourcePolicy is 'cross-origin' because the admin UI calls the API cross-origin with CORS.
 */
import helmet from '@fastify/helmet';
import compress from '@fastify/compress';
import type { FastifyInstance } from 'fastify';
import { config } from '../config';

const log = create_logger('Security');

/** Builds Helmet options with environment-aware security defaults. */
function get_helmet_options(): Parameters<typeof helmet>[1] {
  const is_production = config.NODE_ENV === 'production';

  return {
    // API-safe CSP: block content rendering/embedding by default.
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        defaultSrc: ["'none'"],
        baseUri: ["'none'"],
        frameAncestors: ["'none'"],
        formAction: ["'none'"],
      },
    },
    // API is consumed cross-origin by admin UI; CORP same-origin would break fetches.
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    // Keep disabled to avoid breaking cross-origin API/browser behavior.
    crossOriginEmbedderPolicy: false,
    // Prevent clickjacking for any HTML responses/errors served by API.
    xFrameOptions: { action: 'deny' },
    // Minimize referrer leakage.
    referrerPolicy: { policy: 'no-referrer' },
    // HSTS only in production (HTTPS expected behind proxy/terminator).
    strictTransportSecurity: is_production
      ? {
          maxAge: 15552000, // 180 days
          includeSubDomains: true,
          preload: false,
        }
      : false,
  };
}

export async function register_security(app: FastifyInstance): Promise<void> {
  await app.register(helmet, get_helmet_options());

  // Response compression (gzip, brotli)
  await app.register(compress, {
    encodings: ['gzip', 'br'],
    threshold: 1024, // Only compress responses > 1KB
  });

  log.info('Security headers and compression enabled');
}
