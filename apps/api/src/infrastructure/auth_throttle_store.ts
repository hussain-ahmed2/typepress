/**
 * Auth Throttle Store — Shared login lockout and token-send cooldown state.
 *
 * Provides a pluggable backend so auth abuse throttling works in multi-instance
 * deployments when Redis is available, while keeping an in-memory fallback for
 * development/test or single-instance setups.
 *
 * Security behavior:
 *   - Login lockout: 5 failed attempts within 15 minutes locks the account for
 *     the remainder of that window.
 *   - Token-send cooldown: 1 request per email+token-type per minute.
 *   - Redis errors fail closed (treated as throttled/locked) to avoid bypassing
 *     abuse protections during infrastructure degradation.
 */
import Redis from 'ioredis';
import { create_logger } from './logger';

const log = create_logger('AuthThrottle');

/** Maximum failed login attempts before lockout. */
export const MAX_LOGIN_ATTEMPTS = 5;
/** Sliding window for counting failed login attempts. */
export const LOCKOUT_DURATION_MS = 15 * 60 * 1000;
/** Retention window for login attempt records. */
export const LOGIN_ATTEMPT_RETENTION_MS = 60 * 60 * 1000;
/** Cooldown between token-send requests for the same email+type. */
export const RESEND_COOLDOWN_MS = 60 * 1000;

export type AuthThrottleTokenType = 'PASSWORD_RESET' | 'EMAIL_VERIFICATION';

export interface AuthThrottleStore {
  /** Check whether the account is currently locked due to failed login attempts. */
  is_account_locked(email: string): Promise<boolean>;
  /** Record a login attempt for lockout tracking. */
  record_login_attempt(email: string, success: boolean): Promise<void>;
  /** Check whether a token-send request is within cooldown. */
  is_token_request_throttled(email: string, type: AuthThrottleTokenType): Promise<boolean>;
  /** Record a token-send request for cooldown enforcement. */
  record_token_request(email: string, type: AuthThrottleTokenType): Promise<void>;
}

interface LoginAttempt {
  timestamp: number;
  success: boolean;
}

interface TokenRequestAttempt {
  timestamp: number;
}

/** Normalize email for consistent throttle keying. */
function normalize_email(email: string): string {
  return email.toLowerCase();
}

/** Build a Redis key for login lockout tracking. */
function login_lockout_key(prefix: string, email: string): string {
  return `${prefix}auth:login_fail:${normalize_email(email)}`;
}

/** Build a Redis key for token-send cooldown tracking. */
function token_cooldown_key(prefix: string, type: AuthThrottleTokenType, email: string): string {
  return `${prefix}auth:token_cooldown:${type}:${normalize_email(email)}`;
}

/**
 * In-memory throttle store. Suitable for development, tests, and single-instance
 * deployments. State is process-local and not shared across instances.
 */
export class MemoryAuthThrottleStore implements AuthThrottleStore {
  private readonly login_attempts = new Map<string, LoginAttempt[]>();
  private readonly token_request_attempts = new Map<string, TokenRequestAttempt[]>();

  async is_account_locked(email: string): Promise<boolean> {
    const normalized = normalize_email(email);
    const attempts = this.login_attempts.get(normalized) ?? [];
    const now = Date.now();
    const recent_failures = attempts.filter(
      (attempt) => !attempt.success && now - attempt.timestamp < LOCKOUT_DURATION_MS,
    );
    return recent_failures.length >= MAX_LOGIN_ATTEMPTS;
  }

  async record_login_attempt(email: string, success: boolean): Promise<void> {
    const normalized = normalize_email(email);
    const attempts = this.login_attempts.get(normalized) ?? [];
    const now = Date.now();
    attempts.push({ timestamp: now, success });
    const cutoff = now - LOGIN_ATTEMPT_RETENTION_MS;
    this.login_attempts.set(
      normalized,
      attempts.filter((attempt) => attempt.timestamp > cutoff),
    );
  }

