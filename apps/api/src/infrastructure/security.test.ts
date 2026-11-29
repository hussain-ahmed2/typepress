/**
 * Security middleware tests — verifies hardened headers and API-safe defaults.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';

/** Builds an app with security registered under a specific NODE_ENV. */
async function build_test_app(node_env: 'test' | 'production'): Promise<FastifyInstance> {
  vi.resetModules();
  process.env.NODE_ENV = node_env;
  process.env.DATABASE_URL ??= 'postgresql://test:test@localhost:5432/test';
  process.env.REDIS_URL ??= 'redis://localhost:6379';
  process.env.SESSION_SECRET ??= 'test-session-secret-that-is-long-enough-32';

  const { register_security } = await import('./security');
  const app = Fastify({ logger: false });
  await register_security(app);
  app.get('/test', async () => ({ ok: true }));
  await app.ready();
  return app;
}

describe('register_security', () => {
  const original_env = process.env.NODE_ENV;

  afterEach(() => {
    process.env.NODE_ENV = original_env;
    vi.resetModules();
  });

  it('sets API security headers', async () => {
    const app = await build_test_app('test');
    const response = await app.inject({ method: 'GET', url: '/test' });

    expect(response.statusCode).toBe(200);
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['x-frame-options']).toBe('DENY');
    expect(response.headers['referrer-policy']).toBe('no-referrer');
    expect(response.headers['cross-origin-resource-policy']).toBe('cross-origin');
    expect(response.headers['content-security-policy']).toContain("default-src 'none'");
    expect(response.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(response.headers['strict-transport-security']).toBeUndefined();

    await app.close();
  });

  it('enables HSTS in production', async () => {
    const app = await build_test_app('production');
    const response = await app.inject({ method: 'GET', url: '/test' });

    expect(response.headers['strict-transport-security']).toContain('max-age=15552000');
    expect(response.headers['strict-transport-security']).toContain('includeSubDomains');

    await app.close();
  });
});
