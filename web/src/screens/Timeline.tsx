import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { daysBetween, kstDate, monthDays, shiftMonth, spanDays, type TimelineRow } from '@awm/shared';
import { IconBack } from '../icons.tsx';

const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
const weekday = (d: string) => new Date(d + 'T00:00:00Z').getUTCDay();
export const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;

/** "12/14 ~ 12/16 · 3일" / "12/17부터 · 3일째" */
export function periodText({ task, span }: TimelineRow, today: string): string {
  if (span.done) return span.start === span.end ? `${md(span.start)} · 하루` : `${md(span.start)} ~ ${md(span.end)} · ${spanDays(span.start, span.end)}일`;
  if (!span.workedTo) return `${md(span.start)} 시작 예정`;
  const late = task.due && task.due < today ? ` · 마감 ${daysBetween(task.due, today)}일 지남` : task.due ? ` · 마감 ${md(task.due)}` : '';
  return `${md(span.start)}부터 · ${spanDays(span.start, today)}일째${late}`;
}

export function MonthNav({ month, onMonth }: { month: string; onMonth: (m: string) => void }) {
  const now = kstDate().slice(0, 7);
  return (
    <div className="tl-nav">
      <button type="button" className="icon-btn" aria-label="이전 달" onClick={() => onMonth(shiftMonth(month, -1))}><IconBack /></button>
      <h2 aria-live="polite">{Number(month.slice(0, 4))}년 {Number(month.slice(5))}월</h2>
      <button type="button" className="icon-btn tl-next" aria-label="다음 달" onClick={() => onMonth(shiftMonth(month, 1))}><IconBack /></button>
      {month !== now && <button type="button" className="btn btn-small" onClick={() => onMonth(now)}>이번 달</button>}
    </div>
  );
}

export interface GridRow {
  id: string; title: ReactNode; sub: string; tooltip: string;
  /** 막대 시작·끝(달 밖이면 잘라서 그린다). */
  start: string; end: string;
  /** 막대 전체(달 밖 포함) 중 진하게 칠할 비율 0~1 (진행한 기간 또는 완료율). */
  fill: number;
  /** 막대 색 이름: st-todo · st-in_progress · st-waiting · st-done · proj */
  tone: string;
  active?: boolean;
  onOpen: () => void;
}

/** 한 달짜리 막대 표: 가로축은 날짜, 행마다 막대 하나. 좁은 화면에서는 옆으로 밀고, 오늘이 보이게 연다. */
export function MonthGrid({ month, rows, corner, label }: { month: string; rows: GridRow[]; corner: string; label: string }) {
  const today = kstDate();
  const days = monthDays(month);
  const first = days[0], last = days[days.length - 1];
  const col = (d: string) => Number(d.slice(8, 10));
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = scroller.current;
    const cell = el?.querySelector<HTMLElement>('.tl-day.today');
    const head = el?.querySelector<HTMLElement>('.tl-corner');
    if (!el || !head) return;
    el.scrollLeft = cell ? cell.offsetLeft - head.offsetWidth - (el.clientWidth - head.offsetWidth) / 2 : 0;
  }, [month, rows.length]);
  return (
    <div className="tl" ref={scroller} tabIndex={0} role="region" aria-label={label} style={{ '--days': days.length } as CSSProperties}>
      <div className="tl-head" aria-hidden="true">
        <span className="tl-corner">{corner}</span>
        {days.map((d) => (
          <span key={d} className={`tl-day${weekday(d) % 6 === 0 ? ' off' : ''}${d === today ? ' today' : ''}`}><b>{col(d)}</b>{WEEK[weekday(d)]}</span>
        ))}
      </div>
      {rows.map((r) => {
        const from = r.start < first ? first : r.start;
        const end = r.end > last ? last : r.end;
        // 칠한 비율은 막대 전체 기준: 달 밖에서 이미 칠해진 날을 빼고 이번 달 부분만 그린다.
        const filledDays = r.fill * spanDays(r.start, r.end);
        const before = r.start < first ? daysBetween(r.start, first) : 0;
        const fill = Math.max(0, Math.min(1, (filledDays - before) / spanDays(from, end)));
        const cls = ['tl-bar', r.tone, r.start < first && 'cut-l', r.end > last && 'cut-r'].filter(Boolean).join(' ');
        return (
          <button key={r.id} type="button" className={`tl-row${r.active ? ' active' : ''}`} onClick={r.onOpen} aria-current={r.active || undefined} title={r.tooltip}>
            <span className="tl-label"><span className="tl-title">{r.title}</span><span className="tl-sub">{r.sub}</span></span>
            {days.map((d) => <span key={d} aria-hidden="true" className={`tl-cell${weekday(d) % 6 === 0 ? ' off' : ''}${d === today ? ' today' : ''}`} style={{ gridColumn: col(d) + 1 }} />)}
            <span className={cls} aria-hidden="true" style={{ gridColumn: `${col(from) + 1} / span ${spanDays(from, end)}` }}>
              {fill > 0 && <span className="tl-solid" style={{ width: `${fill * 100}%` }} />}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** 업무 행: 진하게 칠하는 부분은 실제로 진행한 날(오늘 또는 완료일)까지. */
export function taskGridRow(row: TimelineRow, today: string, onOpen: () => void, active?: boolean): GridRow {
  const { task: t, span } = row;
  const text = periodText(row, today);
  return {
    id: t.id, start: span.start, end: span.end, tone: `st-${t.status.toLowerCase()}`, active, onOpen,
    fill: span.workedTo ? spanDays(span.start, span.workedTo) / spanDays(span.start, span.end) : 0,
    title: <>{t.important && <span className="imp-mini" aria-label="중요">★</span>}{t.title}</>,
    sub: text,
    tooltip: `${t.title}\n${text}${span.startGuessed ? '\n요청일이 없어 등록일을 시작일로 표시' : ''}`,
  };
}
