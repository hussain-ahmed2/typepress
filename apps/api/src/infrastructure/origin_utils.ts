/**
 * Origin utilities — normalize and resolve trusted origins for CORS/CSRF.
 *
 * Centralizes origin parsing so CORS and CSRF validation use identical rules:
 * - normalize to URL origin
 * - reject wildcard and invalid values
 * - dedupe while preserving insertion order (ADMIN_URL first)
 */

/**
 * Normalize a URL-like value to its origin.
 * Returns null for empty, wildcard (`*`), or invalid URL values.
 */
export function normalize_origin(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed === '*') return null;

  try {
    return new URL(trimmed).origin;
  } catch {
    return null;
  }
}

/**
 * Resolve trusted origins from ADMIN_URL and optional comma-separated CSRF_TRUSTED_ORIGINS.
 *
 * Invalid/empty/wildcard entries are ignored here; config validation is responsible for
 * fail-closed startup validation. Runtime callers get a safe, deduped allowlist.
 */
export function resolve_trusted_origins(
  admin_url: string | undefined,
  csrf_trusted_origins: string | undefined,
): string[] {
  const origins = new Set<string>();

  if (admin_url) {
    const normalized_admin_origin = normalize_origin(admin_url);
    if (normalized_admin_origin) origins.add(normalized_admin_origin);
  }

  if (csrf_trusted_origins) {
    for (const entry of csrf_trusted_origins.split(',')) {
      const normalized_origin = normalize_origin(entry);
      if (normalized_origin) origins.add(normalized_origin);
    }
  }

  return [...origins];
}
