import { describe, expect, it } from 'vitest';
import {
  applyView, countToday, formatKst, historyReason, isMajorHistory, isOverdue, kstDate, matchesView, normalizePriority, normalizeStatus,
  parseCreate, parsePatch, type Task,
} from '../src/index.ts';

const task = (o: Partial<Task>): Task => ({
  id: Math.random().toString(36), ref: null, title: 't', area: '회사', status: 'TODO', priority: 'NORMAL', important: false,
  requester: '', assignee: '', doneCriteria: '', nextAction: '', waitReason: '', calendarId: '', calSync: null,
  requestedOn: null, due: null, followUp: null, doneOn: null, createdOn: null, projectIds: [], overdue: false, rawStatus: 'TODO', rawPriority: 'P2',
  version: 'v', url: '', ...o,
});

describe('dates', () => {
  it('uses Asia/Seoul for "today"', () => {
    expect(kstDate(Date.parse('2026-12-13T14:59:59Z'))).toBe('2026-12-13');
    expect(kstDate(Date.parse('2026-12-13T15:00:00Z'))).toBe('2026-12-14');
  });
  it('date-only due stays valid until end of that KST day; no due is never overdue', () => {
    expect(isOverdue('2026-12-18', 'TODO', '2026-12-18')).toBe(false);
    expect(isOverdue('2026-12-18', 'TODO', '2026-12-19')).toBe(true);
    expect(isOverdue('2026-12-18', 'DONE', '2026-12-19')).toBe(false);
    expect(isOverdue(null, 'TODO', '2026-12-19')).toBe(false);
  });
  it('formats history timestamps in KST', () => {
    expect(formatKst('2026-12-14T15:30:00.000Z')).toBe('2026-12-15 00:30');
    expect(formatKst('2026-12-14')).toBe('2026-12-14');
  });
});

describe('DEV-04 status / priority mapping', () => {
  it('maps the 7 legacy statuses onto 5', () => {
    expect(['INBOX', 'TODO', 'IN_PROGRESS', 'WAITING', 'HOLD', 'DONE', 'CANCELLED'].map(normalizeStatus))
      .toEqual(['TODO', 'TODO', 'IN_PROGRESS', 'WAITING', 'WAITING', 'DONE', 'CANCELLED']);
    expect(normalizeStatus('???')).toBeNull();
  });
  it('maps P0~P4 onto 높음/보통/낮음', () => {
    expect(['P0', 'P1', 'P2', 'P3', 'P4'].map(normalizePriority)).toEqual(['HIGH', 'HIGH', 'NORMAL', 'LOW', 'LOW']);
  });
});

describe('DEV-06 today aggregation (KST)', () => {
  const today = '2026-12-15';
  it('includes a task whose follow-up date is today (김준현 부장님 면담)', () => {
    const t = task({ title: '복귀 개인 면담 — 김준현 부장님', followUp: '2026-12-15', status: 'TODO' });
    expect(matchesView(t, 'followUp', today)).toBe(true);
    expect(countToday([t], today)).toMatchObject({ followUp: 1, attention: 1 });
    expect(applyView([t], 'followUp', today)).toHaveLength(1);
  });
  it('includes past follow-ups, excludes future ones and closed tasks', () => {
    const tasks = [
      task({ followUp: '2026-12-10' }), task({ followUp: '2026-12-16' }),
      task({ followUp: '2026-12-15', status: 'DONE' }), task({ followUp: '2026-12-14', status: 'CANCELLED' }),
    ];
    expect(applyView(tasks, 'followUp', today)).toHaveLength(1);
  });
  it('separates due today, overdue and important; counts each task once in the total', () => {
    const both = task({ due: '2026-12-15', followUp: '2026-12-15', important: true });
    const tasks = [both, task({ due: '2026-12-01' }), task({ due: '2026-12-20' }), task({ due: '2026-12-01', status: 'DONE' })];
    expect(countToday(tasks, today)).toEqual({ dueToday: 1, followUp: 1, overdue: 1, important: 1, attention: 2 });
  });
  it('오늘 처리할 업무는 날짜로만 고른다: 마감이 남은 중요 업무는 넣지 않는다', () => {
    const later = task({ due: '2026-12-28', important: true });
    const noDate = task({ important: true });
    const dueNow = task({ due: '2026-12-15', important: true });
    expect(applyView([later, noDate, dueNow], 'attention', today)).toEqual([dueNow]);
    expect(countToday([later, noDate, dueNow], today)).toMatchObject({ important: 3, attention: 1 });
  });
  it('summary numbers equal the filtered list lengths', () => {
    const tasks = Array.from({ length: 40 }, (_, i) => task({
      due: i % 3 ? `2026-12-${String(10 + (i % 10)).padStart(2, '0')}` : null,
      followUp: i % 4 ? `2026-12-${String(12 + (i % 6)).padStart(2, '0')}` : null,
      important: i % 5 === 0, status: (['TODO', 'IN_PROGRESS', 'WAITING', 'DONE'] as const)[i % 4],
    }));
    const c = countToday(tasks, today);
    for (const v of ['dueToday', 'followUp', 'overdue', 'important', 'attention'] as const) expect(applyView(tasks, v, today)).toHaveLength(c[v]);
  });
});

