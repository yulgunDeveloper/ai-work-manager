import {
  TODAY_VIEWS, applyView, countToday, formatKoreanDate, isOpen, kstDate, type CalendarEvent, type Task, type TodayView,
} from '@awm/shared';
import { go } from '../router.ts';
import { useApi, useApp, useHome, type Loaded } from '../state.tsx';
import { Empty, ErrorNote, PartialNote, Section, Skeleton, TaskCard, timeOf, safeUrl } from '../ui.tsx';
import { IconCalendar, IconExternal } from '../icons.tsx';
import { QuickAdd } from './QuickAdd.tsx';

const TILES: { key: TodayView; tone: string }[] = [
  { key: 'dueToday', tone: 'warn' }, { key: 'followUp', tone: 'info' }, { key: 'overdue', tone: 'danger' }, { key: 'important', tone: 'accent' },
];

export function Today() {
  const { area, name, calendar } = useApp();
  const home = useHome();
  const h = home.data;
  const today = kstDate();
  const cal = useApi<CalendarEvent[]>(calendar === 'on' ? `calendar?from=${today}&to=${today}` : null, { staleMs: 5 * 60_000 });
  // Filtering by area happens here on cached data: switching areas never waits for the network.
  const tasks: Task[] = h ? h.tasks.filter((t) => isOpen(t) && (!area || t.area === area)) : [];
  // Same function for the tiles and for the lists behind them (DEV-06).
  const counts = h ? countToday(tasks, today) : null;
  const attention = h ? applyView(tasks, 'attention', today) : [];
  const shown = new Set(attention.map((t) => t.id));
  const inProgress = tasks.filter((t) => t.status === 'IN_PROGRESS' && !shown.has(t.id));
  const waiting = tasks.filter((t) => t.status === 'WAITING' && !shown.has(t.id));
  const projects = h ? h.projects.filter((p) => !area || p.area === area) : [];
  const journals = h ? h.journals.filter((j) => !area || j.area === area).slice(0, 5) : [];
  const openTask = (id: string) => go(`tasks/${id}`);
  const calCount = calendar === 'on' && cal.data && !cal.error ? cal.data.length : null;

  return (
    <div className="page">
      <header className="hero">
        <p className="eyebrow">{formatKoreanDate(today)}{area ? ` · ${area}` : ''}</p>
        <h1>{name ? `${name}님, ` : ''}오늘 할 일</h1>
        <p className="hero-sub">{home.fetchedAt ? `${timeOf(home.fetchedAt)} 기준 Notion 데이터${home.refreshing ? ' · 최신 정보 확인 중…' : ''}` : home.loading ? '불러오는 중…' : '아직 불러오지 못했습니다'}</p>
      </header>

      {home.error && <ErrorNote error={home.error} onRetry={home.reload} stale={h ? timeOf(home.fetchedAt) : null} />}
      {home.partial && h && <PartialNote what={h.failed.length ? '일부 영역을' : '업무를'} />}

      <div className="tiles" role="list" aria-label="오늘 요약">
        {TILES.map(({ key, tone }) => {
          const n = counts?.[key];
          return (
            <button key={key} type="button" role="listitem" className={`tile ${n ? 'tile-' + tone : ''}`} disabled={n === undefined}
              onClick={() => go(`tasks?view=${key}`)} aria-label={`${TODAY_VIEWS[key]} ${n ?? '알 수 없음'}건, 목록 보기`}>
              <span className="tile-n">{n ?? '–'}</span>
              <span className="tile-l">{TODAY_VIEWS[key]}</span>
            </button>
          );
        })}
        <button type="button" role="listitem" className="tile" onClick={() => document.getElementById('s-cal')?.scrollIntoView({ behavior: 'smooth' })}
          aria-label={`오늘 일정 ${calCount ?? (calendar === 'on' ? '불러오는 중' : '캘린더 미연결')}, 일정 보기`}>
          <span className="tile-n">{calCount ?? '–'}</span>
          <span className="tile-l">오늘 일정</span>
        </button>
      </div>

      <QuickAdd />

      <div className="grid-2">
        <div>
          <Section title="오늘 처리할 업무" id="s-focus" count={h ? attention.length : null}
            action={attention.length > 0 && <button type="button" className="link" onClick={() => go('tasks?view=attention')}>목록으로</button>}>
            {!h && home.loading ? <Skeleton /> : h && (attention.length
              ? <div className="list">{attention.map((t) => <TaskCard key={t.id} t={t} onOpen={() => openTask(t.id)} showArea={!area} />)}</div>
              : <Empty>오늘 마감·확인할 업무가 없습니다.</Empty>)}
          </Section>
          {inProgress.length > 0 && (
            <Section title="진행 중" id="s-prog" count={inProgress.length}>
              <div className="list">{inProgress.map((t) => <TaskCard key={t.id} t={t} onOpen={() => openTask(t.id)} showArea={!area} />)}</div>
            </Section>
          )}
          {waiting.length > 0 && (
            <Section title="대기" id="s-wait" count={waiting.length}>
              <div className="list">{waiting.map((t) => <TaskCard key={t.id} t={t} onOpen={() => openTask(t.id)} showArea={!area} />)}</div>
            </Section>
          )}
        </div>
        <div>
          <CalendarCard q={cal} />
          {/* 진행 중인 프로젝트가 없으면 영역 자체를 숨긴다 (DEV-02). */}
          {h?.failed.includes('projects') ? (
            <Section title="프로젝트" id="s-proj"><Empty>프로젝트를 불러오지 못했습니다.</Empty></Section>
          ) : projects.length > 0 && (
            <Section title="진행 중인 프로젝트" id="s-proj" action={<button type="button" className="link" onClick={() => go('projects')}>전체</button>}>
              <div className="list">{projects.slice(0, 4).map((p) => (
                <button key={p.id} type="button" className="row" onClick={() => go(`projects/${p.id}`)}>
                  <div className="row-top"><span className="row-title">{p.title}</span><span className="meta">{p.status}</span></div>
                  <Progress label={p.completion} />
                  {p.nextGoal && <div className="row-sub">다음 목표 → {p.nextGoal}</div>}
                </button>
              ))}</div>
            </Section>
          )}
          <Section title="최근 기록" id="s-jr" action={<button type="button" className="link" onClick={() => go('records/journal')}>전체</button>}>
            {h?.failed.includes('journals') ? <Empty>기록을 불러오지 못했습니다.</Empty>
              : !h ? <Skeleton rows={2} />
              : journals.length ? (
                <div className="list">{journals.map((j) => (
                  <button key={j.id} type="button" className="row" onClick={() => go(`records/${j.title.includes('회의록') ? 'meetings' : 'journal'}/${j.id}`)}>
                    <div className="row-top"><span className="row-title">{j.title}</span></div>
                    {j.summary && <div className="row-sub clamp">{j.summary}</div>}
                  </button>
                ))}</div>
              ) : <Empty>최근 기록이 없습니다.</Empty>}
          </Section>
        </div>
      </div>
    </div>
  );
}

