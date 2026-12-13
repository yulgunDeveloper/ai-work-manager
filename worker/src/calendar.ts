import type { CalendarEvent } from '@awm/shared';
import { UpstreamError } from './notion.ts';

/** Google Calendar colorId 4 = Flamingo (pink): the user's "important" colour rule. */
const IMPORTANT_COLOR = '4';
const tokenOwners = new Map<string, { sub: string; exp: number }>();

/**
 * Reads events with a calendar.readonly access token the browser obtained for the same Google account.
 * The Worker checks the token really belongs to the signed-in user before using it.
 */
export async function readCalendar(opts: {
  accessToken: string; sub: string; calendars: string[]; from: string; to: string; fetcher?: typeof fetch;
}): Promise<CalendarEvent[]> {
  const f = opts.fetcher ?? fetch;
  const cached = tokenOwners.get(opts.accessToken);
  if (!cached || cached.exp < Date.now()) {
    const r = await f('https://oauth2.googleapis.com/tokeninfo?access_token=' + encodeURIComponent(opts.accessToken));
    if (!r.ok) throw new UpstreamError(401, 'calendar_token_invalid');
    const info = (await r.json()) as { sub?: string; scope?: string; expires_in?: string };
    if (info.sub !== opts.sub) throw new UpstreamError(403, 'calendar_token_mismatch');
    if (!info.scope?.includes('calendar')) throw new UpstreamError(403, 'calendar_scope_missing');
    tokenOwners.set(opts.accessToken, { sub: info.sub, exp: Date.now() + Math.min(Number(info.expires_in ?? 300), 3000) * 1000 });
  } else if (cached.sub !== opts.sub) throw new UpstreamError(403, 'calendar_token_mismatch');

  const all: CalendarEvent[] = [];
  for (const cal of opts.calendars) {
    const q = new URLSearchParams({ timeMin: opts.from, timeMax: opts.to, singleEvents: 'true', orderBy: 'startTime', maxResults: '100' });
    const r = await f(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(cal)}/events?${q}`, {
      headers: { Authorization: 'Bearer ' + opts.accessToken },
    });
    if (!r.ok) throw new UpstreamError(r.status === 401 ? 401 : r.status, 'calendar_error');
    const body = (await r.json()) as { items?: any[] };
    for (const e of body.items ?? []) {
      if (e.status === 'cancelled') continue;
      all.push({
        id: e.id,
        title: e.summary ?? '(제목 없음)',
        start: e.start?.dateTime ?? e.start?.date ?? '',
        end: e.end?.dateTime ?? e.end?.date ?? '',
        allDay: !e.start?.dateTime,
        url: e.htmlLink ?? '',
        important: e.colorId === IMPORTANT_COLOR,
      });
    }
  }
  return all.sort((a, b) => a.start.localeCompare(b.start));
}
