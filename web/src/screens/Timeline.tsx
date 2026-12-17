import { useEffect, useRef, type CSSProperties } from 'react';
import {
  STATUS_LABEL, daysBetween, isMonth, isOpen, kstDate, monthDays, shiftMonth, spanDays, timelineRows, type Task, type TimelineRow,
} from '@awm/shared';
import { go, type Route } from '../router.ts';
import { useApi, useApp, useHome } from '../state.tsx';
import { Empty, ErrorNote, PartialNote, Skeleton } from '../ui.tsx';
import { IconBack } from '../icons.tsx';

const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
const weekday = (d: string) => new Date(d + 'T00:00:00Z').getUTCDay();
const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;

/** "12/14 ~ 12/16 · 3일" / "12/17부터 · 3일째" */
function periodText({ task, span }: TimelineRow, today: string): string {
  if (span.done) return span.start === span.end ? `${md(span.start)} · 하루` : `${md(span.start)} ~ ${md(span.end)} · ${spanDays(span.start, span.end)}일`;
  if (!span.workedTo) return `${md(span.start)} 시작 예정`;
  const late = task.due && task.due < today ? ` · 마감 ${daysBetween(task.due, today)}일 지남` : task.due ? ` · 마감 ${md(task.due)}` : '';
  return `${md(span.start)}부터 · ${spanDays(span.start, today)}일째${late}`;
}

/** 업무 월간 보기: 가로축은 한 달의 날짜, 업무마다 시작일부터 끝난 날까지 막대 하나. */
export function Timeline({ route, activeId }: { route: Route; activeId?: string }) {
  const { area } = useApp();
  const today = kstDate();
  const q = route.query.get('month');
  const month = isMonth(q) ? q : today.slice(0, 7);
  const home = useHome();
  const done = useApi<Task[]>(`tasks/timeline?month=${month}`);
  const days = monthDays(month);
  const scroller = useRef<HTMLDivElement>(null);

  const rows = home.data && done.data
    ? timelineRows([...home.data.tasks.filter(isOpen), ...done.data].filter((t) => !area || t.area === area), month, today) : null;
  const ready = !!rows;

  // Narrow screens scroll sideways: start with today in view.
  useEffect(() => {
    const el = scroller.current;
    const cell = el?.querySelector<HTMLElement>('.tl-day.today');
    const label = el?.querySelector<HTMLElement>('.tl-corner');
    if (!el || !label) return;
    el.scrollLeft = cell ? cell.offsetLeft - label.offsetWidth - (el.clientWidth - label.offsetWidth) / 2 : 0;
  }, [month, ready]);

  const open = (id: string) => go(`tasks/${id}?${route.query}`);
  const to = (m: string) => go(m === today.slice(0, 7) ? 'tasks?layout=month' : `tasks?layout=month&month=${m}`);
  const col = (d: string) => Number(d.slice(8, 10));
  const first = days[0], last = days[days.length - 1];

  return (
    <>
      <div className="tl-nav">
        <button type="button" className="icon-btn" aria-label="이전 달" onClick={() => to(shiftMonth(month, -1))}><IconBack /></button>
        <h2 aria-live="polite">{Number(month.slice(0, 4))}년 {Number(month.slice(5))}월</h2>
        <button type="button" className="icon-btn tl-next" aria-label="다음 달" onClick={() => to(shiftMonth(month, 1))}><IconBack /></button>
        {month !== today.slice(0, 7) && <button type="button" className="btn btn-small" onClick={() => to(today.slice(0, 7))}>이번 달</button>}
      </div>
      {home.error && <ErrorNote error={home.error} onRetry={home.reload} />}
      {done.error && <ErrorNote error={done.error} onRetry={done.reload} />}
      {(home.partial || done.partial) && <PartialNote what="업무를" />}
      {!rows ? (home.loading || done.loading) && <Skeleton rows={5} /> : !rows.length ? <Empty>이 달에 진행한 업무가 없습니다.</Empty> : (
        <>
          <div className="tl" ref={scroller} tabIndex={0} role="region" aria-label="월간 업무 기간" style={{ '--days': days.length } as CSSProperties}>
            <div className="tl-head" aria-hidden="true">
              <span className="tl-corner">업무</span>
              {days.map((d) => (
                <span key={d} className={`tl-day${weekday(d) % 6 === 0 ? ' off' : ''}${d === today ? ' today' : ''}`}><b>{col(d)}</b>{WEEK[weekday(d)]}</span>
              ))}
            </div>
            {rows.map((row) => {
              const { task: t, span } = row;
              const from = span.start < first ? first : span.start;
              const end = span.end > last ? last : span.end;
              const worked = span.workedTo && span.workedTo >= first ? (span.workedTo > last ? last : span.workedTo) : null;
              const total = spanDays(from, end);
              const solid = worked ? spanDays(from, worked) : 0;
              const text = periodText(row, today);
              const cls = ['tl-bar', `st-${t.status.toLowerCase()}`, span.start < first && 'cut-l', span.end > last && 'cut-r'].filter(Boolean).join(' ');
              return (
                <button key={t.id} type="button" className={`tl-row${t.id === activeId ? ' active' : ''}`} onClick={() => open(t.id)}
                  aria-current={t.id === activeId || undefined} title={`${t.title}\n${text}${span.startGuessed ? '\n요청일이 없어 등록일을 시작일로 표시' : ''}`}>
                  <span className="tl-label">
                    <span className="tl-title">{t.important && <span className="imp-mini" aria-label="중요">★</span>}{t.title}</span>
                    <span className="tl-sub"><span className="sr-only">{STATUS_LABEL[t.status]} </span>{text}</span>
                  </span>
                  {days.map((d) => <span key={d} aria-hidden="true" className={`tl-cell${weekday(d) % 6 === 0 ? ' off' : ''}${d === today ? ' today' : ''}`} style={{ gridColumn: col(d) + 1 }} />)}
                  <span className={cls} aria-hidden="true" style={{ gridColumn: `${col(from) + 1} / span ${total}` }}>
                    {solid > 0 && <span className="tl-solid" style={{ width: `${(solid / total) * 100}%` }} />}
                  </span>
                </button>
              );
            })}
          </div>
          <ul className="tl-legend" aria-label="막대 색 안내">
            {(['TODO', 'IN_PROGRESS', 'WAITING', 'DONE'] as const).map((s) => <li key={s}><i className={`tl-bar st-${s.toLowerCase()}`}><i className="tl-solid" /></i>{STATUS_LABEL[s]}</li>)}
            <li><i className="tl-bar st-todo" />마감까지 남은 기간</li>
          </ul>
          <p className="hint">시작일은 요청일 기준이며, 요청일이 없으면 등록한 날입니다. 취소한 업무는 나오지 않습니다.</p>
        </>
      )}
    </>
  );
}
