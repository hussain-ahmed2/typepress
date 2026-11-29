/**
 * API request helpers for React Query.
 *
 * React Query expects query/mutation functions to throw on failure. The existing
 * api client returns ApiResponse<T>; these helpers unwrap it or throw a typed error.
 */
import type { ApiResponse } from '@typepress/shared-types';
import { api } from '@/lib/api_client';

/** Typed error thrown when an API request returns success=false or network error. */
export class ApiRequestError extends Error {
  readonly code: string;
  readonly status?: number;

  constructor(message: string, code: string, status?: number) {
    super(message);
    this.name = 'ApiRequestError';
    this.code = code;
    this.status = status;
  }
}

/** Unwraps ApiResponse<T> or throws ApiRequestError. */
export function unwrap_api_response<T>(response: ApiResponse<T>): T {
  if (response.success) {
    return response.data as T;
  }

  const message = response.error?.message ?? 'Request failed';
  const code = response.error?.code ?? 'UNKNOWN_ERROR';
  throw new ApiRequestError(message, code);
}

/** GET request that throws on API/network error. */
export async function api_get<T>(path: string): Promise<T> {
  const response = await api.get<T>(path);
  return unwrap_api_response(response);
}

/** POST request that throws on API/network error. */
export async function api_post<T>(path: string, body?: unknown): Promise<T> {
  const response = await api.post<T>(path, body);
  return unwrap_api_response(response);
}

/** PUT request that throws on API/network error. */
export async function api_put<T>(path: string, body?: unknown): Promise<T> {
  const response = await api.put<T>(path, body);
  return unwrap_api_response(response);
}

/** PATCH request that throws on API/network error. */
export async function api_patch<T>(path: string, body?: unknown): Promise<T> {
  const response = await api.patch<T>(path, body);
  return unwrap_api_response(response);
}

/** DELETE request that throws on API/network error. */
export async function api_delete<T>(path: string): Promise<T> {
  const response = await api.delete<T>(path);
  return unwrap_api_response(response);
}
