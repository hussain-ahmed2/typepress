import type { NextConfig } from 'next';

/** Security header key/value pair used by Next.js headers config. */
interface SecurityHeader {
  key: string;
  value: string;
}

/** Environment-driven CSP source configuration. */
interface CspEnvConfig {
  connect_origins: readonly string[];
  media_origins: readonly string[];
  script_origins: readonly string[];
  style_origins: readonly string[];
  font_origins: readonly string[];
  frame_origins: readonly string[];
}

/** Allowed CSP source URL protocols for env-configured origins. */
const ALLOWED_CSP_ORIGIN_PROTOCOLS: ReadonlySet<string> = new Set<string>([
  'http:',
  'https:',
  'ws:',
  'wss:',
]);

/**
 * Parse a comma/space-separated env var into normalized CSP origin sources.
 * Invalid values are ignored so a malformed optional env var does not break builds;
 * only http(s)/ws(s) origins are accepted to prevent unsafe scheme injection.
 */
function parse_csp_origin_list(raw_value: string | undefined): string[] {
  if (raw_value === undefined) {
    return [];
  }

  const trimmed_value: string = raw_value.trim();
  if (trimmed_value.length === 0) {
    return [];
  }

  const candidates: string[] = trimmed_value.split(/[\s,]+/);
  const origins: string[] = [];
  const seen: Set<string> = new Set<string>();

  for (const candidate of candidates) {
    if (candidate.length === 0) {
      continue;
    }

    try {
      const parsed_url: URL = new URL(candidate);
      if (!ALLOWED_CSP_ORIGIN_PROTOCOLS.has(parsed_url.protocol)) {
        continue;
      }

      const normalized_origin: string = parsed_url.origin;
      if (!seen.has(normalized_origin)) {
        seen.add(normalized_origin);
        origins.push(normalized_origin);
      }
    } catch {
      // Ignore invalid origin entries; env parsing should be permissive for optional config.
    }
  }

  return origins;
}

/** Convert an HTTP(S) origin to its WS(S) equivalent for connect-src. */
function to_websocket_origin(origin: string): string | null {
  try {
    const parsed_url: URL = new URL(origin);
    if (parsed_url.protocol === 'https:') {
      parsed_url.protocol = 'wss:';
      return parsed_url.origin;
    }
    if (parsed_url.protocol === 'http:') {
      parsed_url.protocol = 'ws:';
      return parsed_url.origin;
    }
    if (parsed_url.protocol === 'ws:' || parsed_url.protocol === 'wss:') {
      return parsed_url.origin;
    }
    return null;
  } catch {
    return null;
  }
}

/** Add unique CSP source expressions while preserving insertion order. */
function push_unique_sources(target: string[], sources: readonly string[]): void {
  const seen: Set<string> = new Set<string>(target);
  for (const source of sources) {
    if (source.length === 0 || seen.has(source)) {
      continue;
    }
    seen.add(source);
    target.push(source);
  }
}

/** Read CSP origin allowlists from environment variables. */
function read_csp_env_config(): CspEnvConfig {
  return {
    connect_origins: parse_csp_origin_list(process.env.CSP_CONNECT_ORIGINS),
    media_origins: parse_csp_origin_list(process.env.CSP_MEDIA_ORIGINS),
    script_origins: parse_csp_origin_list(process.env.CSP_SCRIPT_ORIGINS),
    style_origins: parse_csp_origin_list(process.env.CSP_STYLE_ORIGINS),
    font_origins: parse_csp_origin_list(process.env.CSP_FONT_ORIGINS),
    frame_origins: parse_csp_origin_list(process.env.CSP_FRAME_ORIGINS),
  };
}

