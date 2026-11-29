/**
 * Logger — Structured logging for Typepress.
 *
 * In production, logs to stdout as JSON.
 * In development, logs with colors and timestamps.
 *
 * Security: redacts common secret/token fields from logged data.
 */

type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const SENSITIVE_KEY_PATTERN =
  /(password|passwd|secret|token|session|cookie|authorization|api[_-]?key|credential|private[_-]?key)/i;
const REDACTED_VALUE = '[REDACTED]';

/** Redacts sensitive keys recursively to prevent secret leakage in logs. */
function redact_sensitive_data(value: unknown, seen: WeakSet<object> = new WeakSet()): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value !== 'object') return value;

  if (seen.has(value)) return '[Circular]';
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => redact_sensitive_data(item, seen));
  }

  const record = value as Record<string, unknown>;
  const redacted: Record<string, unknown> = {};
  for (const [key, entry_value] of Object.entries(record)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      redacted[key] = REDACTED_VALUE;
    } else {
      redacted[key] = redact_sensitive_data(entry_value, seen);
    }
  }
  return redacted;
}

class Logger {
  private prefix: string;

  constructor(prefix: string) {
    this.prefix = prefix;
  }

  private log(level: LogLevel, message: string, data?: unknown): void {
    const timestamp = new Date().toISOString();
    const safe_data = data === undefined ? undefined : redact_sensitive_data(data);
    const log_entry = {
      timestamp,
      level,
      module: this.prefix,
      message,
      ...(safe_data !== undefined ? { data: safe_data } : {}),
    };

    if (process.env.NODE_ENV === 'production') {
      console.log(JSON.stringify(log_entry));
    } else {
      const colors: Record<LogLevel, string> = {
        debug: '\x1b[36m',
        info: '\x1b[32m',
        warn: '\x1b[33m',
        error: '\x1b[31m',
      };
      // Keep dev output readable; avoid dumping potentially sensitive raw data objects.
      console.log(`${colors[level]}[${this.prefix}]${'\x1b[0m'} ${message}`);
    }
  }

  debug(message: string, data?: unknown): void {
    this.log('debug', message, data);
  }

  info(message: string, data?: unknown): void {
    this.log('info', message, data);
  }

  warn(message: string, data?: unknown): void {
    this.log('warn', message, data);
  }

  error(message: string, data?: unknown): void {
    this.log('error', message, data);
  }
}

export function create_logger(prefix: string): Logger {
  return new Logger(prefix);
}
