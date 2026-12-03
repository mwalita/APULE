import { useMutation, useQuery, type UseQueryOptions } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { api, currentUser, queryClient } from './api.ts';

export const mk = (n: number | null | undefined) => (n === null || n === undefined ? '-' : 'MK ' + n.toLocaleString('en-US'));
export const today = () => new Date().toISOString().slice(0, 10);
export const firstOfMonth = () => today().slice(0, 8) + '01';
export const isAdmin = () => currentUser()?.role === 'ADMIN';

export const KIND_LABEL: Record<string, string> = {
  PAYMENT: 'Payment',
  DISCOUNT: 'Discount',
  RTD_FEE: 'RTD fee',
  REFUND: 'Refund',
};

export function fmtDateTime(s: string | null | undefined) {
  if (!s) return '-';
  // SQLite datetime('now') is UTC without a zone marker.
  const d = new Date(s.includes('T') ? s : s.replace(' ', 'T') + 'Z');
  return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

export function fmtDate(iso: string | null | undefined) {
  if (!iso) return '-';
  return new Date(iso.slice(0, 10) + 'T00:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

// ------------------------------------------------------------ snackbar notifications

export interface Toast {
  id: number;
  severity: 'success' | 'error' | 'info';
  message: string;
  action?: { label: string; onClick: () => void };
}
let toasts: Toast[] = [];
const toastListeners = new Set<() => void>();
const emit = () => toastListeners.forEach((l) => l());

export function notify(severity: Toast['severity'], message: string, action?: Toast['action']) {
  toasts = [...toasts, { id: Date.now() + Math.random(), severity, message, action }];
  emit();
}
export function dismissToast(id: number) {
  toasts = toasts.filter((t) => t.id !== id);
  emit();
}
export function useToasts() {
  return useSyncExternalStore(
    (cb) => {
      toastListeners.add(cb);
      return () => {
        toastListeners.delete(cb);
      };
    },
    () => toasts,
  );
}
export const notifyError = (err: unknown) => notify('error', (err as Error).message);
export const notifyOk = (message: string) => notify('success', message);

// ------------------------------------------------------------ data hooks

/** Background data (polling, live counters, search-as-you-type) never shows the centred loading indicator. */
function isSilentKey(key: unknown[]) {
  const [a, b] = key;
  return a === 'status' || a === 'notifications' || a === 'reminders' || a === 'server-info' || (a === 'users' && b === 'directory') || (a === 'students' && (b === 'global' || b === 'picker'));
}

export function useApi<T = any>(key: unknown[], path: string | null, opts: Partial<UseQueryOptions<T>> = {}) {
  return useQuery<T>({ queryKey: key, queryFn: () => api<T>(path!), enabled: !!path, ...opts, meta: { silent: isSilentKey(key), ...opts.meta } });
}

/** POST/PATCH helper that shows errors and refreshes the given queries. */
export function useApiMutation<TBody, TResult = any>(
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  path: string | ((body: TBody) => string),
  invalidate: unknown[][] = [],
  onSuccess?: (r: TResult) => void,
) {
  return useMutation<TResult, Error, TBody>({
    mutationFn: (body) => api<TResult>(typeof path === 'function' ? path(body) : path, { method, body }),
    onError: notifyError,
    onSuccess: (r) => {
      invalidate.forEach((k) => queryClient.invalidateQueries({ queryKey: k }));
      onSuccess?.(r);
    },
  });
}