  async is_token_request_throttled(email: string, type: AuthThrottleTokenType): Promise<boolean> {
    const key = `${type}:${normalize_email(email)}`;
    const attempts = this.token_request_attempts.get(key) ?? [];
    const now = Date.now();
    const recent = attempts.filter((attempt) => now - attempt.timestamp < RESEND_COOLDOWN_MS);
    return recent.length > 0;
  }

  async record_token_request(email: string, type: AuthThrottleTokenType): Promise<void> {
    const key = `${type}:${normalize_email(email)}`;
    const attempts = this.token_request_attempts.get(key) ?? [];
    const now = Date.now();
    attempts.push({ timestamp: now });
    const cutoff = now - RESEND_COOLDOWN_MS;
    this.token_request_attempts.set(
      key,
      attempts.filter((attempt) => attempt.timestamp > cutoff),
    );
  }
}

/**
 * Redis-backed throttle store for multi-instance deployments.
 *
 * Uses Redis sorted sets for login failure windows and simple TTL keys for
 * token cooldowns. All operations fail closed on Redis errors.
 */
export class RedisAuthThrottleStore implements AuthThrottleStore {
  private readonly redis: Redis;
  private readonly prefix: string;

  constructor(redis: Redis, prefix = 'tp:') {
    this.redis = redis;
    this.prefix = prefix;
  }

  async is_account_locked(email: string): Promise<boolean> {
    const key = login_lockout_key(this.prefix, email);
    const now = Date.now();
    const window_start = now - LOCKOUT_DURATION_MS;

    try {
      // Prune stale entries outside retention, then count failures in lockout window.
      const pipeline = this.redis.pipeline();
      pipeline.zremrangebyscore(key, '-inf', now - LOGIN_ATTEMPT_RETENTION_MS);
      pipeline.zcount(key, window_start, now);
      pipeline.pexpire(key, LOGIN_ATTEMPT_RETENTION_MS);
      const results = await pipeline.exec();

      if (!results) {
        log.warn('Redis pipeline returned no results for lockout check; failing closed', { key });
        return true;
      }

      const zcount_result = results[1];
      if (!zcount_result || zcount_result[0]) {
        log.warn('Redis lockout count failed; failing closed', { key, error: zcount_result?.[0] });
        return true;
      }

      const failure_count = Number(zcount_result[1]);
      return Number.isFinite(failure_count) && failure_count >= MAX_LOGIN_ATTEMPTS;
    } catch (error) {
      log.error('Redis lockout check failed; failing closed', { err: error, key });
      return true;
    }
  }

  async record_login_attempt(email: string, success: boolean): Promise<void> {
    if (success) {
      // Successful logins do not clear lockout history; they are not needed for lockout decisions.
      return;
    }

    const key = login_lockout_key(this.prefix, email);
    const now = Date.now();
    const member = `${now}:${Math.random().toString(36).slice(2, 10)}`;

    try {
      const pipeline = this.redis.pipeline();
      pipeline.zadd(key, now, member);
      pipeline.zremrangebyscore(key, '-inf', now - LOGIN_ATTEMPT_RETENTION_MS);
      pipeline.pexpire(key, LOGIN_ATTEMPT_RETENTION_MS);
      await pipeline.exec();
    } catch (error) {
      // Best-effort recording: lockout checks fail closed independently.
      log.error('Redis login failure recording failed', { err: error, key });
    }
  }

  async is_token_request_throttled(email: string, type: AuthThrottleTokenType): Promise<boolean> {
    const key = token_cooldown_key(this.prefix, type, email);

    try {
      const exists = await this.redis.exists(key);
      return exists === 1;
    } catch (error) {
      log.error('Redis token cooldown check failed; failing closed', { err: error, key, type });
      return true;
    }
  }

  async record_token_request(email: string, type: AuthThrottleTokenType): Promise<void> {
    const key = token_cooldown_key(this.prefix, type, email);

    try {
      // PX sets millisecond TTL; value is irrelevant, key presence enforces cooldown.
      await this.redis.set(key, '1', 'PX', RESEND_COOLDOWN_MS);
    } catch (error) {
      // Best-effort recording: cooldown checks fail closed independently.
      log.error('Redis token cooldown recording failed', { err: error, key, type });
    }
  }
}