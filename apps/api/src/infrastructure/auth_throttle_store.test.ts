import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type Redis from 'ioredis';
import {
  MemoryAuthThrottleStore,
  RedisAuthThrottleStore,
  MAX_LOGIN_ATTEMPTS,
  RESEND_COOLDOWN_MS,
} from './auth_throttle_store';

interface RedisMockInstance {
  pipeline: ReturnType<typeof vi.fn>;
  exists: ReturnType<typeof vi.fn>;
  set: ReturnType<typeof vi.fn>;
}

interface PipelineMock {
  zremrangebyscore: ReturnType<typeof vi.fn>;
  zcount: ReturnType<typeof vi.fn>;
  pexpire: ReturnType<typeof vi.fn>;
  zadd: ReturnType<typeof vi.fn>;
  exec: ReturnType<typeof vi.fn>;
}

function create_pipeline_mock(exec_result: Array<[Error | null, unknown]> | null): PipelineMock {
  const pipeline: PipelineMock = {
    zremrangebyscore: vi.fn(),
    zcount: vi.fn(),
    pexpire: vi.fn(),
    zadd: vi.fn(),
    exec: vi.fn().mockResolvedValue(exec_result),
  };
  pipeline.zremrangebyscore.mockReturnValue(pipeline);
  pipeline.zcount.mockReturnValue(pipeline);
  pipeline.pexpire.mockReturnValue(pipeline);
  pipeline.zadd.mockReturnValue(pipeline);
  return pipeline;
}

function create_redis_mock(): RedisMockInstance {
  return {
    pipeline: vi.fn(),
    exists: vi.fn(),
    set: vi.fn(),
  };
}

describe('MemoryAuthThrottleStore', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('locks account after max failed attempts within window', async () => {
    const store = new MemoryAuthThrottleStore();
    const email = 'user@example.com';

    for (let i = 0; i < MAX_LOGIN_ATTEMPTS; i += 1) {
      await store.record_login_attempt(email, false);
    }

    await expect(store.is_account_locked(email)).resolves.toBe(true);
  });

  it('does not lock account below threshold', async () => {
    const store = new MemoryAuthThrottleStore();
    const email = 'user@example.com';

    for (let i = 0; i < MAX_LOGIN_ATTEMPTS - 1; i += 1) {
      await store.record_login_attempt(email, false);
    }

    await expect(store.is_account_locked(email)).resolves.toBe(false);
  });

  it('normalizes email for lockout checks', async () => {
    const store = new MemoryAuthThrottleStore();

    for (let i = 0; i < MAX_LOGIN_ATTEMPTS; i += 1) {
      await store.record_login_attempt('User@Example.com', false);
    }

    await expect(store.is_account_locked('user@example.com')).resolves.toBe(true);
  });

  it('enforces token-send cooldown per email and type', async () => {
    const store = new MemoryAuthThrottleStore();

    await store.record_token_request('user@example.com', 'PASSWORD_RESET');
    await expect(store.is_token_request_throttled('user@example.com', 'PASSWORD_RESET')).resolves.toBe(true);
    await expect(store.is_token_request_throttled('user@example.com', 'EMAIL_VERIFICATION')).resolves.toBe(false);

    vi.advanceTimersByTime(RESEND_COOLDOWN_MS + 1);
    await expect(store.is_token_request_throttled('user@example.com', 'PASSWORD_RESET')).resolves.toBe(false);
  });
});

describe('RedisAuthThrottleStore', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('counts failures in lockout window via Redis sorted set', async () => {
    const redis = create_redis_mock();
    const pipeline = create_pipeline_mock([
      [null, 0],
      [null, MAX_LOGIN_ATTEMPTS],
      [null, 1],
    ]);
    redis.pipeline.mockReturnValue(pipeline);
    const store = new RedisAuthThrottleStore(redis as unknown as Redis, 'tp:');

    await expect(store.is_account_locked('User@Example.com')).resolves.toBe(true);
    expect(redis.pipeline).toHaveBeenCalled();
    expect(pipeline.zcount).toHaveBeenCalled();
  });

  it('fails closed when Redis lockout check errors', async () => {
    const redis = create_redis_mock();
    redis.pipeline.mockImplementation(() => {
      throw new Error('redis down');
    });
    const store = new RedisAuthThrottleStore(redis as unknown as Redis);

    await expect(store.is_account_locked('user@example.com')).resolves.toBe(true);
  });

  it('records failed login attempts in Redis', async () => {
    const redis = create_redis_mock();
    const pipeline = create_pipeline_mock([
      [null, 1],
      [null, 0],
      [null, 1],
    ]);
    redis.pipeline.mockReturnValue(pipeline);
    const store = new RedisAuthThrottleStore(redis as unknown as Redis, 'tp:');

    await store.record_login_attempt('user@example.com', false);

    expect(pipeline.zadd).toHaveBeenCalledTimes(1);
    expect(pipeline.pexpire).toHaveBeenCalled();
  });

  it('does not write Redis on successful login record', async () => {
    const redis = create_redis_mock();
    const store = new RedisAuthThrottleStore(redis as unknown as Redis);

    await store.record_login_attempt('user@example.com', true);

    expect(redis.pipeline).not.toHaveBeenCalled();
  });

  it('uses Redis key TTL for token cooldown checks and records', async () => {
    const redis = create_redis_mock();
    redis.exists.mockResolvedValue(1);
    redis.set.mockResolvedValue('OK');
    const store = new RedisAuthThrottleStore(redis as unknown as Redis, 'tp:');

    await expect(store.is_token_request_throttled('User@Example.com', 'PASSWORD_RESET')).resolves.toBe(true);
    expect(redis.exists).toHaveBeenCalledWith('tp:auth:token_cooldown:PASSWORD_RESET:user@example.com');

    await store.record_token_request('User@Example.com', 'PASSWORD_RESET');
    expect(redis.set).toHaveBeenCalledWith(
      'tp:auth:token_cooldown:PASSWORD_RESET:user@example.com',
      '1',
      'PX',
      RESEND_COOLDOWN_MS,
    );
  });

  it('fails closed when Redis token cooldown check errors', async () => {
    const redis = create_redis_mock();
    redis.exists.mockRejectedValue(new Error('redis down'));
    const store = new RedisAuthThrottleStore(redis as unknown as Redis);

    await expect(store.is_token_request_throttled('user@example.com', 'EMAIL_VERIFICATION')).resolves.toBe(true);
  });
});