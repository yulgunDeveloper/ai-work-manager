import type { ApiErr, ApiOk } from '@awm/shared';

/** Same origin as the Worker by default. VITE_API_BASE is only for unusual local setups. */
const BASE = (import.meta.env.VITE_API_BASE ?? '').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public retryable: boolean, public requestId = '', public detail?: any) {
    super(message);
  }
}

/**
 * Login is an HttpOnly session cookie the page cannot read (DEV-10). The page only keeps
 * the short-lived Calendar read token (sent as a header) and a hook for "session ended".
 */
interface Hooks { calendarToken: string | null; onUnauthorized: () => void }
const hooks: Hooks = { calendarToken: null, onUnauthorized: () => {} };
export const setUnauthorizedHandler = (fn: () => void) => { hooks.onUnauthorized = fn; };
export const setCalendarToken = (t: string | null) => { hooks.calendarToken = t; };
export const getCalendarToken = () => hooks.calendarToken;

/** Last successful fetch time per resource, shown on the "더보기" screen. */
export const lastSuccess = new Map<string, Date>();
/** Number of API requests sent in this tab (shown on 더보기 for performance checks). */
export const requestCount = { value: 0 };
const inflight = new Map<string, Promise<ApiOk<any>>>();
export const clearInflight = () => inflight.clear();

export async function api<T>(path: string, init: { method?: string; body?: unknown; resource?: string } = {}): Promise<ApiOk<T> & { warning?: string }> {
  const method = init.method ?? 'GET';
  const key = method === 'GET' ? path : '';
  // Collapse identical concurrent GETs.
  if (key && inflight.has(key)) return inflight.get(key)!;
  const run = (async () => {
    let res: Response;
    requestCount.value++;
    try {
      res = await fetch(BASE + '/api/' + path, {
        method,
        headers: {
          ...(init.body ? { 'Content-Type': 'application/json' } : {}),
          ...(hooks.calendarToken && path.startsWith('calendar') ? { 'X-Calendar-Token': hooks.calendarToken } : {}),
        },
        body: init.body ? JSON.stringify(init.body) : undefined,
        cache: 'no-store',
        credentials: 'same-origin',
      });
    } catch {
      throw new ApiError(0, 'NETWORK', '네트워크에 연결할 수 없습니다.', true);
    }
    let json: any = null;
    try { json = await res.json(); } catch { /* empty */ }
    if (!res.ok) {
      const e = json as (ApiErr & { detail?: unknown }) | null;
      if (res.status === 401 && !path.startsWith('auth/') && path !== 'me') hooks.onUnauthorized();
      throw new ApiError(res.status, e?.code ?? 'HTTP_' + res.status, e?.message ?? '요청을 처리하지 못했습니다.', e?.retryable ?? res.status >= 500, e?.requestId, e?.detail);
    }
    lastSuccess.set(init.resource ?? path.split(/[/?]/)[0], new Date());
    return json as ApiOk<T>;
  })();
  if (key) inflight.set(key, run);
  try { return await run; } finally { if (key) inflight.delete(key); }
}
