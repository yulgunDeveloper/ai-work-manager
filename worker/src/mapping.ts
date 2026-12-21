import {
  AREAS, CAL_SYNC, LEGACY_STATUS_LABEL, PRIORITY_LABEL, PRIORITY_STORE, STATUS_LABEL, isOverdue, kstDate, normalizePriority, normalizeStatus,
  type Area, type Priority, type Status, type HistoryEntry, type Project, type RecordItem, type RecordKind, type Task, type TaskInput,
} from '@awm/shared';
import type { NotionBlock, NotionPage } from './notion.ts';
import { HISTORY_MARK, PROJECT, RECORDS, TASK } from './schema.ts';

// ---------- reading ----------
const rich = (arr: any[] | undefined) => (arr ?? []).map((t) => t.plain_text ?? t.text?.content ?? '').join('');

export function text(p: any): string {
  if (!p) return '';
  switch (p.type) {
    case 'title': return rich(p.title);
    case 'rich_text': return rich(p.rich_text);
    case 'select': return p.select?.name ?? '';
    case 'status': return p.status?.name ?? '';
    case 'date': return p.date?.start ?? '';
    case 'number': return p.number == null ? '' : String(p.number);
    case 'checkbox': return p.checkbox ? '예' : '아니오';
    case 'unique_id': return p.unique_id?.number == null ? '' : `${p.unique_id.prefix ? p.unique_id.prefix + '-' : ''}${p.unique_id.number}`;
    case 'formula': {
      const f = p.formula ?? {};
      if (f.type === 'number') return f.number == null ? '' : String(f.number);
      if (f.type === 'boolean') return f.boolean ? '예' : '아니오';
      if (f.type === 'date') return f.date?.start ?? '';
      return f.string ?? '';
    }
    default: return '';
  }
}
const date = (p: any): string | null => (p?.date?.start ? String(p.date.start).slice(0, 10) : null);
const rel = (p: any): string[] => (p?.relation ?? []).map((r: { id: string }) => r.id);
const oneOf = <T extends string>(list: readonly T[], v: string): T | null => (list.includes(v as T) ? (v as T) : null);

/** FNV-1a: cheap fingerprint so same-minute edits are still detected (Notion's last_edited_time is minute-rounded). */
function fingerprint(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
}

export function toTask(page: NotionPage, today = kstDate()): Task {
  const p = page.properties;
  const rawStatus = text(p[TASK.status]);
  const rawPriority = text(p[TASK.priority]);
  // 이전 7단계·5단계 값은 새 체계로 읽는다. 알 수 없는 값은 '할 일'·'보통'으로 보되 원본은 raw*에 남긴다.
  const status = normalizeStatus(rawStatus) ?? 'TODO';
  const t: Omit<Task, 'version'> = {
    id: page.id,
    ref: text(p[TASK.ref]) || null,
    title: text(p[TASK.title]) || '(제목 없음)',
    area: oneOf(AREAS, text(p[TASK.area])),
    status,
    priority: normalizePriority(rawPriority) ?? 'NORMAL',
    important: !!p[TASK.important]?.checkbox,
    requester: text(p[TASK.requester]),
    assignee: text(p[TASK.assignee]),
    doneCriteria: text(p[TASK.doneCriteria]),
    nextAction: text(p[TASK.nextAction]),
    waitReason: text(p[TASK.waitReason]),
    calendarId: text(p[TASK.calendarId]),
    calSync: oneOf(CAL_SYNC, text(p[TASK.calSync])),
    requestedOn: date(p[TASK.requestedOn]),
    due: date(p[TASK.due]),
    followUp: date(p[TASK.followUp]),
    doneOn: date(p[TASK.doneOn]),
    createdOn: page.created_time ? kstDate(Date.parse(page.created_time)) : null,
    projectIds: rel(p[TASK.project]),
    overdue: false,
    rawStatus,
    rawPriority,
    url: page.url,
  };
  t.overdue = isOverdue(t.due, status, today);
  const { overdue: _o, ...stable } = t;
  return { ...t, version: `${page.last_edited_time}~${fingerprint(JSON.stringify(stable))}` };
}

export function toProject(page: NotionPage): Project {
  const p = page.properties;
  const raw = p[PROJECT.completion];
  let completion = '미산정';
  if (raw?.formula?.type === 'number' && raw.formula.number != null && Number.isFinite(raw.formula.number)) {
    const n = raw.formula.number;
    completion = `${Math.round(n <= 1 ? n * 100 : n)}%`;
  } else if (raw?.type === 'rollup' && raw.rollup?.type === 'number' && raw.rollup.number != null) {
    completion = `${Math.round(raw.rollup.number * 100)}%`;
  } else if (text(raw)) completion = text(raw);
  return {
    id: page.id,
    title: text(p[PROJECT.title]) || '(제목 없음)',
    area: oneOf(AREAS, text(p[PROJECT.area])),
    status: text(p[PROJECT.status]) || '예정',
    purpose: text(p[PROJECT.purpose]),
    risk: text(p[PROJECT.risk]),
    nextGoal: text(p[PROJECT.nextGoal]),
    start: date(p[PROJECT.start]),
    end: date(p[PROJECT.end]),
    taskIds: rel(p[PROJECT.tasks]),
    journalIds: rel(p[PROJECT.journals]),
    decisionIds: rel(p[PROJECT.decisions]),
    completion,
    url: page.url,
  };
}

