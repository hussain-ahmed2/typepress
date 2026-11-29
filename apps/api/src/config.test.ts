/**
 * Config security tests — validates fail-closed production config rules.
 */
import { describe, it, expect, vi } from 'vitest';

vi.hoisted(() => {
  process.env.DATABASE_URL ??= 'postgresql://user:pass@localhost:5432/typepress_test';
  process.env.REDIS_URL ??= 'redis://localhost:6379';
  process.env.SESSION_SECRET ??= 'test-session-secret-test-session-secret';
});

import { parse_config } from './config';

function base_env(overrides: Record<string, string | undefined> = {}): NodeJS.ProcessEnv {
  return {
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://user:pass@localhost:5432/typepress_test',
    REDIS_URL: 'redis://localhost:6379',
    SESSION_SECRET: 'test-session-secret-test-session-secret',
    ADMIN_URL: 'http://localhost:6000',
    ...overrides,
  };
}

describe('parse_config security validation', () => {
  it('rejects wildcard ADMIN_URL', () => {
    expect(() => parse_config(base_env({ ADMIN_URL: '*' }))).toThrow();
  });

  it('rejects invalid ADMIN_URL origin', () => {
    expect(() => parse_config(base_env({ ADMIN_URL: 'not-a-url' }))).toThrow();
  });

  it('rejects invalid CSRF_TRUSTED_ORIGINS entries', () => {
    expect(() =>
      parse_config(base_env({ CSRF_TRUSTED_ORIGINS: 'https://ok.example.com,not-a-url' })),
    ).toThrow();
  });

  it('rejects wildcard CSRF_TRUSTED_ORIGINS entry', () => {
    expect(() => parse_config(base_env({ CSRF_TRUSTED_ORIGINS: '*' }))).toThrow();
  });

  it('fails closed in production when SESSION_SECRET is default', () => {
    expect(() =>
      parse_config(
        base_env({
          NODE_ENV: 'production',
          SESSION_SECRET: 'dev-only-session-secret-change-in-production-32',
        }),
      ),
    ).toThrow(/SESSION_SECRET/);
  });

  it('fails closed in production when DATABASE_URL is missing/empty', () => {
    expect(() =>
      parse_config(
        base_env({
          NODE_ENV: 'production',
          DATABASE_URL: '   ',
        }),
      ),
    ).toThrow(/DATABASE_URL/);
  });

  it('fails closed in production when REDIS_URL is missing/empty', () => {
    expect(() =>
      parse_config(
        base_env({
          NODE_ENV: 'production',
          REDIS_URL: '',
        }),
      ),
    ).toThrow(/REDIS_URL/);
  });

  it('accepts valid production config with strong secrets', () => {
    const config = parse_config(
      base_env({
        NODE_ENV: 'production',
        SESSION_SECRET: 'a-very-strong-production-secret-1234567890',
        DATABASE_URL: 'postgresql://user:pass@db:5432/typepress',
        REDIS_URL: 'redis://redis:6379',
        ADMIN_URL: 'https://admin.example.com',
        CSRF_TRUSTED_ORIGINS: 'https://admin.example.com,https://ops.example.com',
      }),
    );

    expect(config.NODE_ENV).toBe('production');
    expect(config.ADMIN_URL).toBe('https://admin.example.com');
    expect(config.SESSION_STORE).toBe('redis');
    expect(config.trusted_origins).toEqual(['https://admin.example.com', 'https://ops.example.com']);
  });

  it('resolves trusted origins from ADMIN_URL and CSRF_TRUSTED_ORIGINS with normalization and dedupe', () => {
    const config = parse_config(
      base_env({
        ADMIN_URL: 'http://localhost:6000/',
        CSRF_TRUSTED_ORIGINS: 'http://localhost:6000, https://admin.example.com/,https://admin.example.com',
      }),
    );

    expect(config.trusted_origins).toEqual(['http://localhost:6000', 'https://admin.example.com']);
  });

  it('includes ADMIN_URL as trusted origin when CSRF_TRUSTED_ORIGINS is unset', () => {
    const config = parse_config(base_env({ ADMIN_URL: 'https://admin.example.com/path' }));

    expect(config.trusted_origins).toEqual(['https://admin.example.com']);
  });
});
