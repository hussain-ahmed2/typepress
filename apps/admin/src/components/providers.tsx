/**
 * App-level providers for admin.
 *
 * Wires React Query (server state), Redux (client/UI state), tooltip context,
 * and Sonner toasts. Keep server-fetched data in React Query; avoid duplicating
 * it in Redux.
 */
'use client';

import { useState } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { ReactQueryDevtools } from '@tanstack/react-query-devtools';
import { Provider } from 'react-redux';
import { store } from '@/lib/store';
import { create_query_client } from '@/lib/query_client';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Toaster } from '@/components/ui/sonner';

/** Props for the root provider tree. */
interface ProvidersProps {
  children: React.ReactNode;
}

export function Providers({ children }: ProvidersProps) {
  // Create once per client mount to avoid sharing cache across requests/users.
  const [query_client] = useState(create_query_client);

  return (
    <Provider store={store}>
      <QueryClientProvider client={query_client}>
        <TooltipProvider>
          {children}
          <Toaster />
        </TooltipProvider>
        {process.env.NODE_ENV === 'development' ? <ReactQueryDevtools initialIsOpen={false} /> : null}
      </QueryClientProvider>
    </Provider>
  );
}
