/**
 * Global Error Handler — Catches and formats all unhandled Fastify errors.
 *
 * Handles:
 *   - Zod validation errors → 400
 *   - Fastify validation errors → 400
 *   - Not found errors → 404
 *   - Everything else → 500 (with sanitized message in production)
 *
 * All responses follow the ApiResponse<T> shape for consistency.
 */
import type { FastifyInstance, FastifyError } from 'fastify';
import type { ApiResponse } from '@typepress/shared-types';

interface ErrorLike {
  issues?: Array<{ path: Array<string | number>; message: string }>;
}

function format_zod_issues(error: unknown): Array<{ field: string; message: string }> {
  const issues = (error as ErrorLike).issues;
  if (!Array.isArray(issues)) return [];
  return issues.map((issue) => ({
    field: issue.path.join('.'),
    message: issue.message,
  }));
}

/** Maps HTTP status codes to stable API error codes. */
function get_error_code(status_code: number): string {
  if (status_code === 400) return 'BAD_REQUEST';
  if (status_code === 401) return 'UNAUTHORIZED';
  if (status_code === 403) return 'FORBIDDEN';
  if (status_code === 404) return 'NOT_FOUND';
  if (status_code === 409) return 'CONFLICT';
  if (status_code === 413) return 'PAYLOAD_TOO_LARGE';
  if (status_code === 415) return 'UNSUPPORTED_MEDIA_TYPE';
  if (status_code === 429) return 'RATE_LIMITED';
  if (status_code >= 400 && status_code < 500) return 'REQUEST_ERROR';
  return 'INTERNAL_ERROR';
}

export function register_error_handler(app: FastifyInstance): void {
  app.setErrorHandler((error: FastifyError, request, reply) => {
    // Log full error server-side; Fastify logger redaction protects configured sensitive fields.
    request.log.error({ err: error }, 'Unhandled request error');

    const is_production = process.env.NODE_ENV === 'production';

    if (error.name === 'ZodError') {
      return reply.status(400).send({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Validation failed',
          details: format_zod_issues(error),
        },
      } satisfies ApiResponse);
    }

    if (error.validation) {
      return reply.status(400).send({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Validation failed',
        },
      } satisfies ApiResponse);
    }

    const status_code =
      typeof error.statusCode === 'number' && error.statusCode >= 400 && error.statusCode < 600
        ? error.statusCode
        : 500;

    // Never expose internal error details in production for 5xx responses.
    const message =
      status_code >= 500 && is_production ? 'An unexpected error occurred' : error.message;

    return reply.status(status_code).send({
      success: false,
      error: {
        code: get_error_code(status_code),
        message,
      },
    } satisfies ApiResponse);
  });
}
