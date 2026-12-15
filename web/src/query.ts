/**
 * Small query cache (DEV-01), sized for this app instead of adding a library:
 * - stale-while-revalidate: cached data is shown at once; stale data is refreshed in the background
 * - one request per key at a time (no duplicate calls when several components need the same data)
 * - targeted invalidation after writes, optimistic updates with setQueryData
 * - memory only, per tab; cleared on login/logout so one user's data never shows for another
 */
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import type { ApiOk } from '@awm/shared';
import { api, ApiError } from './api.ts';

export interface QueryState<T> {
  data: T | null;
  error: ApiError | null;
  /** A request for this key is running (first load or background refresh). */
  fetching: boolean;
  partial: boolean;
  fetchedAt: string | null;
  nextCursor: string | null;
  /** Time the data was last loaded (ms); 0 = never or invalidated. */
  at: number;
}

const EMPTY: QueryState<never> = { data: null, error: null, fetching: false, partial: false, fetchedAt: null, nextCursor: null, at: 0 };
const states = new Map<string, QueryState<any>>();
const listeners = new Map<string, Set<() => void>>();
const fetchers = new Map<string, () => Promise<ApiOk<any>>>();
const mounted = new Map<string, number>();
const running = new Map<string, Promise<void>>();
let generation = 0;

export const DEFAULT_STALE_MS = 60_000;

function set<T>(key: string, next: QueryState<T>) {
  states.set(key, next);
  listeners.get(key)?.forEach((l) => l());
}
export function getQuery<T>(key: string): QueryState<T> { return (states.get(key) as QueryState<T>) ?? EMPTY; }

export function fetchQuery<T>(key: string, fetcher?: () => Promise<ApiOk<T>>): Promise<void> {
  if (fetcher) fetchers.set(key, fetcher);
  const existing = running.get(key);
  if (existing) return existing;
  const f = fetchers.get(key) ?? (() => api<T>(key));
  const gen = generation;
  set(key, { ...getQuery<T>(key), fetching: true });
  const p = f().then(
    (r) => { if (gen === generation) set(key, { data: r.data, error: null, fetching: false, partial: r.partial, fetchedAt: r.fetchedAt, nextCursor: r.nextCursor, at: Date.now() }); },
    (e) => { if (gen === generation) set(key, { ...getQuery<T>(key), fetching: false, error: e instanceof ApiError ? e : new ApiError(0, 'UNKNOWN', String(e), true) }); },
  ).finally(() => { if (running.get(key) === p) running.delete(key); });
  running.set(key, p);
  return p;
}

/** Mark matching keys stale; those on screen refresh now (keeping their data visible), others on next use. */
export function invalidate(match: (key: string) => boolean = () => true) {
  for (const [key, st] of states) {
    if (!match(key)) continue;
    states.set(key, { ...st, at: 0 });
    if ((mounted.get(key) ?? 0) > 0) void fetchQuery(key);
  }
}
export const invalidatePrefix = (...prefixes: string[]) => invalidate((k) => prefixes.some((p) => k === p || k.startsWith(p)));

/** Replace cached data (optimistic update after a successful write). */
export function setQueryData<T>(key: string, update: (old: T) => T) {
  const st = getQuery<T>(key);
  if (st.data === null) return;
  set(key, { ...st, data: update(st.data) });
}
export function forEachQuery<T>(match: (key: string) => boolean, update: (old: T, key: string) => T) {
  for (const key of [...states.keys()]) if (match(key)) setQueryData<T>(key, (old) => update(old, key));
}

/** Drop everything (logout / login as someone else). Late responses of the old session are ignored. */
export function clearQueries() {
  generation++;
  running.clear();
  fetchers.clear();
  for (const key of [...states.keys()]) set(key, EMPTY);
  states.clear();
}

/** Revalidate what is on screen when the tab comes back after a while (no background polling). */
export function revalidateVisible(olderThanMs: number) {
  const now = Date.now();
  for (const [key, n] of mounted) if (n > 0 && now - getQuery(key).at > olderThanMs) void fetchQuery(key);
}

export interface Loaded<T> {
  data: T | null; error: ApiError | null; loading: boolean; refreshing: boolean; partial: boolean; fetchedAt: string | null;
  nextCursor: string | null; reload: () => void;
}

export function useQuery<T>(key: string | null, opts: { fetcher?: () => Promise<ApiOk<T>>; staleMs?: number } = {}): Loaded<T> {
  const staleMs = opts.staleMs ?? DEFAULT_STALE_MS;
  const subscribe = useCallback((cb: () => void) => {
    if (!key) return () => {};
    let s = listeners.get(key);
    if (!s) listeners.set(key, (s = new Set()));
    s.add(cb);
    return () => { s!.delete(cb); };
  }, [key]);
  const st = useSyncExternalStore(subscribe, () => (key ? getQuery<T>(key) : EMPTY));

  useEffect(() => {
    if (!key) return;
    if (opts.fetcher) fetchers.set(key, opts.fetcher);
    mounted.set(key, (mounted.get(key) ?? 0) + 1);
    const cur = getQuery<T>(key);
    if (!cur.fetching && Date.now() - cur.at > staleMs) void fetchQuery(key);
    return () => { mounted.set(key, (mounted.get(key) ?? 1) - 1); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const reload = useCallback(() => { if (key) void fetchQuery(key); }, [key]);
  return {
    data: st.data, error: st.error, partial: st.partial, fetchedAt: st.fetchedAt, nextCursor: st.nextCursor,
    loading: st.fetching && st.data === null, refreshing: st.fetching && st.data !== null, reload,
  };
}
