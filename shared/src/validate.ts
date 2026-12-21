import { AREAS, normalizePriority, normalizeStatus, type CreateTaskBody, type PatchTaskBody, type TaskInput } from './types.ts';
import { isIsoDate } from './dates.ts';

export const TEXT_FIELDS = ['requester', 'assignee', 'doneCriteria', 'nextAction', 'waitReason'] as const;
export const DATE_FIELDS = ['due', 'followUp', 'requestedOn'] as const;
const MAX_TEXT = 500;
const MAX_TITLE = 200;
const MAX_PROJECTS = 10;
const PAGE_ID = /^[0-9a-f]{32}$|^[0-9a-f-]{36}$/i;

/** 같은 Notion 페이지 ID인지 비교할 수 있게 대시를 빼고 소문자로 만든다. */
export const plainId = (id: string) => id.replace(/-/g, '').toLowerCase();
export const sameIds = (a: readonly string[] = [], b: readonly string[] = []) =>
  [...new Set(a.map(plainId))].sort().join() === [...new Set(b.map(plainId))].sort().join();

export class ValidationError extends Error {}

function fail(msg: string): never { throw new ValidationError(msg); }

export function parseTaskInput(raw: unknown, partial: boolean): TaskInput {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail('입력 형식이 올바르지 않습니다.');
  const r = raw as Record<string, unknown>;
  const allowed = new Set(['title', 'area', 'status', 'priority', 'important', 'projectIds', ...TEXT_FIELDS, ...DATE_FIELDS]);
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
  // 이전 체계 값(INBOX, HOLD, P0~P4)도 받아서 새 체계로 바꾼다(기존 클라이언트 하위 호환).
  if ('status' in r) {
    const s = typeof r.status === 'string' ? normalizeStatus(r.status) : null;
    if (!s) fail('상태 값이 올바르지 않습니다.');
    out.status = s;
  }
  if ('priority' in r) {
    const p = typeof r.priority === 'string' ? normalizePriority(r.priority) : null;
    if (!p) fail('우선순위 값이 올바르지 않습니다.');
    out.priority = p;
  }
  if ('important' in r) { if (typeof r.important !== 'boolean') fail('중요 표시 값이 올바르지 않습니다.'); out.important = r.important; }
  for (const k of TEXT_FIELDS) if (k in r) {
    const v = r[k];
    if (typeof v !== 'string' || v.length > MAX_TEXT) fail(`${k}: ${MAX_TEXT}자 이하의 텍스트만 허용됩니다.`);
    out[k] = v.trim();
  }
  if ('projectIds' in r) {
    const v = r.projectIds;
    if (!Array.isArray(v) || v.length > MAX_PROJECTS || !v.every((x) => typeof x === 'string' && PAGE_ID.test(x))) fail(`프로젝트는 ${MAX_PROJECTS}개까지 고를 수 있습니다.`);
    const seen = new Set<string>();
    out.projectIds = (v as string[]).filter((x) => !seen.has(plainId(x)) && !!seen.add(plainId(x)));
  }
  for (const k of DATE_FIELDS) if (k in r) {
    const v = r[k];
    if (v === null || v === '') out[k] = null;
    else if (isIsoDate(v)) out[k] = v;
    else fail(`${k}: 날짜 형식(YYYY-MM-DD)이 아닙니다.`);
  }
  return out;
}

/** 빠른 등록 기본값: 상태 '할 일', 우선순위 '보통', 중요 아님, 마감일 없음. */
export function parseCreate(raw: unknown): CreateTaskBody {
  const r = (raw ?? {}) as Record<string, unknown>;
  const key = r.key;
  if (typeof key !== 'string' || !/^[A-Za-z0-9-]{8,64}$/.test(key)) fail('요청 키가 올바르지 않습니다.');
  const { key: _k, ...rest } = r;
  const input = parseTaskInput(rest, false) as CreateTaskBody;
  return { status: 'TODO', priority: 'NORMAL', important: false, ...input, key };
}

/** 완료 근거와 변경 사유는 선택 사항이다. */
export function parsePatch(raw: unknown): PatchTaskBody {
  const r = (raw ?? {}) as Record<string, unknown>;
  if (typeof r.version !== 'string' || !r.version) fail('기대 버전이 없습니다.');
  const reasonRaw = r.reason ?? '';
  if (typeof reasonRaw !== 'string' || reasonRaw.length > MAX_TEXT) fail(`변경 사유는 ${MAX_TEXT}자 이하입니다.`);
  // 이전 클라이언트가 보내던 자리표시 문구는 사유 없음으로 본다.
  const reason = reasonRaw.trim() === '사유 미입력' ? '' : reasonRaw.trim();
  const changes = parseTaskInput(r.changes, true);
  if (!Object.keys(changes).length) fail('변경된 항목이 없습니다.');
  return { version: r.version, reason, changes };
}
