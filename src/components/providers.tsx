"use client";

import { QueryClient, QueryClientProvider, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { api, ApiError } from "@/lib/client/api";

type Toast = { id: number; text: string; error: boolean };
const ToastContext = createContext<(text: string, error?: boolean) => void>(() => {});
export const useToast = () => useContext(ToastContext);

export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(() => new QueryClient({
    defaultOptions: { queries: { staleTime: 10_000, retry: (count, e) => !(e instanceof ApiError && e.status >= 400 && e.status < 500) && count < 2 } },
  }));
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toast = useCallback((text: string, error = false) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-3), { id, text, error }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), error ? 7000 : 3500);
  }, []);
  return (
    <QueryClientProvider client={client}>
      <ToastContext.Provider value={toast}>
        {children}
        <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex flex-col items-center gap-2 px-3 md:bottom-4 md:items-end">
          {toasts.map((t) => (
            <div key={t.id} role={t.error ? "alert" : "status"}
              className={`fade-in pointer-events-auto max-w-sm rounded-xl border border-line px-4 py-3 text-sm font-medium shadow-xl ${t.error ? "bg-danger-soft text-danger" : "bg-ink text-bg"}`}>
              {t.text}
            </div>
          ))}
        </div>
      </ToastContext.Provider>
    </QueryClientProvider>
  );
}

/** GET helper: the path is the cache key. */
export function useApi<T>(path: string | null, options: { refetchInterval?: number } = {}) {
  return useQuery({ queryKey: [path], queryFn: () => api<T>(path!), enabled: path !== null, ...options });
}

/** Write helper: reports errors as toasts and refreshes every cached query. */
export function useAction<A, R = unknown>(fn: (input: A) => Promise<R>, options: { success?: string; onDone?: (result: R, input: A) => void } = {}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: fn,
    onSuccess: async (result, input) => {
      if (options.success) toast(options.success);
      options.onDone?.(result, input);
      await queryClient.invalidateQueries();
    },
    onError: (error) => toast(error.message, true),
  });
}
