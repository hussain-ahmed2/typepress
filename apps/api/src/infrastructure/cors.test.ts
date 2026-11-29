/**
 * CORS allowlist tests — verifies multi-origin trusted-origin behavior with credentials.
 */
import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import { afterEach, describe, expect, it } from 'vitest';

async function build_test_app(origins: string[]): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });
  await app.register(cors, {
    origin: origins,
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });
  app.get('/test', async () => ({ ok: true }));
  await app.ready();
  return app;
}

describe('CORS trusted origins', () => {
  let app: FastifyInstance | undefined;

  afterEach(async () => {
    if (app) {
      await app.close();
      app = undefined;
    }
  });

  it('allows requests from configured trusted origins and preserves credentials', async () => {
    app = await build_test_app(['https://admin.example.com', 'https://ops.example.com']);

    const response = await app.inject({
      method: 'GET',
      url: '/test',
      headers: { origin: 'https://ops.example.com' },
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['access-control-allow-origin']).toBe('https://ops.example.com');
    expect(response.headers['access-control-allow-credentials']).toBe('true');
  });

  it('does not allow untrusted origins', async () => {
    app = await build_test_app(['https://admin.example.com', 'https://ops.example.com']);

    const response = await app.inject({
      method: 'GET',
      url: '/test',
      headers: { origin: 'https://evil.example.com' },
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('handles preflight for trusted origins', async () => {
    app = await build_test_app(['https://admin.example.com', 'https://ops.example.com']);

    const response = await app.inject({
      method: 'OPTIONS',
      url: '/test',
      headers: {
        origin: 'https://admin.example.com',
        'access-control-request-method': 'POST',
      },
    });

    expect(response.statusCode).toBe(204);
    expect(response.headers['access-control-allow-origin']).toBe('https://admin.example.com');
    expect(response.headers['access-control-allow-credentials']).toBe('true');
  });
});
