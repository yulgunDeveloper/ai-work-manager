import { CLOSED, type HomeData, type Project, type RecordItem, type Task } from './types.ts';
import { isOverdue } from './dates.ts';

const rank = (t: Task) => `${t.priority ?? 'P9'}|${t.due ?? '9999'}|${t.title}`;
export const byPriority = (a: Task, b: Task) => rank(a).localeCompare(rank(b));

export interface Buckets {
  open: Task[]; urgent: Task[]; dueToday: Task[]; waiting: Task[]; overdue: Task[];
  focus: Task[]; important: Task[]; inProgress: Task[];
}

/** Single source of truth for the home aggregation (used by Worker and UI filters). */
export function bucketTasks(tasks: Task[], today: string): Buckets {
  const open = tasks.filter((t) => !CLOSED.includes(t.status)).sort(byPriority);
  const urgent = open.filter((t) => t.priority === 'P0');
  const actionable = open.filter((t) => !['INBOX', 'WAITING', 'HOLD'].includes(t.status) && t.priority !== 'P4');
  // 핵심 업무 최대 3개. P0는 3개를 넘어도 모두 보인다.
  const focus = [...urgent, ...actionable.filter((t) => t.priority !== 'P0')].slice(0, Math.max(3, urgent.length));
  return {
    open,
    urgent,
    dueToday: open.filter((t) => t.due?.slice(0, 10) === today),
    waiting: open.filter((t) => t.status === 'WAITING'),
    overdue: open.filter((t) => isOverdue(t.due, t.status, today)),
    focus,
    important: open.filter((t) => t.important),
    inProgress: open.filter((t) => t.status === 'IN_PROGRESS'),
  };
}

export function buildHome(tasks: Task[], projects: Project[], journals: RecordItem[], today: string): HomeData {
  const b = bucketTasks(tasks, today);
  return {
    today,
    counts: { urgent: b.urgent.length, dueToday: b.dueToday.length, waiting: b.waiting.length, overdue: b.overdue.length },
    focus: b.focus,
    important: b.important,
    inProgress: b.inProgress,
    waiting: b.waiting,
    projects: projects.filter((p) => p.status !== '종료'),
    journals: [...journals].sort((a, z) => (z.date ?? '').localeCompare(a.date ?? '')).slice(0, 5),
    failed: [],
  };
}

export const HOME_FILTERS = { urgent: '긴급', dueToday: '오늘 마감', waiting: '회신 대기', overdue: '지연' } as const;
export type HomeFilter = keyof typeof HOME_FILTERS;
export function applyHomeFilter(tasks: Task[], f: HomeFilter, today: string): Task[] {
  return bucketTasks(tasks, today)[f];
}

