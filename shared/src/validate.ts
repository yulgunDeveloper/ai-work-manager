import { AREAS, PRIORITIES, STATUSES, type CreateTaskBody, type PatchTaskBody, type TaskInput } from './types.ts';
import { isIsoDate } from './dates.ts';

export const TEXT_FIELDS = ['requester', 'assignee', 'doneCriteria', 'nextAction', 'waitReason'] as const;
export const DATE_FIELDS = ['due', 'followUp', 'requestedOn'] as const;
const MAX_TEXT = 500;
const MAX_TITLE = 200;

export class ValidationError extends Error {}

function fail(msg: string): never { throw new ValidationError(msg); }

export function parseTaskInput(raw: unknown, partial: boolean): TaskInput {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail('입력 형식이 올바르지 않습니다.');
  const r = raw as Record<string, unknown>;
  const allowed = new Set(['title', 'area', 'status', 'priority', 'important', ...TEXT_FIELDS, ...DATE_FIELDS]);
  for (const k of Object.keys(r)) if (!allowed.has(k)) fail(`허용되지 않은 필드: ${k}`);
  const out: TaskInput = {};
  if ('title' in r) {
    if (typeof r.title !== 'string' || !r.title.trim()) fail('업무명을 입력하세요.');
    if (r.title.length > MAX_TITLE) fail(`업무명은 ${MAX_TITLE}자 이하입니다.`);
    out.title = r.title.trim();
  } else if (!partial) fail('업무명을 입력하세요.');
  if ('area' in r) {
    if (!AREAS.includes(r.area as never)) fail('업무 영역을 선택하세요.');
    out.area = r.area as TaskInput['area'];
  } else if (!partial) fail('업무 영역을 선택하세요.');
  if ('status' in r) { if (!STATUSES.includes(r.status as never)) fail('상태 값이 올바르지 않습니다.'); out.status = r.status as TaskInput['status']; }
  if ('priority' in r) { if (!PRIORITIES.includes(r.priority as never)) fail('우선순위 값이 올바르지 않습니다.'); out.priority = r.priority as TaskInput['priority']; }
  if ('important' in r) { if (typeof r.important !== 'boolean') fail('중요 표시 값이 올바르지 않습니다.'); out.important = r.important; }
  for (const k of TEXT_FIELDS) if (k in r) {
    const v = r[k];
    if (typeof v !== 'string' || v.length > MAX_TEXT) fail(`${k}: ${MAX_TEXT}자 이하의 텍스트만 허용됩니다.`);
    out[k] = v.trim();
  }
  for (const k of DATE_FIELDS) if (k in r) {
    const v = r[k];
    if (v === null || v === '') out[k] = null;
    else if (isIsoDate(v)) out[k] = v;
    else fail(`${k}: 날짜 형식(YYYY-MM-DD)이 아닙니다.`);
  }
  return out;
}

export function parseCreate(raw: unknown): CreateTaskBody {
  const r = (raw ?? {}) as Record<string, unknown>;
  const key = r.key;
  if (typeof key !== 'string' || !/^[A-Za-z0-9-]{8,64}$/.test(key)) fail('요청 키가 올바르지 않습니다.');
  const { key: _k, ...rest } = r;
  const input = parseTaskInput(rest, false) as CreateTaskBody;
  return { status: 'TODO', priority: 'P2', important: false, ...input, key };
}

export function parsePatch(raw: unknown): PatchTaskBody {
  const r = (raw ?? {}) as Record<string, unknown>;
  if (typeof r.version !== 'string' || !r.version) fail('기대 버전이 없습니다.');
  if (typeof r.reason !== 'string' || !r.reason.trim() || r.reason.length > MAX_TEXT) fail('변경 사유를 입력하세요.');
  const changes = parseTaskInput(r.changes, true);
  if (!Object.keys(changes).length) fail('변경된 항목이 없습니다.');
  if (changes.status === 'DONE' && !r.reason.trim()) fail('완료 근거를 입력하세요.');
  return { version: r.version, reason: r.reason.trim(), changes };
}
