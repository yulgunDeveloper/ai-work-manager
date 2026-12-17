import { daysBetween, kstDate } from './dates.ts';
import { isOpen } from './home.ts';
import type { Task } from './types.ts';

/**
 * 업무 월간 타임라인: 업무마다 시작일~종료일을 한 달 위의 막대로 그리기 위한 계산. 날짜는 모두 KST YYYY-MM-DD.
 * - 시작: 요청일, 없으면 Notion 등록일
 * - 끝: 완료 업무는 완료일(없으면 마감일), 미완료 업무는 오늘까지 진행 + 마감일까지 예정
 * - 취소 업무는 표시하지 않는다.
 */
export interface Span {
  start: string;
  /** 실제로 진행한 마지막 날. 아직 시작 전이면 null. */
  workedTo: string | null;
  /** 막대가 끝나는 날(예정 구간 포함). */
  end: string;
  /** 요청일이 없어 등록일로 대신했다. */
  startGuessed: boolean;
  done: boolean;
}

export function taskSpan(t: Task, today = kstDate()): Span | null {
  if (t.status === 'CANCELLED') return null;
  const base = t.requestedOn ?? t.createdOn;
  const startGuessed = !t.requestedOn;
  if (!isOpen(t)) {
    const end = t.doneOn ?? t.due ?? base;
    if (!end) return null;
    const start = base && base <= end ? base : end;
    return { start, workedTo: end, end, startGuessed, done: true };
  }
  const start = base ?? today;
  if (start > today) return { start, workedTo: null, end: t.due && t.due > start ? t.due : start, startGuessed, done: false };
  return { start, workedTo: today, end: t.due && t.due > today ? t.due : today, startGuessed, done: false };
}

export const isMonth = (s: unknown): s is string => typeof s === 'string' && /^20\d{2}-(0[1-9]|1[0-2])$/.test(s);
export function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}
export function monthDays(month: string): string[] {
  const [y, m] = month.split('-').map(Number);
  const n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: n }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
}

export interface TimelineRow { task: Task; span: Span }
/** 이 달에 하루라도 걸치는 업무. 먼저 시작한 순서. */
export function timelineRows(tasks: Task[], month: string, today = kstDate()): TimelineRow[] {
  const days = monthDays(month);
  const first = days[0], last = days[days.length - 1];
  return tasks
    .flatMap((task) => { const span = taskSpan(task, today); return span && span.start <= last && span.end >= first ? [{ task, span }] : []; })
    .sort((a, b) => a.span.start.localeCompare(b.span.start) || a.span.end.localeCompare(b.span.end) || a.task.title.localeCompare(b.task.title));
}

/** 시작일과 끝나는 날을 모두 포함한 일수. */
export const spanDays = (from: string, to: string) => daysBetween(from, to) + 1;
