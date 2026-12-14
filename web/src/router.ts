import { useEffect, useState } from 'react';

/**
 * Hash routes (refresh-safe on GitHub Pages). Only opaque ids and enum filters go into the URL —
 * never titles, search terms or credentials.
 */
export interface Route { tab: 'today' | 'tasks' | 'projects' | 'meetings' | 'records' | 'more'; id?: string; sub?: string; query: URLSearchParams }

export function parseHash(hash = location.hash): Route {
  const [path, qs = ''] = hash.replace(/^#\/?/, '').split('?');
  const [tab, a, b] = path.split('/');
  const query = new URLSearchParams(qs);
  switch (tab) {
    case 'tasks': return { tab, id: a, query };
    case 'meetings':
    case 'projects': return { tab, id: a, query };
    case 'records': return { tab, sub: a || 'journal', id: b, query };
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
    const on = () => setR(parseHash());
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return r;
}