export function toRecord(page: NotionPage, kind: RecordKind, withFields = false): RecordItem {
  const s = RECORDS[kind];
  const p = page.properties;
  const item: RecordItem = {
    id: page.id, kind,
    title: text(p[s.title]) || '(제목 없음)',
    area: oneOf(AREAS, text(p[s.area])),
    date: date(p[s.date]),
    summary: text(p[s.summary]),
    badge: s.badge ? text(p[s.badge]) : '',
    url: page.url,
  };
  if (withFields) item.fields = Object.fromEntries(s.fields.map((f) => [f, text(p[f])]).filter(([, v]) => v));
  return item;
}

// ---------- page body ----------
export interface BodyBlock { type: 'h1' | 'h2' | 'h3' | 'p' | 'li' | 'todo' | 'quote' | 'code' | 'divider'; text: string; checked?: boolean }
const BLOCK_MAP: Record<string, BodyBlock['type']> = {
  heading_1: 'h1', heading_2: 'h2', heading_3: 'h3', paragraph: 'p', bulleted_list_item: 'li', numbered_list_item: 'li',
  to_do: 'todo', quote: 'quote', callout: 'quote', toggle: 'p', code: 'code', divider: 'divider',
};
export function blockText(b: NotionBlock): string { return rich(b[b.type]?.rich_text); }
export function toBody(blocks: NotionBlock[]): BodyBlock[] {
  return blocks.flatMap((b) => {
    const type = BLOCK_MAP[b.type];
    if (!type) return [];
    const t = blockText(b);
    if (!t && type !== 'divider') return [];
    return [{ type, text: t, ...(type === 'todo' ? { checked: !!b.to_do?.checked } : {}) }];
  });
}

const HISTORY_RE = /^\[변경 이력\] (\S+) · (.+?) · (.*?) → (.*?) · 사유: (.*)$/s;
export function parseHistory(blocks: NotionBlock[]): HistoryEntry[] {
  return blocks
    .map(blockText)
    .map((t) => HISTORY_RE.exec(t))
    .filter((m): m is RegExpExecArray => !!m)
    .map(([, at, field, from, to, reason]) => ({ at, field, from, to, reason }))
    .sort((a, b) => b.at.localeCompare(a.at));
}
export function historyBlock(h: HistoryEntry) {
  const content = `${HISTORY_MARK} ${h.at} · ${h.field} · ${h.from || '(없음)'} → ${h.to || '(없음)'} · 사유: ${h.reason}`;
  return { object: 'block', type: 'bulleted_list_item', bulleted_list_item: { rich_text: [{ type: 'text', text: { content: content.slice(0, 1900) } }] } };
}

// ---------- writing ----------
const rt = (s: string) => ({ rich_text: s ? [{ type: 'text', text: { content: s } }] : [] });
const dt = (s: string | null | undefined) => ({ date: s ? { start: s } : null });

export const FIELD_LABEL: Record<keyof TaskInput, string> = {
  title: TASK.title, area: TASK.area, status: TASK.status, priority: TASK.priority, important: TASK.important,
  requester: TASK.requester, assignee: TASK.assignee, doneCriteria: TASK.doneCriteria, nextAction: TASK.nextAction,
  waitReason: TASK.waitReason, due: TASK.due, followUp: TASK.followUp, requestedOn: TASK.requestedOn, projectIds: TASK.project,
};

export function taskProps(input: TaskInput & { doneOn?: string | null; calSync?: string; webKey?: string }): Record<string, any> {
  const out: Record<string, any> = {};
  if (input.title !== undefined) out[TASK.title] = { title: [{ type: 'text', text: { content: input.title } }] };
  if (input.area !== undefined) out[TASK.area] = { select: { name: input.area } };
  if (input.status !== undefined) out[TASK.status] = { status: { name: input.status } };
  if (input.priority !== undefined) out[TASK.priority] = { select: { name: PRIORITY_STORE[input.priority] } };
  if (input.important !== undefined) out[TASK.important] = { checkbox: input.important };
  for (const k of ['requester', 'assignee', 'doneCriteria', 'nextAction', 'waitReason'] as const)
    if (input[k] !== undefined) out[TASK[k]] = rt(input[k] as string);
  for (const k of ['due', 'followUp', 'requestedOn', 'doneOn'] as const)
    if (input[k] !== undefined) out[TASK[k]] = dt(input[k]);
  if (input.projectIds !== undefined) out[TASK.project] = { relation: input.projectIds.map((id) => ({ id })) };
  if (input.calSync !== undefined) out[TASK.calSync] = { select: { name: input.calSync } };
  if (input.webKey !== undefined) out[TASK.webKey] = rt(input.webKey);
  return out;
}

/** 이력에 남길 사람이 읽는 값. 상태·우선순위는 이전 체계 원본 값도 함께 해석한다. */
export function displayValue(k: keyof TaskInput, v: unknown): string {
  if (v === undefined || v === null || v === '') return '';
  if (Array.isArray(v)) return v.join(', ');
  if (k === 'important') return v ? '중요' : '일반';
  if (k === 'status') return STATUS_LABEL[v as Status] ?? LEGACY_STATUS_LABEL[v as string] ?? String(v);
  if (k === 'priority') return PRIORITY_LABEL[(normalizePriority(String(v)) ?? '') as Priority] ?? String(v);
  return String(v);
}

export const areaOf = (s: string): Area | null => oneOf(AREAS, s);
