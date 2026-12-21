export const AREAS = ['회사', '입대의', '수광선', '개인'] as const;
export type Area = (typeof AREAS)[number];

/**
 * 업무 상태 5단계(DEV-04). Notion에는 같은 코드로 저장한다.
 * 이전 7단계 값(INBOX=확인함, HOLD=보류)은 읽을 때 새 체계로 바꿔 보여 주고, Notion 원본 값은 그대로 둔다.
 */
export const STATUSES = ['TODO', 'IN_PROGRESS', 'WAITING', 'DONE', 'CANCELLED'] as const;
export type Status = (typeof STATUSES)[number];
export const STATUS_LABEL: Record<Status, string> = {
  TODO: '할 일', IN_PROGRESS: '진행 중', WAITING: '대기', DONE: '완료', CANCELLED: '취소',
};
export const CLOSED: readonly Status[] = ['DONE', 'CANCELLED'];
export const OPEN_STATUSES: readonly Status[] = ['TODO', 'IN_PROGRESS', 'WAITING'];
/** 이전 상태 코드 → 새 상태. Notion·ChatGPT가 이전 값을 써도 같은 화면에 보인다. */
export const LEGACY_STATUS: Record<string, Status> = { INBOX: 'TODO', HOLD: 'WAITING' };
export const LEGACY_STATUS_LABEL: Record<string, string> = { INBOX: '확인함', HOLD: '보류' };
/** Notion 상태 속성에 있는 모든 값(새 값 + 이전 값). 미완료 필터에 사용. */
export const NOTION_OPEN_STATUSES = ['INBOX', 'TODO', 'IN_PROGRESS', 'WAITING', 'HOLD'] as const;

export function normalizeStatus(v: string | null | undefined): Status | null {
  if (!v) return null;
  if ((STATUSES as readonly string[]).includes(v)) return v as Status;
  return LEGACY_STATUS[v] ?? null;
}

/** 우선순위 3단계(DEV-04). */
export const PRIORITIES = ['HIGH', 'NORMAL', 'LOW'] as const;
export type Priority = (typeof PRIORITIES)[number];
export const PRIORITY_LABEL: Record<Priority, string> = { HIGH: '높음', NORMAL: '보통', LOW: '낮음' };
/** 이전 5단계 → 새 3단계. */
export const LEGACY_PRIORITY: Record<string, Priority> = {
  P0: 'HIGH', P1: 'HIGH', P2: 'NORMAL', P3: 'LOW', P4: 'LOW', 높음: 'HIGH', 보통: 'NORMAL', 낮음: 'LOW',
};
/**
 * 웹에서 우선순위를 바꿀 때 Notion에 쓰는 값. Notion 데이터 이전(승인 대기) 전까지 기존 선택지를 그대로 쓴다.
 * 바꾸지 않은 업무의 원본 값(P0, P4 등)은 건드리지 않는다.
 */
export const PRIORITY_STORE: Record<Priority, string> = { HIGH: 'P1', NORMAL: 'P2', LOW: 'P3' };

export function normalizePriority(v: string | null | undefined): Priority | null {
  if (!v) return null;
  if ((PRIORITIES as readonly string[]).includes(v)) return v as Priority;
  return LEGACY_PRIORITY[v] ?? null;
}

export const CAL_SYNC = ['해당 없음', '대기', '확인됨', '실패'] as const;
export type CalSync = (typeof CAL_SYNC)[number];

export interface Task {
  id: string;
  ref: string | null;          // 업무 ID (e.g. "12")
  title: string;
  area: Area | null;
  status: Status;
  /** 값이 비어 있으면 '보통'으로 본다. */
  priority: Priority;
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
  /** Notion 페이지 등록일(KST). 요청일이 없는 업무의 시작일로 쓴다. */
  createdOn: string | null;
  projectIds: string[];
  overdue: boolean;
  /** Notion에 저장된 원본 상태·우선순위(이전 체계 값 복구·표시용). */
  rawStatus: string;
  rawPriority: string;
  version: string;             // last_edited_time + fingerprint
  url: string;
}

export interface HistoryEntry { at: string; field: string; from: string; to: string; reason: string }
export interface TaskDetail extends Task { history: HistoryEntry[]; historyComplete: boolean }

export interface Project {
  id: string; title: string; area: Area | null; status: string;
  purpose: string; risk: string; nextGoal: string;
  start: string | null; end: string | null;
  taskIds: string[]; journalIds: string[]; decisionIds: string[];
  /** 화면에 쓰는 완료율. 코드 구조가 있으면 완료 파일 ÷ 전체 파일, 없으면 Notion 완료율 수식(완료 업무 ÷ 취소 제외 전체). 분모 0이면 '미산정' */
  completion: string;
  /** 완료율을 코드 구조로 계산했으면 그 개수 */
  code?: { done: number; total: number } | null;
  url: string;
}

export const RECORD_KINDS = ['journal', 'decision'] as const;
export type RecordKind = (typeof RECORD_KINDS)[number];
export const RECORD_LABEL: Record<RecordKind, string> = { journal: '업무일지', decision: '결정' };

export interface RecordItem {
  id: string; kind: RecordKind; title: string; area: Area | null;
  date: string | null; summary: string; badge: string; url: string;
  fields?: Record<string, string>;
  body?: string;
}

export interface CalendarEvent { id: string; title: string; start: string; end: string; allDay: boolean; url: string; important: boolean }

export interface ApiOk<T> { data: T; fetchedAt: string; nextCursor: string | null; partial: boolean }
export interface ApiErr { code: string; message: string; requestId: string; retryable: boolean }

export interface HomeCounts { dueToday: number; followUp: number; overdue: number; important: number; attention: number }

export interface HomeData {
  today: string;
  /** 모든 미완료 업무(영역 무관). 오늘·업무 화면이 같은 데이터를 재사용한다. */
  tasks: Task[];
  counts: HomeCounts;
  /** 종료되지 않은 프로젝트. */
  projects: Project[];
  journals: RecordItem[];
  /** Sections that could not be loaded; never shown as 0. */
  failed: ('projects' | 'journals')[];
}

export interface TaskInput {
  title?: string; area?: Area; status?: Status; priority?: Priority; important?: boolean;
  requester?: string; assignee?: string; doneCriteria?: string; nextAction?: string; waitReason?: string;
  due?: string | null; followUp?: string | null; requestedOn?: string | null;
  /** 연결된 프로젝트(Notion 페이지 ID). 빈 배열이면 연결을 모두 끊는다. */
  projectIds?: string[];
}
export interface CreateTaskBody extends TaskInput { key: string; title: string; area: Area }
export interface PatchTaskBody { version: string; reason: string; changes: TaskInput }
