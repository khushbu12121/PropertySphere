'use client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { AuthProvider } from '@/lib/auth';
import { ToastProvider } from '@/components/toast';

export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(() => new QueryClient({
    defaultOptions: { queries: { staleTime: 15_000, refetchOnWindowFocus: false, retry: (n, e: any) => n < 1 && (!e?.status || e.status >= 500) } },
  }));
  return (
    <QueryClientProvider client={client}>
      <AuthProvider><ToastProvider>{children}</ToastProvider></AuthProvider>
    </QueryClientProvider>
  );
}
