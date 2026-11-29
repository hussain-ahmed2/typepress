import type { NextConfig } from 'next';

/**
 * Security headers for the public renderer application.
 *
 * CSP tradeoffs:
 * - `script-src` includes `'unsafe-inline'` because Next.js App Router injects
 *   inline hydration/bootstrap scripts. A nonce-based strict CSP requires
 *   middleware/proxy nonce plumbing; this baseline keeps compatibility.
 * - `script-src` includes `'unsafe-eval'` only in development for React
 *   refresh/dev tooling.
 * - `style-src` includes `'unsafe-inline'` because Next.js and UI libraries
 *   emit inline styles.
 * - `connect-src` allows `https:`/`wss:` in production and adds `http:`/`ws:`
 *   in development for local API/websocket endpoints.
 * - `img-src` allows `https:` and `data:`/`blob:` for remote media/previews.
 * - `Cross-Origin-Resource-Policy` is `same-site` (not `same-origin`) so public
 *   assets remain usable in expected same-site contexts while limiting cross-site
 *   resource reads.
 */
function build_content_security_policy(is_production: boolean): string {
  const script_src: string[] = ["'self'", "'unsafe-inline'"];
  if (!is_production) {
    // Required by Next.js development tooling / fast refresh.
    script_src.push("'unsafe-eval'");
  }

  const connect_src: string[] = ["'self'", 'https:', 'wss:'];
  if (!is_production) {
    // Allow local API and websocket endpoints during development.
    connect_src.push('http:', 'ws:');
  }

  const img_src: string[] = ["'self'", 'data:', 'blob:', 'https:'];
  if (!is_production) {
    // Allow local media/API-hosted images during development.
    img_src.push('http:');
  }

  const media_src: string[] = ["'self'", 'data:', 'blob:', 'https:'];
  if (!is_production) {
    media_src.push('http:');
  }

  const directives: string[] = [
    "default-src 'self'",
    `script-src ${script_src.join(' ')}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src ${img_src.join(' ')}`,
    "font-src 'self' data:",
    `connect-src ${connect_src.join(' ')}`,
    `media-src ${media_src.join(' ')}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-src 'self' https:",
    "frame-ancestors 'none'",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
  ];

  if (is_production) {
    // Enforce HTTPS upgrades only in production to avoid local-dev friction.
    directives.push('upgrade-insecure-requests');
  }

  return directives.join('; ');
}

/** Build OWASP-aligned security headers for all renderer routes. */
function build_security_headers(): { key: string; value: string }[] {
  const is_production: boolean = process.env.NODE_ENV === 'production';
  const content_security_policy: string = build_content_security_policy(is_production);

  const security_headers: { key: string; value: string }[] = [
    { key: 'Content-Security-Policy', value: content_security_policy },
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    // Legacy clickjacking protection; modern browsers also honor frame-ancestors.
    { key: 'X-Frame-Options', value: 'DENY' },
    {
      key: 'Permissions-Policy',
      value:
        'camera=(), microphone=(), geolocation=(), browsing-topics=(), payment=(), usb=(), magnetometer=(), gyroscope=(), accelerometer=()',
    },
    { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
    // Public renderer: same-site balances protection with normal public delivery.
    { key: 'Cross-Origin-Resource-Policy', value: 'same-site' },
    { key: 'Origin-Agent-Cluster', value: '?1' },
    { key: 'X-Permitted-Cross-Domain-Policies', value: 'none' },
  ];

  if (is_production) {
    security_headers.push({
      key: 'Strict-Transport-Security',
      value: 'max-age=63072000; includeSubDomains; preload',
    });
  }

  return security_headers;
}

const next_config: NextConfig = {
  // Transpile workspace packages consumed as TypeScript source.
  transpilePackages: ['@typepress/shared-types', '@typepress/theme-sdk'],
  async headers() {
    return [
      {
        // Apply security headers to all routes and assets served by Next.js.
        source: '/:path*',
        headers: build_security_headers(),
      },
    ];
  },
};

export default next_config;
