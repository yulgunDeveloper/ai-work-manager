import { describe, expect, it } from 'vitest';
import { monthDays, shiftMonth, spanDays, taskSpan, timelineRows, type Task } from '../src/index.ts';

const T = '2026-12-17';
const task = (o: Partial<Task>) => ({ id: o.title ?? 'x', title: 't', status: 'TODO', requestedOn: null, createdOn: null, due: null, doneOn: null, ...o }) as Task;

describe('taskSpan', () => {
  it('finished: 요청일 ~ 완료일', () => {
    expect(taskSpan(task({ status: 'DONE', requestedOn: '2026-12-14', doneOn: '2026-12-16', due: '2026-12-20' }), T))
      .toEqual({ start: '2026-12-14', workedTo: '2026-12-16', end: '2026-12-16', startGuessed: false, done: true });
    expect(spanDays('2026-12-14', '2026-12-16')).toBe(3);
  });
  it('finished before its recorded start, or without a start: one day', () => {
    expect(taskSpan(task({ status: 'DONE', requestedOn: '2026-12-18', doneOn: '2026-12-16' }), T)).toMatchObject({ start: '2026-12-16', end: '2026-12-16' });
    expect(taskSpan(task({ status: 'DONE', doneOn: '2026-12-16' }), T)).toMatchObject({ start: '2026-12-16', end: '2026-12-16' });
  });
  it('open: worked until today, planned until the due date; overdue stops at today', () => {
    expect(taskSpan(task({ requestedOn: '2026-12-15', due: '2026-12-20' }), T)).toMatchObject({ workedTo: T, end: '2026-12-20', done: false });
    expect(taskSpan(task({ requestedOn: '2026-12-10', due: '2026-12-12' }), T)).toMatchObject({ workedTo: T, end: T });
  });
  it('not started yet, missing 요청일, cancelled', () => {
    expect(taskSpan(task({ requestedOn: '2026-12-20', due: '2026-12-22' }), T)).toMatchObject({ workedTo: null, start: '2026-12-20', end: '2026-12-22' });
    expect(taskSpan(task({ createdOn: '2026-12-13' }), T)).toMatchObject({ start: '2026-12-13', startGuessed: true });
    expect(taskSpan(task({ status: 'CANCELLED', requestedOn: '2026-12-13' }), T)).toBeNull();
  });
});

describe('months', () => {
  it('handles month length and year change', () => {
    expect(monthDays('2028-02')).toHaveLength(29);
    expect(monthDays('2026-12').at(-1)).toBe('2026-12-31');
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2027-01', -1)).toBe('2026-12');
  });
  it('keeps only tasks touching the month, earliest start first', () => {
    const list = [
      task({ title: 'b', status: 'DONE', requestedOn: '2026-12-10', doneOn: '2026-12-11' }),
      task({ title: 'a', status: 'DONE', requestedOn: '2026-11-28', doneOn: '2026-12-02' }),
      task({ title: 'old', status: 'DONE', requestedOn: '2026-11-01', doneOn: '2026-11-03' }),
    ];
    expect(timelineRows(list, '2026-12', T).map((r) => r.task.title)).toEqual(['a', 'b']);
  });
});
