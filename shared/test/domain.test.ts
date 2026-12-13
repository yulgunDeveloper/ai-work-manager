import { describe, expect, it } from 'vitest';
import { bucketTasks, isOverdue, kstDate, parseCreate, parsePatch, type Task } from '../src/index.ts';

const task = (o: Partial<Task>): Task => ({
  id: Math.random().toString(36), ref: null, title: 't', area: '회사', status: 'TODO', priority: 'P2', important: false,
  requester: '', assignee: '', doneCriteria: '', nextAction: '', waitReason: '', calendarId: '', calSync: null,
  requestedOn: null, due: null, followUp: null, doneOn: null, projectIds: [], overdue: false, version: 'v', url: '', ...o,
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
});

describe('home buckets', () => {
  it('shows max 3 focus tasks but every P0', () => {
    const p0s = [1, 2, 3, 4].map((i) => task({ priority: 'P0', title: 'p0-' + i }));
    const b = bucketTasks([...p0s, task({ priority: 'P1' })], '2026-12-14');
    expect(b.focus).toHaveLength(4);
    expect(b.focus.every((t) => t.priority === 'P0')).toBe(true);
    const b2 = bucketTasks([task({ priority: 'P1' }), task({}), task({}), task({}), task({ status: 'INBOX' })], '2026-12-14');
    expect(b2.focus).toHaveLength(3);
    expect(b2.focus.some((t) => t.status === 'INBOX')).toBe(false);
  });
  it('separates overdue from follow-up dates and hides closed tasks', () => {
    const b = bucketTasks([
      task({ due: '2026-12-10' }), task({ status: 'WAITING', followUp: '2026-12-10' }),
      task({ status: 'DONE', due: '2026-12-01' }), task({ due: '2026-12-14' }),
    ], '2026-12-14');
    expect(b.overdue).toHaveLength(1);
    expect(b.waiting).toHaveLength(1);
    expect(b.dueToday).toHaveLength(1);
    expect(b.open).toHaveLength(3);
  });
});

describe('validation', () => {
  it('defaults new tasks to TODO / P2 and requires title + area', () => {
    expect(parseCreate({ key: 'abcdefgh-1', title: ' 제목 ', area: '회사' })).toMatchObject({ title: '제목', status: 'TODO', priority: 'P2' });
    expect(() => parseCreate({ key: 'abcdefgh-1', title: '', area: '회사' })).toThrow();
    expect(() => parseCreate({ key: 'abcdefgh-1', title: 'x' })).toThrow();
    expect(() => parseCreate({ key: 'x', title: 'x', area: '회사' })).toThrow();
    expect(() => parseCreate({ key: 'abcdefgh-1', title: 'x', area: '회사', due: '2026-02-30' })).toThrow();
    expect(() => parseCreate({ key: 'abcdefgh-1', title: 'x', area: '회사', evil: 1 })).toThrow();
  });
  it('requires a reason and expected version for edits', () => {
    expect(() => parsePatch({ version: 'v', reason: '', changes: { status: 'DONE' } })).toThrow();
    expect(() => parsePatch({ reason: 'r', changes: { status: 'DONE' } })).toThrow();
    expect(() => parsePatch({ version: 'v', reason: 'r', changes: {} })).toThrow();
    expect(parsePatch({ version: 'v', reason: '공유 완료', changes: { status: 'DONE' } }).changes.status).toBe('DONE');
  });
});
