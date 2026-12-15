/**
 * Browser storage, limited to non-sensitive preferences and the short-lived Calendar read token.
 *
 * Login is NOT stored here: it is an HttpOnly session cookie (DEV-10). Older versions kept the Google ID token in
 * localStorage ('awm.login'); purgeLegacy() removes it on first run.
 */
import { AREAS, type Area } from '@awm/shared';

const CAL_WANTED = 'awm.calendar.wanted';   // localStorage: the user wants Calendar connected (boolean, not a secret)
const CAL_TOKEN = 'awm.calendar.token';     // sessionStorage: 1-hour read-only token, gone when the tab closes
const PREFS = 'awm.prefs';

function read<T>(store: Storage, key: string): T | null {
  try { const raw = store.getItem(key); return raw ? (JSON.parse(raw) as T) : null; } catch { return null; }
}
function write(store: Storage, key: string, v: unknown) {
  try { store.setItem(key, JSON.stringify(v)); } catch { /* storage blocked: memory-only */ }
}
function drop(store: Storage, key: string) { try { store.removeItem(key); } catch { /* ignore */ } }

export function purgeLegacy() {
  drop(localStorage, 'awm.login');
  drop(localStorage, 'awm.calendar');
}

export interface StoredCalendar { token: string; expiresAt: number }
export function loadCalendar(): { wanted: boolean; token: StoredCalendar | null } {
  const tok = read<StoredCalendar>(sessionStorage, CAL_TOKEN);
  return { wanted: read<boolean>(localStorage, CAL_WANTED) === true, token: tok && tok.expiresAt > Date.now() ? tok : null };
}
export function saveCalendar(token: string, expiresAt: number) {
  write(localStorage, CAL_WANTED, true);
  write(sessionStorage, CAL_TOKEN, { token, expiresAt } satisfies StoredCalendar);
}
export function clearCalendar() { drop(localStorage, CAL_WANTED); drop(sessionStorage, CAL_TOKEN); }

/** Per-browser preferences (DEV-09 기본 영역). */
export interface Prefs { defaultArea: Area | ''; lastArea: Area | ''; areaFilter: Area | '' }
const validArea = (a: unknown): Area | '' => (AREAS.includes(a as Area) ? (a as Area) : '');
export function loadPrefs(): Prefs {
  const p = read<Partial<Prefs>>(localStorage, PREFS) ?? {};
  return { defaultArea: validArea(p.defaultArea), lastArea: validArea(p.lastArea), areaFilter: validArea(p.areaFilter) };
}
export function savePrefs(update: Partial<Prefs>) { write(localStorage, PREFS, { ...loadPrefs(), ...update }); }
export function clearPrefs() { drop(localStorage, PREFS); }

/** Area for a new task: user default → last used → current filter → first area. Always valid. */
export function quickAddArea(filter: Area | ''): Area {
  const p = loadPrefs();
  return p.defaultArea || filter || p.lastArea || AREAS[0];
}
