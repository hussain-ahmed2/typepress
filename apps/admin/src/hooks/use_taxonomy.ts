/**
 * Taxonomy React Query hooks.
 *
 * Server state for taxonomies lives in React Query. Mutations invalidate the
 * taxonomy list to keep UI consistent.
 */
import { useMutation, useQuery, useQueryClient, type UseMutationResult, type UseQueryResult } from '@tanstack/react-query';
import { api_delete, api_get, api_post } from '@/lib/api_request';
import { query_keys, type TaxonomyListParams } from '@/lib/query_keys';

/** Taxonomy record returned by the API. */
export interface TaxonomyItem {
  id: string;
  name: string;
  slug: string;
  type: 'category' | 'tag' | string;
}

/** Payload for creating a taxonomy. */
export interface CreateTaxonomyPayload {
  name: string;
  slug: string;
  type: 'category' | 'tag';
}

/** Fetches taxonomy list. */
export function use_taxonomies(params?: TaxonomyListParams): UseQueryResult<TaxonomyItem[], Error> {
  const search = params?.type ? `?type=${encodeURIComponent(params.type)}` : '';
  return useQuery({
    queryKey: query_keys.taxonomy.list(params),
    queryFn: () => api_get<TaxonomyItem[]>(`/api/taxonomy${search}`),
  });
}

/** Creates a taxonomy and invalidates taxonomy lists. */
export function use_create_taxonomy(): UseMutationResult<unknown, Error, CreateTaxonomyPayload> {
  const query_client = useQueryClient();
  return useMutation({
    mutationFn: (payload) => api_post<unknown>('/api/taxonomy', payload),
    onSuccess: async () => {
      await query_client.invalidateQueries({ queryKey: query_keys.taxonomy.lists() });
    },
  });
}

/** Deletes a taxonomy and invalidates taxonomy lists. */
export function use_delete_taxonomy(): UseMutationResult<unknown, Error, string> {
  const query_client = useQueryClient();
  return useMutation({
    mutationFn: (id) => api_delete<unknown>(`/api/taxonomy/${id}`),
    onSuccess: async () => {
      await query_client.invalidateQueries({ queryKey: query_keys.taxonomy.lists() });
    },
  });
}