/**
 * Build Content-Security-Policy for the admin app.
 *
 * CSP tradeoffs:
 * - `script-src` includes `'unsafe-inline'` because Next.js App Router injects
 *   inline hydration/bootstrap scripts. A nonce-based strict CSP requires
 *   middleware/proxy nonce plumbing; this baseline keeps compatibility.
 * - `script-src` includes `'unsafe-eval'` only in development for React
 *   refresh/dev tooling.
 * - `style-src` includes `'unsafe-inline'` because Next.js and Tailwind/shadcn
 *   styling flows can emit inline styles.
 * - Production avoids broad `https:`/`http:`/`ws:` source schemes; origins are
 *   driven by env allowlists and known app URLs.
 * - Development keeps localhost ergonomics via loopback origins (any port).
 */
function build_content_security_policy(is_production: boolean): string {
  const csp_env: CspEnvConfig = read_csp_env_config();
  const api_origins: string[] = parse_csp_origin_list(process.env.NEXT_PUBLIC_API_URL);
  const storage_origins: string[] = parse_csp_origin_list(process.env.STORAGE_PUBLIC_URL);

  const script_src: string[] = ["'self'", "'unsafe-inline'"];
  push_unique_sources(script_src, csp_env.script_origins);
  if (!is_production) {
    // Required by Next.js development tooling / fast refresh.
    script_src.push("'unsafe-eval'");
  }

  const style_src: string[] = ["'self'", "'unsafe-inline'"];
  push_unique_sources(style_src, csp_env.style_origins);
  // Puck editor loads Inter stylesheet from its CDN.
  push_unique_sources(style_src, ['https://cdn.puck.run']);

  const connect_src: string[] = ["'self'"];
  push_unique_sources(connect_src, csp_env.connect_origins);
  push_unique_sources(connect_src, api_origins);
  for (const api_origin of api_origins) {
    const websocket_origin: string | null = to_websocket_origin(api_origin);
    if (websocket_origin !== null) {
      push_unique_sources(connect_src, [websocket_origin]);
    }
  }
  if (!is_production) {
    // Dev ergonomics: allow loopback hosts on any port for local API/ws.
    push_unique_sources(connect_src, [
      'http://localhost:*',
      'http://127.0.0.1:*',
      'ws://localhost:*',
      'ws://127.0.0.1:*',
    ]);
  }

  const img_src: string[] = ["'self'", 'data:', 'blob:'];
  push_unique_sources(img_src, csp_env.media_origins);
  push_unique_sources(img_src, api_origins);
  push_unique_sources(img_src, storage_origins);
  if (!is_production) {
    push_unique_sources(img_src, ['http://localhost:*', 'http://127.0.0.1:*']);
  }

  const media_src: string[] = ["'self'", 'data:', 'blob:'];
  push_unique_sources(media_src, csp_env.media_origins);
  push_unique_sources(media_src, api_origins);
  push_unique_sources(media_src, storage_origins);
  if (!is_production) {
    push_unique_sources(media_src, ['http://localhost:*', 'http://127.0.0.1:*']);
  }

  const font_src: string[] = ["'self'", 'data:'];
  push_unique_sources(font_src, csp_env.font_origins);
  // Puck editor fonts may be served from its CDN.
  push_unique_sources(font_src, ['https://cdn.puck.run']);

  const directives: string[] = [
    "default-src 'self'",
    `script-src ${script_src.join(' ')}`,
    `style-src ${style_src.join(' ')}`,
    `img-src ${img_src.join(' ')}`,
    `font-src ${font_src.join(' ')}`,
    `connect-src ${connect_src.join(' ')}`,
    `media-src ${media_src.join(' ')}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-src 'none'",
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

/** Build OWASP-aligned security headers for all admin routes. */
function build_security_headers(): SecurityHeader[] {
  const is_production: boolean = process.env.NODE_ENV === 'production';
  const content_security_policy: string = build_content_security_policy(is_production);

  const security_headers: SecurityHeader[] = [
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
    // Admin is same-origin; prevent cross-origin resource embedding.
    { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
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
  transpilePackages: ['@typepress/shared_types'],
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
