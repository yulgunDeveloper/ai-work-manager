import type { ApiErr, ApiOk } from '@awm/shared';

const BASE = (import.meta.env.VITE_API_BASE ?? '').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public retryable: boolean, public requestId = '', public detail?: any) {
    super(message);
  }
}

export interface Session {
  idToken: string;
  calendarToken: string | null;
  onUnauthorized: () => void;
}

let session: Session | null = null;
export const setSession = (s: Session | null) => { session = s; inflight.clear(); };
export const getSession = () => session;

/** Last successful fetch time per resource, shown on the "더보기" screen. */
export const lastSuccess = new Map<string, Date>();
const inflight = new Map<string, Promise<ApiOk<any>>>();

export async function api<T>(path: string, init: { method?: string; body?: unknown; resource?: string } = {}): Promise<ApiOk<T> & { warning?: string }> {
  const s = session;
  if (!s) throw new ApiError(401, 'UNAUTHENTICATED', '로그인이 필요합니다.', false);
  const method = init.method ?? 'GET';
  const key = method === 'GET' ? path : '';
  // Collapse identical concurrent GETs (tab return + manual refresh at once).
  if (key && inflight.has(key)) return inflight.get(key)!;
  const run = (async () => {
    let res: Response;
    try {
      res = await fetch(BASE + '/api/' + path, {
        method,
        headers: {
          Authorization: 'Bearer ' + s.idToken,
          ...(init.body ? { 'Content-Type': 'application/json' } : {}),
          ...(s.calendarToken && path.startsWith('calendar') ? { 'X-Calendar-Token': s.calendarToken } : {}),
        },
        body: init.body ? JSON.stringify(init.body) : undefined,
        cache: 'no-store',
        credentials: 'omit',
      });
    } catch {
      throw new ApiError(0, 'NETWORK', '네트워크에 연결할 수 없습니다.', true);
    }
    let json: any = null;
    try { json = await res.json(); } catch { /* empty */ }
    if (!res.ok) {
      const e = json as (ApiErr & { detail?: unknown }) | null;
      if (res.status === 401) s.onUnauthorized();
      throw new ApiError(res.status, e?.code ?? 'HTTP_' + res.status, e?.message ?? '요청을 처리하지 못했습니다.', e?.retryable ?? res.status >= 500, e?.requestId, e?.detail);
    }
    lastSuccess.set(init.resource ?? path.split(/[/?]/)[0], new Date());
    return json as ApiOk<T>;
  })();
  if (key) inflight.set(key, run);
  try { return await run; } finally { if (key) inflight.delete(key); }
}