describe('DEV-08 history display', () => {
  it('treats status/date/assignee/priority changes as major, wording edits as minor', () => {
    expect(isMajorHistory({ field: '상태' })).toBe(true);
    expect(isMajorHistory({ field: '확인 예정일' })).toBe(true);
    expect(isMajorHistory({ field: '업무명' })).toBe(false);
    expect(isMajorHistory({ field: '다음 행동' })).toBe(false);
  });
  it('hides the old "사유 미입력" placeholder', () => {
    expect(historyReason({ reason: '사유 미입력' })).toBe('');
    expect(historyReason({ reason: '팀장 요청' })).toBe('팀장 요청');
  });
});

describe('validation', () => {
  it('defaults new tasks to 할 일 / 보통 / 중요 아님 and requires title + area', () => {
    expect(parseCreate({ key: 'abcdefgh-1', title: ' 제목 ', area: '회사' })).toMatchObject({ title: '제목', status: 'TODO', priority: 'NORMAL', important: false });
    expect(() => parseCreate({ key: 'abcdefgh-1', title: '', area: '회사' })).toThrow();
    expect(() => parseCreate({ key: 'abcdefgh-1', title: 'x' })).toThrow();
    expect(() => parseCreate({ key: 'x', title: 'x', area: '회사' })).toThrow();
    expect(() => parseCreate({ key: 'abcdefgh-1', title: 'x', area: '회사', due: '2026-02-30' })).toThrow();
    expect(() => parseCreate({ key: 'abcdefgh-1', title: 'x', area: '회사', evil: 1 })).toThrow();
  });
  it('accepts legacy status/priority values from older clients', () => {
    expect(parseCreate({ key: 'abcdefgh-1', title: 'x', area: '회사', status: 'INBOX', priority: 'P0' })).toMatchObject({ status: 'TODO', priority: 'HIGH' });
    expect(parsePatch({ version: 'v', reason: '', changes: { status: 'HOLD' } }).changes.status).toBe('WAITING');
  });
  it('makes the reason optional including completion; requires expected version', () => {
    expect(parsePatch({ version: 'v', reason: '', changes: { status: 'DONE' } }).changes.status).toBe('DONE');
    expect(parsePatch({ version: 'v', changes: { status: 'DONE' } }).reason).toBe('');
    expect(() => parsePatch({ reason: 'r', changes: { status: 'DONE' } })).toThrow();
    expect(() => parsePatch({ version: 'v', reason: 'r', changes: {} })).toThrow();
    expect(parsePatch({ version: 'v', changes: { due: '2026-12-20' } }).reason).toBe('');
    expect(parsePatch({ version: 'v', reason: '사유 미입력', changes: { due: '2026-12-20' } }).reason).toBe('');
    expect(parsePatch({ version: 'v', reason: '공유 완료', changes: { status: 'DONE' } }).changes.status).toBe('DONE');
  });
});
