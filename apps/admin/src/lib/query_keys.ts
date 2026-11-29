/**
 * React Query key factory.
 *
 * Centralizes query keys to keep cache invalidation predictable and type-safe.
 * Use array keys: [domain, scope, params?].
 */

export interface TaxonomyListParams {
  type?: 'category' | 'tag';
}

export interface MenuListParams {
  // Reserved for future filters/pagination.
  readonly _brand?: never;
}

export const query_keys = {
  auth: {
    all: ['auth'] as const,
    me: () => [...query_keys.auth.all, 'me'] as const,
    csrf: () => [...query_keys.auth.all, 'csrf'] as const,
  },
  taxonomy: {
    all: ['taxonomy'] as const,
    lists: () => [...query_keys.taxonomy.all, 'list'] as const,
    list: (params?: TaxonomyListParams) => [...query_keys.taxonomy.lists(), params ?? {}] as const,
    detail: (id: string) => [...query_keys.taxonomy.all, 'detail', id] as const,
  },
  menus: {
    all: ['menus'] as const,
    lists: () => [...query_keys.menus.all, 'list'] as const,
    list: (_params?: MenuListParams) => [...query_keys.menus.lists()] as const,
    detail: (id: string) => [...query_keys.menus.all, 'detail', id] as const,
  },
  content: {
    all: ['content'] as const,
    lists: () => [...query_keys.content.all, 'list'] as const,
    detail: (id: string) => [...query_keys.content.all, 'detail', id] as const,
  },
  users: {
    all: ['users'] as const,
    lists: () => [...query_keys.users.all, 'list'] as const,
  },
} as const;
