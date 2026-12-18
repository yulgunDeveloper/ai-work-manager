import { CLOSED, type HomeCounts, type HomeData, type Priority, type Project, type RecordItem, type Status, type Task } from './types.ts';
import { isOverdue } from './dates.ts';

const PRIORITY_RANK: Record<Priority, number> = { HIGH: 0, NORMAL: 1, LOW: 2 };
/** 중요 → 우선순위 → 마감일(없으면 뒤) → 업무명. */
export const byPriority = (a: Task, b: Task) =>
  Number(b.important) - Number(a.important)
  || PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]
  || (a.due ?? '9999').localeCompare(b.due ?? '9999')
  || a.title.localeCompare(b.title);

export const isOpen = (t: Pick<Task, 'status'>) => !CLOSED.includes(t.status);

/**
 * 오늘 화면 집계와 업무 목록 필터가 함께 쓰는 단일 조건(DEV-06). 날짜는 모두 KST 기준 YYYY-MM-DD.
 * - 오늘 마감: 마감일 = 오늘인 미완료 업무
 * - 확인 필요: 확인 예정일 ≤ 오늘인 미완료 업무
 * - 기한 초과: 마감일 < 오늘인 미완료 업무
 * - 중요 업무: 중요 표시된 미완료 업무
 * - 오늘 처리할 업무: 오늘 마감 · 확인 필요 · 기한 초과 중 하나. 날짜로만 고른다(중요 표시만으로는 넣지 않는다).
 */
export const TODAY_VIEWS = {
  dueToday: '오늘 마감',
  followUp: '확인 필요',
  overdue: '기한 초과',
  important: '중요 업무',
} as const;
export type TodayView = keyof typeof TODAY_VIEWS;

/** 목록에서 쓸 수 있는 모든 보기: 오늘 집계 + 오늘 처리 전체 + 우선순위 높음. */
export const TASK_VIEWS = { ...TODAY_VIEWS, attention: '오늘 처리할 업무', high: '우선순위 높음' } as const;
export type TaskView = keyof typeof TASK_VIEWS;
/** 이전 주소(#/tasks?view=urgent 등)를 새 보기로 연결. */
export const LEGACY_VIEWS: Record<string, TaskView | { status: Status }> = { urgent: 'high', waiting: { status: 'WAITING' } };

export function matchesView(t: Task, view: TaskView, today: string): boolean {
  if (!isOpen(t)) return false;
  const day = (d: string | null) => d?.slice(0, 10) ?? null;
  switch (view) {
    case 'dueToday': return day(t.due) === today;
    case 'followUp': { const f = day(t.followUp); return !!f && f <= today; }
    case 'overdue': return isOverdue(t.due, t.status, today);
    case 'important': return t.important;
    case 'high': return t.priority === 'HIGH';
    case 'attention': return (['dueToday', 'followUp', 'overdue'] as const).some((v) => matchesView(t, v, today));
  }
}

export function applyView(tasks: Task[], view: TaskView, today: string): Task[] {
  return tasks.filter((t) => matchesView(t, view, today)).sort(byPriority);
}

export function countToday(tasks: Task[], today: string): HomeCounts {
  const open = tasks.filter(isOpen);
  const n = (v: TaskView) => open.filter((t) => matchesView(t, v, today)).length;
  // attention은 여러 조건에 동시에 해당하는 업무를 한 번만 센다.
  return { dueToday: n('dueToday'), followUp: n('followUp'), overdue: n('overdue'), important: n('important'), attention: n('attention') };
}

export function buildHome(tasks: Task[], projects: Project[], journals: RecordItem[], today: string): HomeData {
  const open = tasks.filter(isOpen).sort(byPriority);
  return {
    today,
    tasks: open,
    counts: countToday(open, today),
    projects: projects.filter((p) => p.status !== '종료'),
    journals: [...journals].sort((a, z) => (z.date ?? '').localeCompare(a.date ?? '')),
    failed: [],
  };
}

/** 상태별 미완료 업무 건수. */
export function countByStatus(tasks: Task[]): Partial<Record<Status, number>> {
  const out: Partial<Record<Status, number>> = {};
  for (const t of tasks) out[t.status] = (out[t.status] ?? 0) + 1;
  return out;
}
