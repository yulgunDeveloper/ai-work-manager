/**
 * 로그인 유지: 하루 한 번 로그인하면 창을 닫았다 다시 열어도 그날 자정(한국 시간)까지 로그인이 유지된다.
 * Google ID 토큰은 1시간짜리라, 만료되면 Google 자동 로그인으로 조용히 새 토큰을 받는다.
 * 캘린더 읽기 토큰도 만료 전까지 저장해 새로고침·재방문 때 다시 연결하지 않게 한다.
 */
const LOGIN_KEY = 'awm.login';
const CAL_KEY = 'awm.calendar';

export interface StoredLogin { idToken: string; name: string; until: number }
export interface StoredCalendar { token: string; expiresAt: number; wanted: boolean; until: number }

/** 오늘 한국 시간 자정(다음 날 00:00 KST)의 epoch ms. */
export function endOfTodayKst(now = Date.now()): number {
  const KST = 9 * 3600_000;
  const day = Math.floor((now + KST) / 86_400_000);
  return (day + 1) * 86_400_000 - KST;
}

/** JWT의 exp(ms). JWT가 아니면(개발용 가짜 토큰) Infinity. */
export function tokenExpiry(idToken: string): number {
  try {
    const p = idToken.split('.')[1];
    if (!p) return Infinity;
    const json = JSON.parse(atob(p.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((p.length + 3) % 4)));
    return typeof json.exp === 'number' ? json.exp * 1000 : Infinity;
  } catch { return Infinity; }
}

function read<T>(key: string): T | null {
  try { const raw = localStorage.getItem(key); return raw ? (JSON.parse(raw) as T) : null; } catch { return null; }
}
function write(key: string, v: unknown) {
  try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* storage blocked: memory-only */ }
}
function drop(key: string) { try { localStorage.removeItem(key); } catch { /* ignore */ } }

export function loadLogin(): StoredLogin | null {
  const s = read<StoredLogin>(LOGIN_KEY);
  if (!s || typeof s.idToken !== 'string' || !(s.until > Date.now())) { drop(LOGIN_KEY); drop(CAL_KEY); return null; }
  return s;
}
export function saveLogin(idToken: string, name: string) {
  const prev = read<StoredLogin>(LOGIN_KEY);
  const until = prev && prev.until > Date.now() ? prev.until : endOfTodayKst();
  write(LOGIN_KEY, { idToken, name, until } satisfies StoredLogin);
}
export function clearLogin() { drop(LOGIN_KEY); drop(CAL_KEY); }

export function loadCalendar(): StoredCalendar | null {
  const s = read<StoredCalendar>(CAL_KEY);
  if (!s || !(s.until > Date.now())) { drop(CAL_KEY); return null; }
  return s;
}
export function saveCalendar(token: string | null, expiresAt: number, wanted: boolean) {
  write(CAL_KEY, { token: token ?? '', expiresAt, wanted, until: read<StoredLogin>(LOGIN_KEY)?.until ?? endOfTodayKst() } satisfies StoredCalendar);
}
export function clearCalendar() { drop(CAL_KEY); }