export function Progress({ label }: { label: string }) {
  const pct = /^(\d+)%$/.exec(label)?.[1];
  return (
    <div className="progress" aria-label={`완료율 ${label}`}>
      <div className="bar"><span style={{ width: pct ? `${Math.min(100, +pct)}%` : 0 }} /></div>
      <span className="meta">{pct ? label : '완료율 미산정'}</span>
    </div>
  );
}

function CalendarCard({ q }: { q: Loaded<CalendarEvent[]> }) {
  const { calendar, connectCalendar } = useApp();
  return (
    <Section title="오늘 일정" id="s-cal">
      {calendar !== 'on' ? (
        <div className="cal-connect">
          <IconCalendar />
          <div>
            <p>{calendar === 'denied' ? '캘린더 권한이 허용되지 않았습니다. 다른 정보는 그대로 사용할 수 있습니다.' : 'Google Calendar를 읽기 전용으로 연결하면 오늘 일정이 표시됩니다.'}</p>
            <button type="button" className="btn btn-small" onClick={connectCalendar} disabled={calendar === 'connecting'}>
              {calendar === 'connecting' ? '연결 중…' : '캘린더 연결'}
            </button>
          </div>
        </div>
      ) : q.error ? <ErrorNote error={q.error} onRetry={q.reload} compact />
        : !q.data ? <Skeleton rows={2} />
        : q.data.length ? (
          <ol className="events">{q.data.map((e) => {
            const u = safeUrl(e.url);
            return (
              <li key={e.id} className={e.important ? 'ev-important' : ''}>
                <span className="ev-time">{e.allDay ? '종일' : timeOf(e.start)}</span>
                <span className="ev-title">{e.important && <span className="imp-mini" aria-label="중요">★</span>}{e.title}</span>
                {u && <a href={u} target="_blank" rel="noreferrer noopener" aria-label={`${e.title} 원본 열기`}><IconExternal size={16} /></a>}
              </li>
            );
          })}</ol>
        ) : <Empty>오늘 일정이 없습니다.</Empty>}
    </Section>
  );
}
