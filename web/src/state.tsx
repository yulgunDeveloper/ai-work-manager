import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { byPriority, countToday, isOpen, type Area, type HomeData, type Task } from '@awm/shared';
import { api, setCalendarToken, getCalendarToken } from './api.ts';
import { requestCalendar, revokeCalendar, signOutGoogle } from './google.ts';
import { clearCalendar, loadCalendar, loadPrefs, saveCalendar, savePrefs } from './persist.ts';
import { clearQueries, forEachQuery, invalidate, invalidatePrefix, revalidateVisible, useQuery, type Loaded } from './query.ts';

type CalState = 'off' | 'connecting' | 'on' | 'denied';
interface Ctx {
  name: string;
  /** Area filter for all screens (filtering happens in the browser on cached data). */
  area: Area | '';
  setArea: (a: Area | '') => void;
  /** Default area for quick add (DEV-09), chosen on 더보기. */
  defaultArea: Area | '';
  setDefaultArea: (a: Area | '') => void;
  /** Manual refresh: re-fetch what is on screen, keep showing the current data meanwhile. */
  refresh: () => void;
  calendar: CalState;
  connectCalendar: () => Promise<void>;
  disconnectCalendar: () => void;
  logout: () => void;
  toast: (msg: string, tone?: 'ok' | 'warn') => void;
}
const AppCtx = createContext<Ctx>(null as never);
export const useApp = () => useContext(AppCtx);

