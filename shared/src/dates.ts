const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** YYYY-MM-DD in Asia/Seoul for the given instant. */
export function kstDate(at: number | Date = Date.now()): string {
  return new Date(+at + KST_OFFSET_MS).toISOString().slice(0, 10);
}

export function isIsoDate(s: unknown): s is string {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(+d) && d.toISOString().slice(0, 10) === s;
}

/** Whole days from a to b (b - a). */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
}

/** Date-only due dates stay valid until the end of that day in KST. */
export function isOverdue(due: string | null, status: string, today = kstDate()): boolean {
  if (!due || status === 'DONE' || status === 'CANCELLED') return false;
  return due.slice(0, 10) < today;
}

export function kstRange(day: string): { from: string; to: string } {
  const start = Date.parse(day + 'T00:00:00+09:00');
  return { from: new Date(start).toISOString(), to: new Date(start + 86400000).toISOString() };
}

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
export function formatKoreanDate(day: string): string {
  const d = new Date(day + 'T00:00:00Z');
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 (${WEEKDAYS[d.getUTCDay()]})`;
}
