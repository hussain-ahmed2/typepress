/**
 * Error Handler Security Tests — ensures errors are sanitized and non-leaky.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import { register_error_handler } from './error_handler';

const ORIGINAL_ENV = { ...process.env };

async function build_test_app(): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });
  register_error_handler(app);

  app.get('/boom', async () => {
    throw new Error('secret database password=supersecret');
  });

  app.get('/zod', async () => {
    const err = new Error('Validation failed') as Error & {
      issues: Array<{ path: Array<string | number>; message: string }>;
    };
    err.name = 'ZodError';
    err.issues = [{ path: ['email'], message: 'Invalid email' }];
    throw err;
  });

  app.get('/payload-too-large', async () => {
    const err = new Error('Body too large') as Error & { statusCode: number };
    err.statusCode = 413;
    throw err;
  });

  await app.ready();
  return app;
}

describe('register_error_handler', () => {
  let app: FastifyInstance;

  beforeEach(async () => {
    process.env = { ...ORIGINAL_ENV, NODE_ENV: 'test' };
    app = await build_test_app();
  });

  afterEach(async () => {
    await app.close();
    process.env = { ...ORIGINAL_ENV };
  });

  it('returns sanitized 500 in production', async () => {
    process.env.NODE_ENV = 'production';
    const response = await app.inject({ method: 'GET', url: '/boom' });

    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({
      success: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An unexpected error occurred',
      },
    });
    expect(response.body).not.toContain('supersecret');
  });

  it('returns detailed 500 in non-production', async () => {
    const response = await app.inject({ method: 'GET', url: '/boom' });

    expect(response.statusCode).toBe(500);
    expect(response.json()).toMatchObject({
      success: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: 'secret database password=supersecret',
      },
    });
  });

  it('formats Zod validation errors without leaking raw internals', async () => {
    const response = await app.inject({ method: 'GET', url: '/zod' });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Validation failed',
        details: [{ field: 'email', message: 'Invalid email' }],
      },
    });
  });

  it('preserves client error status codes', async () => {
    const response = await app.inject({ method: 'GET', url: '/payload-too-large' });

    expect(response.statusCode).toBe(413);
    expect(response.json()).toEqual({
      success: false,
      error: {
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Body too large',
      },
    });
  });
});