export function AppProvider(props: { name: string; onLogout: () => void; children: ReactNode }) {
  const [area, setAreaState] = useState<Area | ''>(() => loadPrefs().areaFilter);
  const [defaultArea, setDefaultAreaState] = useState<Area | ''>(() => loadPrefs().defaultArea);
  const [calendar, setCalendar] = useState<CalState>('off');
  const [toastMsg, setToast] = useState<{ msg: string; tone: 'ok' | 'warn'; id: number } | null>(null);
  const setArea = useCallback((a: Area | '') => { setAreaState(a); savePrefs({ areaFilter: a }); }, []);
  const setDefaultArea = useCallback((a: Area | '') => { setDefaultAreaState(a); savePrefs({ defaultArea: a }); }, []);
  const refresh = useCallback(() => invalidate(), []);

  // Returning to the tab after a while refreshes what is on screen (no background polling).
  useEffect(() => {
    const on = () => { if (!document.hidden) revalidateVisible(60_000); };
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);

  const toast = useCallback((msg: string, tone: 'ok' | 'warn' = 'ok') => setToast({ msg, tone, id: Date.now() }), []);
  useEffect(() => {
    if (!toastMsg) return;
    const t = setTimeout(() => setToast(null), toastMsg.tone === 'warn' ? 7000 : 3000);
    return () => clearTimeout(t);
  }, [toastMsg]);

  // Calendar read token (1 h). Kept in sessionStorage so a reload keeps it; after it expires (or a new tab),
  // the next tap silently reconnects because the permission was already granted.
  const calTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const autoReconnect = useRef<(() => void) | null>(null);
  const armAutoReconnect = useRef(() => {});
  const applyCalendarToken = useCallback((token: string, expiresAt: number) => {
    setCalendarToken(token);
    clearTimeout(calTimer.current);
    calTimer.current = setTimeout(() => {
      if (getCalendarToken() === token) { setCalendarToken(null); setCalendar('off'); armAutoReconnect.current(); }
    }, Math.max(expiresAt - Date.now() - 60_000, 0));
    setCalendar('on');
  }, []);

  const connectCalendar = useCallback(async () => {
    setCalendar('connecting');
    try {
      const { token, expiresIn } = await requestCalendar();
      const expiresAt = Date.now() + expiresIn * 1000;
      saveCalendar(token, expiresAt);
      applyCalendarToken(token, expiresAt);
      invalidatePrefix('calendar');
    } catch {
      setCalendar('denied');
    }
  }, [applyCalendarToken]);

  armAutoReconnect.current = () => {
    if (autoReconnect.current) return;
    const once = () => { disarm(); void connectCalendar(); };
    const disarm = () => { document.removeEventListener('pointerdown', once, true); autoReconnect.current = null; };
    document.addEventListener('pointerdown', once, true);
    autoReconnect.current = disarm;
  };

  useEffect(() => {
    const stored = loadCalendar();
    if (!stored.wanted) return;
    if (stored.token && stored.token.expiresAt - Date.now() > 60_000) applyCalendarToken(stored.token.token, stored.token.expiresAt);
    else armAutoReconnect.current();
    return () => { clearTimeout(calTimer.current); autoReconnect.current?.(); };
  }, [applyCalendarToken]);

  const disconnectCalendar = useCallback(() => {
    const t = getCalendarToken();
    if (t) revokeCalendar(t);
    setCalendarToken(null);
    clearTimeout(calTimer.current);
    autoReconnect.current?.();
    clearCalendar();
    setCalendar('off');
  }, []);

  const logout = useCallback(async () => {
    const t = getCalendarToken();
    if (t) revokeCalendar(t);
    setCalendarToken(null);
    clearTimeout(calTimer.current);
    autoReconnect.current?.();
    clearCalendar();
    try { await api('auth/logout', { method: 'POST' }); } catch { /* cookie is cleared server-side when reachable; local state is cleared regardless */ }
    signOutGoogle();
    clearQueries();
    history.replaceState(null, '', location.pathname + location.search); // drop deep link so "back" shows nothing
    props.onLogout();
  }, [props]);

  return (
    <AppCtx.Provider value={{ name: props.name, area, setArea, defaultArea, setDefaultArea, refresh, calendar, connectCalendar, disconnectCalendar, logout, toast }}>
      {props.children}
      {toastMsg && <div key={toastMsg.id} className={`toast toast-${toastMsg.tone}`} role="status">{toastMsg.msg}</div>}
    </AppCtx.Provider>
  );
}

export type { Loaded };
/** Cached GET (see query.ts). */
export function useApi<T>(path: string | null, opts: { staleMs?: number } = {}): Loaded<T> {
  return useQuery<T>(path, opts);
}

export const HOME_KEY = 'home';
export const useHome = () => useApi<HomeData>(HOME_KEY);

/** After a task was created or saved: update every cached list right away, then confirm in the background. */
export function taskSaved(task: Task) {
  forEachQuery<HomeData>((k) => k === HOME_KEY, (h) => {
    const others = h.tasks.filter((t) => t.id !== task.id);
    const tasks = isOpen(task) ? [...others, task].sort(byPriority) : others;
    return { ...h, tasks, counts: countToday(tasks, h.today) };
  });
  forEachQuery<Task[]>((k) => k.startsWith('tasks?'), (list) => (Array.isArray(list) ? list.map((t) => (t.id === task.id ? task : t)) : list));
  forEachQuery<Task[]>((k) => k.startsWith('tasks/timeline'), (list) => {
    const others = list.filter((t) => t.id !== task.id);
    return task.status === 'DONE' ? [...others, task] : others;
  });
  // Detail keeps its history until the background refresh brings the new entries.
  forEachQuery<Task>((k) => k === `tasks/${task.id}`, (old) => ({ ...old, ...task }));
  invalidatePrefix(HOME_KEY, 'tasks', 'projects/');
}

export function taskDeleted(id: string) {
  forEachQuery<HomeData>((k) => k === HOME_KEY, (h) => {
    const tasks = h.tasks.filter((t) => t.id !== id);
    return { ...h, tasks, counts: countToday(tasks, h.today) };
  });
  forEachQuery<Task[]>((k) => k.startsWith('tasks?'), (list) => (Array.isArray(list) ? list.filter((t) => t.id !== id) : list));
  forEachQuery<Task[]>((k) => k.startsWith('tasks/timeline'), (list) => list.filter((t) => t.id !== id));
  invalidatePrefix(HOME_KEY, 'tasks?', 'tasks/counts', 'tasks/timeline', 'projects/');
}

export function newKey() { return crypto.randomUUID(); }
