import {
  STATUS_LABEL, daysBetween, isMonth, isOpen, kstDate, monthDays, spanDays, timelineRows, type Project, type Task,
} from '@awm/shared';
import { go, type Route } from '../router.ts';
import { useApi, useApp, useHome } from '../state.tsx';
import { Empty, ErrorNote, PartialNote, Section, Skeleton } from '../ui.tsx';
import { TaskDetail } from './TaskDetail.tsx';
import { MonthGrid, MonthNav, md, taskGridRow, type GridRow } from './Timeline.tsx';

const pctOf = (label: string) => { const m = /^(\d+)%$/.exec(label); return m ? Math.min(100, +m[1]) : null; };

/** 프로젝트 행: 시작~종료 예정일, 진하게 칠하는 비율은 완료율. */
function projectRow(p: Project, today: string): GridRow | null {
  if (!p.start && !p.end) return null;
  const start = p.start ?? p.end!;
  const end = p.end ?? (start > today ? start : today);
  const pct = pctOf(p.completion);
  const left = p.end ? daysBetween(today, p.end) : null;
  const due = left == null ? '종료일 미정' : left < 0 ? `종료 예정 ${-left}일 지남` : left === 0 ? '오늘 종료 예정' : `D-${left}`;
  const sub = `${md(start)} ~ ${p.end ? md(p.end) : '미정'} · ${pct == null ? '완료율 미산정' : `완료 ${pct}%${p.code ? '(코드 기준)' : ''}`} · ${due}`;
  return {
    id: p.id, start, end: end < start ? start : end, fill: (pct ?? 0) / 100, tone: left != null && left < 0 ? 'proj late' : 'proj',
    title: p.title, sub, tooltip: `${p.title}\n${sub}`, onOpen: () => go(`projects/${p.id}`),
  };
}

/** 월간 업무 기록: 이번 달 완료 현황 · 프로젝트 기한 · 업무 기간. */
export function Month({ route }: { route: Route }) {
  const { area } = useApp();
  const today = kstDate();
  const q = route.query.get('month');
  const month = isMonth(q) ? q : today.slice(0, 7);
  const home = useHome();
  const done = useApi<Task[]>(`tasks/timeline?month=${month}`);
  const id = route.id;
  const qs = month === today.slice(0, 7) ? '' : `?month=${month}`;
  const days = monthDays(month);
  const first = days[0], last = days[days.length - 1];

  const rows = home.data && done.data
    ? timelineRows([...home.data.tasks.filter(isOpen), ...done.data].filter((t) => !area || t.area === area), month, today) : null;
  const finished = rows?.filter((r) => r.span.done) ?? [];
  const open = rows?.filter((r) => !r.span.done) ?? [];
  const rate = rows && rows.length ? Math.round((finished.length / rows.length) * 100) : null;
  const avg = finished.length ? Math.round(finished.reduce((n, r) => n + spanDays(r.span.start, r.span.end), 0) / finished.length) : null;

  const projects = home.data ? home.data.projects.filter((p) => !area || p.area === area) : [];
  const projRows = projects.map((p) => projectRow(p, today)).filter((r): r is GridRow => !!r && r.start <= last && r.end >= first)
    .sort((a, b) => a.end.localeCompare(b.end));
  const undated = projects.filter((p) => !p.start && !p.end);

  const stats = [
    { n: rows ? finished.length : null, l: '완료한 업무', tone: 'ok' },
    { n: rows ? open.length : null, l: '진행·남은 업무', tone: '' },
    { n: rate, l: '완료율', unit: '%', tone: 'info' },
    { n: avg, l: '평균 걸린 날', unit: '일', tone: '' },
  ];

  return (
    <div className={`split split-wide${id ? ' has-detail' : ''}`}>
      <div className="list-pane page">
        <header className="page-head"><h1>월간 업무 기록</h1></header>
        <MonthNav month={month} onMonth={(m) => go(m === today.slice(0, 7) ? 'month' : `month?month=${m}`)} />
        {home.error && <ErrorNote error={home.error} onRetry={home.reload} />}
        {done.error && <ErrorNote error={done.error} onRetry={done.reload} />}
        {(home.partial || done.partial) && <PartialNote what="업무를" />}

        <div className="tiles month-stats" role="list" aria-label="이 달 요약">
          {stats.map((s) => (
            <div key={s.l} role="listitem" className={`tile stat${s.n && s.tone ? ' tile-' + s.tone : ''}`}>
              <span className="tile-n">{s.n ?? '–'}{s.n != null && s.unit && <small>{s.unit}</small>}</span>
              <span className="tile-l">{s.l}</span>
            </div>
          ))}
        </div>

        <Section title="프로젝트 기한" id="s-mproj" count={home.data ? projRows.length : null}
          action={<button type="button" className="link" onClick={() => go('projects')}>전체 프로젝트</button>}>
          {!home.data ? home.loading && <Skeleton rows={2} />
            : home.data.failed.includes('projects') ? <Empty>프로젝트를 불러오지 못했습니다.</Empty>
            : projRows.length ? <MonthGrid month={month} rows={projRows} corner="프로젝트" label="프로젝트 기한" />
            : <Empty>이 달에 걸친 진행 중 프로젝트가 없습니다.</Empty>}
          {undated.length > 0 && <p className="hint">기간이 없는 프로젝트: {undated.map((p) => p.title).join(', ')}</p>}
        </Section>

        <Section title="업무 기간" id="s-mtask" count={rows ? rows.length : null}>
          {!rows ? (home.loading || done.loading) && <Skeleton rows={5} />
            : rows.length ? <MonthGrid month={month} corner="업무" label="월간 업무 기간"
              rows={rows.map((r) => taskGridRow(r, today, () => go(`month/${r.task.id}${qs}`), r.task.id === id))} />
            : <Empty>이 달에 진행한 업무가 없습니다.</Empty>}
        </Section>
        <ul className="tl-legend" aria-label="막대 색 안내">
          {(['TODO', 'IN_PROGRESS', 'WAITING', 'DONE'] as const).map((s) => <li key={s}><i className={`tl-bar st-${s.toLowerCase()}`}><i className="tl-solid" /></i>{STATUS_LABEL[s]}</li>)}
          <li><i className="tl-bar st-todo" />마감까지 남은 기간</li>
          <li><i className="tl-bar proj"><i className="tl-solid" style={{ width: '40%' }} /></i>프로젝트 (진한 부분 = 완료율)</li>
        </ul>
        <p className="hint">업무 시작일은 요청일 기준이며, 요청일이 없으면 등록한 날입니다. 취소한 업무와 종료한 프로젝트는 나오지 않습니다.</p>
      </div>
      {id && (
        <div className="detail-pane"><TaskDetail key={id} id={id} onClose={() => go(`month${qs}`)} /></div>
      )}
    </div>
  );
}
