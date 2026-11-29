/**
 * React Query client configuration.
 *
 * Centralizes QueryClient defaults for the admin app. Server state stays in
 * React Query; Redux remains for client/UI state only.
 */
import { QueryClient, type DefaultOptions } from '@tanstack/react-query';

/** Default query/mutation behavior for admin data fetching. */
const query_client_defaults: DefaultOptions = {
  queries: {
    // Admin data is usually fresh enough for a short window; avoid refetch storms.
    staleTime: 30_000,
    gcTime: 5 * 60_000,
    retry: 1,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  },
  mutations: {
    retry: 0,
  },
};

/** Creates a QueryClient with app defaults. Use one instance per browser session. */
export function create_query_client(): QueryClient {
  return new QueryClient({ defaultOptions: query_client_defaults });
}

let browser_query_client: QueryClient | undefined;

/** Returns a singleton QueryClient in the browser; creates fresh client on server. */
export function get_query_client(): QueryClient {
  if (typeof window === 'undefined') {
    return create_query_client();
  }
  if (!browser_query_client) {
    browser_query_client = create_query_client();
  }
  return browser_query_client;
}
