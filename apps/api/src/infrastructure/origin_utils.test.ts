/**
 * Origin utility tests — normalization and trusted-origin resolution for CORS/CSRF.
 */
import { describe, expect, it } from 'vitest';
import { normalize_origin, resolve_trusted_origins } from './origin_utils';

describe('normalize_origin', () => {
  it('normalizes valid URL to origin', () => {
    expect(normalize_origin('https://admin.example.com/path?q=1#hash')).toBe('https://admin.example.com');
  });

  it('returns null for wildcard, empty, and invalid values', () => {
    expect(normalize_origin('*')).toBeNull();
    expect(normalize_origin('  *  ')).toBeNull();
    expect(normalize_origin('')).toBeNull();
    expect(normalize_origin('   ')).toBeNull();
    expect(normalize_origin('not-a-url')).toBeNull();
  });
});

describe('resolve_trusted_origins', () => {
  it('includes ADMIN_URL and CSRF_TRUSTED_ORIGINS, normalized and deduped', () => {
    expect(
      resolve_trusted_origins(
        'https://admin.example.com/',
        'https://admin.example.com, https://ops.example.com/path,https://ops.example.com',
      ),
    ).toEqual(['https://admin.example.com', 'https://ops.example.com']);
  });

  it('ignores invalid, wildcard, and empty entries at runtime resolution', () => {
    expect(resolve_trusted_origins('https://admin.example.com', '*,invalid,, ,https://ops.example.com')).toEqual([
      'https://admin.example.com',
      'https://ops.example.com',
    ]);
  });

  it('returns empty array when no valid origins are provided', () => {
    expect(resolve_trusted_origins(undefined, undefined)).toEqual([]);
    expect(resolve_trusted_origins('*', '*,invalid')).toEqual([]);
  });
});
