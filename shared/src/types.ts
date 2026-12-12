export const AREAS = ['회사', '입대의', '수광선', '개인'] as const;
export type Area = (typeof AREAS)[number];

export const STATUSES = ['INBOX', 'TODO', 'IN_PROGRESS', 'WAITING', 'HOLD', 'DONE', 'CANCELLED'] as const;
export type Status = (typeof STATUSES)[number];
export const STATUS_LABEL: Record<Status, string> = {
  INBOX: '확인함', TODO: '예정', IN_PROGRESS: '진행 중', WAITING: '대기', HOLD: '보류', DONE: '완료', CANCELLED: '취소',
};
export const CLOSED: readonly Status[] = ['DONE', 'CANCELLED'];

export const PRIORITIES = ['P0', 'P1', 'P2', 'P3', 'P4'] as const;
export type Priority = (typeof PRIORITIES)[number];

export const CAL_SYNC = ['해당 없음', '대기', '확인됨', '실패'] as const;
export type CalSync = (typeof CAL_SYNC)[number];

export interface Task {
  id: string;
  ref: string | null;          // 업무 ID (e.g. "12")
  title: string;
  area: Area | null;
  status: Status;
  priority: Priority | null;
  important: boolean;
  requester: string;
  assignee: string;
  doneCriteria: string;
  nextAction: string;
  waitReason: string;
  calendarId: string;
  calSync: CalSync | null;
  requestedOn: string | null;
  due: string | null;
  followUp: string | null;
  doneOn: string | null;
  projectIds: string[];
  overdue: boolean;
  version: string;             // last_edited_time
  url: string;
}

export interface HistoryEntry { at: string; field: string; from: string; to: string; reason: string }
export interface TaskDetail extends Task { history: HistoryEntry[]; historyComplete: boolean }

export interface Project {
  id: string; title: string; area: Area | null; status: string;
  purpose: string; risk: string; nextGoal: string;
  start: string | null; end: string | null;
  taskIds: string[]; journalIds: string[]; knowledgeIds: string[]; decisionIds: string[];
  /** Notion 완료율 수식 결과(완료 ÷ 취소 제외 전체). 분모 0이면 '미산정' */
  completion: string;
  url: string;
}

export const RECORD_KINDS = ['journal', 'knowledge', 'decision'] as const;
export type RecordKind = (typeof RECORD_KINDS)[number];
export const RECORD_LABEL: Record<RecordKind, string> = { journal: '일지', knowledge: '지식', decision: '결정' };

export interface RecordItem {
  id: string; kind: RecordKind; title: string; area: Area | null;
  date: string | null; summary: string; badge: string; url: string;
  fields?: Record<string, string>;
  body?: string;
}

export interface CalendarEvent { id: string; title: string; start: string; end: string; allDay: boolean; url: string; important: boolean }

export interface ApiOk<T> { data: T; fetchedAt: string; nextCursor: string | null; partial: boolean }
export interface ApiErr { code: string; message: string; requestId: string; retryable: boolean }

export interface HomeData {
  today: string;
  counts: { urgent: number; dueToday: number; waiting: number; overdue: number };
  focus: Task[];
  important: Task[];
  inProgress: Task[];
  waiting: Task[];
  projects: Project[];
  journals: RecordItem[];
  /** Sections that could not be loaded; never shown as 0. */
  failed: ('projects' | 'journals')[];
}

export interface TaskInput {
  title?: string; area?: Area; status?: Status; priority?: Priority; important?: boolean;
  requester?: string; assignee?: string; doneCriteria?: string; nextAction?: string; waitReason?: string;
  due?: string | null; followUp?: string | null; requestedOn?: string | null;
}
export interface CreateTaskBody extends TaskInput { key: string; title: string; area: Area }
export interface PatchTaskBody { version: string; reason: string; changes: TaskInput }
