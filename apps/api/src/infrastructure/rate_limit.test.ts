/**
 * Rate limiting tests — verifies global and auth-default enforcement.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import { register_error_handler } from './error_handler';
import { register_rate_limiting } from './rate_limit';

const ORIGINAL_ENV = { ...process.env };

async function build_test_app(): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });
  register_error_handler(app);
  await register_rate_limiting(app);

  app.get('/api/public', async () => ({ ok: true }));
  app.get('/api/auth/session', async () => ({ ok: true }));
  app.get('/api/auth/explicit', { config: { rateLimit: { max: 2, timeWindow: '1 minute' } } }, async () => ({
    ok: true,
  }));

  await app.ready();
  return app;
}

describe('register_rate_limiting', () => {
  let app: FastifyInstance;

  beforeEach(async () => {
    process.env = { ...ORIGINAL_ENV, RATE_LIMIT_GLOBAL: '3', RATE_LIMIT_AUTH: '1' };
    app = await build_test_app();
  });

  afterEach(async () => {
    await app.close();
    process.env = { ...ORIGINAL_ENV };
  });

  it('enforces global rate limits', async () => {
    for (let i = 0; i < 3; i += 1) {
      const response = await app.inject({ method: 'GET', url: '/api/public' });
      expect(response.statusCode).toBe(200);
    }

    const limited = await app.inject({ method: 'GET', url: '/api/public' });
    expect(limited.statusCode).toBe(429);
    expect(limited.json()).toMatchObject({
      success: false,
      error: { code: 'RATE_LIMITED' },
    });
  });

  it('applies stricter default to auth routes without explicit config', async () => {
    const first = await app.inject({ method: 'GET', url: '/api/auth/session' });
    expect(first.statusCode).toBe(200);

    const limited = await app.inject({ method: 'GET', url: '/api/auth/session' });
    expect(limited.statusCode).toBe(429);
  });

  it('preserves explicit route rateLimit config', async () => {
    const first = await app.inject({ method: 'GET', url: '/api/auth/explicit' });
    const second = await app.inject({ method: 'GET', url: '/api/auth/explicit' });
    const third = await app.inject({ method: 'GET', url: '/api/auth/explicit' });

    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(200);
    expect(third.statusCode).toBe(429);
  });
});
