import { useEffect, useState } from 'react';

/**
 * Hash routes (refresh-safe). Only opaque ids and enum filters go into the URL — never titles, search terms or credentials.
 *
 * Main menu (DEV-02): 오늘 · 업무 · 기록 · 더보기. 프로젝트 lives under 더보기 but keeps its #/projects address.
 * Old addresses keep working: #/meetings[/id] → #/records/meetings[/id].
 */
export type Tab = 'today' | 'tasks' | 'month' | 'records' | 'more' | 'projects';
export interface Route { tab: Tab; id?: string; sub?: string; query: URLSearchParams }

export const RECORD_SUBS = ['recent', 'meetings', 'transcripts', 'journal', 'decision'] as const;
export type RecordSub = (typeof RECORD_SUBS)[number];

/** Rewrites a legacy hash to its new address, or returns null when it is current. */
export function legacyRedirect(hash = location.hash): string | null {
  const m = /^#\/?meetings(?:\/([^?]*))?(\?.*)?$/.exec(hash);
  if (m) return `#/records/meetings${m[1] ? '/' + m[1] : ''}${m[2] ?? ''}`;
  // 업무 탭 안의 월간 보기(#/tasks?layout=month) → 월간 업무 기록 탭.
  const t = /^#\/?tasks(\/[^?]*)?\?(.*)$/.exec(hash);
  if (t && new URLSearchParams(t[2]).get('layout') === 'month') {
    const mo = new URLSearchParams(t[2]).get('month');
    return `#/month${t[1] ?? ''}${mo ? '?month=' + encodeURIComponent(mo) : ''}`;
  }
  return null;
}

export function parseHash(hash = location.hash): Route {
  const [path, qs = ''] = (legacyRedirect(hash) ?? hash).replace(/^#\/?/, '').split('?');
  const [tab, a, b] = path.split('/');
  const query = new URLSearchParams(qs);
  switch (tab) {
    case 'tasks': return { tab, id: a, query };
    case 'projects': return { tab, id: a, query };
    case 'month': return { tab, id: a, query };
    case 'records': return { tab, sub: (RECORD_SUBS as readonly string[]).includes(a) ? a : 'recent', id: b, query };
    case 'more': return { tab, query };
    default: return { tab: 'today', query };
  }
}

export function go(path: string, replace = false) {
  const h = '#/' + path.replace(/^\/+/, '');
  if (replace) history.replaceState(null, '', h); else location.hash = h;
  if (replace) window.dispatchEvent(new HashChangeEvent('hashchange'));
}

export function useRoute(): Route {
  const [r, setR] = useState(() => parseHash());
  useEffect(() => {
    const on = () => {
      const fixed = legacyRedirect();
      if (fixed) { history.replaceState(null, '', fixed); }
      setR(parseHash());
    };
    on();
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return r;
}
