import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Area } from '@awm/shared';
import { api, ApiError, getSession, setSession } from './api.ts';
import { requestCalendar, revokeCalendar, signOutGoogle } from './google.ts';

type CalState = 'off' | 'connecting' | 'on' | 'denied';
interface Ctx {
  name: string;
  area: Area | '';
  setArea: (a: Area | '') => void;
  tick: number;
  refresh: () => void;
  /** Bump after a successful write: only the views that depend on tasks reload. */
  calendar: CalState;
  connectCalendar: () => Promise<void>;
  disconnectCalendar: () => void;
  logout: () => void;
  toast: (msg: string, tone?: 'ok' | 'warn') => void;
}
const AppCtx = createContext<Ctx>(null as never);
export const useApp = () => useContext(AppCtx);

export function AppProvider(props: { name: string; onLogout: () => void; children: ReactNode }) {
  const [area, setArea] = useState<Area | ''>('');
  const [tick, setTick] = useState(0);
  const [calendar, setCalendar] = useState<CalState>('off');
  const [toastMsg, setToast] = useState<{ msg: string; tone: 'ok' | 'warn'; id: number } | null>(null);
  const last = useRef(Date.now());
  const refresh = useCallback(() => { last.current = Date.now(); setTick((t) => t + 1); }, []);

  // Refresh on returning to the tab (no background polling).
  useEffect(() => {
    const on = () => { if (!document.hidden && Date.now() - last.current > 30_000) refresh(); };
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, [refresh]);

  const toast = useCallback((msg: string, tone: 'ok' | 'warn' = 'ok') => setToast({ msg, tone, id: Date.now() }), []);
  useEffect(() => {
    if (!toastMsg) return;
    const t = setTimeout(() => setToast(null), toastMsg.tone === 'warn' ? 7000 : 3000);
    return () => clearTimeout(t);
  }, [toastMsg]);

  const connectCalendar = useCallback(async () => {
    setCalendar('connecting');
    try {
      const { token, expiresIn } = await requestCalendar();
      const s = getSession();
      if (s) s.calendarToken = token;
      setTimeout(() => { const cur = getSession(); if (cur?.calendarToken === token) { cur.calendarToken = null; setCalendar('off'); } }, (expiresIn - 60) * 1000);
      setCalendar('on');
      refresh();
    } catch {
      setCalendar('denied');
    }
  }, [refresh]);

  const disconnectCalendar = useCallback(() => {
    const s = getSession();
    if (s?.calendarToken) revokeCalendar(s.calendarToken);
    if (s) s.calendarToken = null;
    setCalendar('off');
  }, []);

  const logout = useCallback(() => {
    const s = getSession();
    if (s?.calendarToken) revokeCalendar(s.calendarToken);
    signOutGoogle();
    setSession(null);
    history.replaceState(null, '', location.pathname + location.search); // drop deep link so "back" shows nothing
    props.onLogout();
  }, [props]);

  return (
    <AppCtx.Provider value={{ name: props.name, area, setArea, tick, refresh, calendar, connectCalendar, disconnectCalendar, logout, toast }}>
      {props.children}
      {toastMsg && <div key={toastMsg.id} className={`toast toast-${toastMsg.tone}`} role="status">{toastMsg.msg}</div>}
    </AppCtx.Provider>
  );
}

export interface Loaded<T> {
  data: T | null; error: ApiError | null; loading: boolean; partial: boolean; fetchedAt: string | null;
  nextCursor: string | null; reload: () => void;
}

/** GET with refresh-on-tick. Keeps the last good data visible while reloading; errors are never shown as empty data. */
export function useApi<T>(path: string | null, resource?: string): Loaded<T> {
  const { tick } = useApp();
  const [local, setLocal] = useState(0);
  const [st, setSt] = useState<Omit<Loaded<T>, 'reload'>>({ data: null, error: null, loading: !!path, partial: false, fetchedAt: null, nextCursor: null });
  const prevPath = useRef(path);
  useEffect(() => {
    if (!path) return;
    let alive = true;
    const changed = prevPath.current !== path;
    prevPath.current = path;
    setSt((s) => ({ ...s, loading: true, ...(changed ? { data: null, error: null } : {}) }));
    api<T>(path, { resource }).then(
      (r) => alive && setSt({ data: r.data, error: null, loading: false, partial: r.partial, fetchedAt: r.fetchedAt, nextCursor: r.nextCursor }),
      (e) => alive && setSt((s) => ({ ...s, loading: false, error: e instanceof ApiError ? e : new ApiError(0, 'UNKNOWN', String(e), true) })),
    );
    return () => { alive = false; };
  }, [path, tick, local, resource]);
  return { ...st, reload: () => setLocal((n) => n + 1) };
}

export function newKey() { return crypto.randomUUID(); }
