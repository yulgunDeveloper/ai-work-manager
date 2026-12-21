import { greetingName } from './displayName.ts';
import {
  STATUS_LABEL, TODAY_VIEWS, applyView, byPriority, countToday, formatKoreanDate, isOpen, kstDate, type CalendarEvent, type Task, type TodayView,
} from '@awm/shared';
import { go } from '../router.ts';
import { useApi, useApp, useHome, type Loaded } from '../state.tsx';
import { Empty, ErrorNote, PartialNote, Section, Skeleton, dueLabel, followUpLabel, timeOf, safeUrl } from '../ui.tsx';
import { IconCalendar, IconExternal } from '../icons.tsx';

const TILES: { key: TodayView | 'waiting'; tone: string }[] = [
  { key: 'dueToday', tone: 'warn' }, { key: 'followUp', tone: 'info' }, { key: 'waiting', tone: '' }, { key: 'important', tone: 'accent' },
];

export function Today() {
  const { area, name: accountName, calendar } = useApp();
  const name = greetingName() || accountName;
  const home = useHome();
  const h = home.data;
  const today = kstDate();
  const cal = useApi<CalendarEvent[]>(calendar === 'on' ? `calendar?from=${today}&to=${today}` : null, { staleMs: 5 * 60_000 });
  // Filtering by area happens here on cached data: switching areas never waits for the network.
  const tasks: Task[] = h ? h.tasks.filter((t) => isOpen(t) && (!area || t.area === area)) : [];
  // Same function for the tiles and for the lists behind them (DEV-06).
  const counts = h ? countToday(tasks, today) : null;
  const attention = h ? applyView(tasks, 'attention', today) : [];
  // 앞으로 할 일: 오늘 처리할 업무를 뺀 나머지 미완료 업무, 마감이 가까운 순(마감 없는 업무는 뒤).
  const focusIds = new Set(attention.map((t) => t.id));
  const upcoming = tasks.filter((t) => !focusIds.has(t.id))
    .sort((a, b) => (a.due ?? '9999').localeCompare(b.due ?? '9999') || byPriority(a, b));
  const UPCOMING_MAX = 8;
  const projects = h ? h.projects.filter((p) => !area || p.area === area) : [];
  const openTask = (id: string) => go(`tasks/${id}`);
  const projectName = new Map((h?.projects ?? []).map((p) => [p.id, p.title]));
  const tag = (t: Task) => {
    const id = t.projectIds.find((x) => projectName.has(x));
    return id ? <span className={`proj-tag pt-${tagColor(id)}`} title={projectName.get(id)}>{projectName.get(id)}</span> : null;
  };
  const waitingCount = h ? tasks.filter(t => t.status === 'WAITING').length : undefined;

  return (
    <div className="page">
      <header className="hero">
        <p className="eyebrow">{formatKoreanDate(today)}{area ? ` · ${area}` : ''}</p>
        <h1 className="today-greeting">{name ? `${name}님, ` : ''}오늘 할 일</h1>
        <p className="hero-sub">{home.fetchedAt ? `${timeOf(home.fetchedAt)} 기준 Notion 데이터${home.refreshing ? ' · 최신 정보 확인 중…' : ''}` : home.loading ? '불러오는 중…' : '아직 불러오지 못했습니다'}</p>
      </header>

      {home.error && <ErrorNote error={home.error} onRetry={home.reload} stale={h ? timeOf(home.fetchedAt) : null} />}
      {home.partial && h && <PartialNote what={h.failed.length ? '일부 영역을' : '업무를'} />}

      <div className="tiles" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(clamp(22%, (480px - 100%) * 100, 47%), 1fr))' }} role="list" aria-label="오늘 요약">
        {TILES.map(({ key, tone }) => {
          const n = key === 'waiting' ? waitingCount : counts?.[key];
          const label = key === 'waiting' ? '회신 대기' : TODAY_VIEWS[key];
          const path = key === 'waiting' ? 'tasks?status=WAITING' : `tasks?view=${key}`;
          return (
            <button key={key} type="button" role="listitem" className={`tile ${n && tone ? 'tile-' + tone : ''}`} disabled={n === undefined}
              onClick={() => go(path)} aria-label={`${label} ${n ?? '알 수 없음'}건, 목록 보기`}>
              <span className="tile-n">{n ?? '–'}</span>
              <span className="tile-l">{label}</span>
            </button>
          );
        })}
      </div>

      <div className="grid-2">
        <div>
          {/* 제목만 한 줄씩 (자세한 내용은 누르면 업무 화면에서). */}
          <Section title="오늘 처리할 업무" id="s-focus" count={h ? attention.length : null}
            action={attention.length > 0 && <button type="button" className="link" onClick={() => go('tasks?view=attention')}>목록으로</button>}>
            {!h && home.loading ? <Skeleton rows={2} /> : h && (attention.length
              ? <ul className="mini-list">{attention.map((t) => (
                <li key={t.id}><button type="button" className={tag(t) ? 'tagged' : undefined} onClick={() => openTask(t.id)}>
                  {tag(t)}
                  <span className="mini-title">{t.important && <span className="imp-mini" aria-label="중요">★</span>}{t.title}</span>
                  {(() => { const l = dueLabel(t.due, today) ?? followUpLabel(t.followUp, today); return l && <span className={`mini-when ${l.tone}`}>{l.text}</span>; })()}
                </button></li>
              ))}</ul>
              : <Empty>오늘 마감·확인할 업무가 없습니다.</Empty>)}
          </Section>
          <Section title="앞으로 할 일" id="s-next" count={h ? upcoming.length : null}
            action={upcoming.length > UPCOMING_MAX && <button type="button" className="link" onClick={() => go('tasks')}>전체 보기</button>}>
            {!h && home.loading ? <Skeleton rows={2} /> : h && (upcoming.length
              ? <ul className="mini-list">{upcoming.slice(0, UPCOMING_MAX).map((t) => (
                <li key={t.id}><button type="button" className={tag(t) ? 'tagged' : undefined} onClick={() => openTask(t.id)}>
                  {tag(t)}
                  <span className="mini-title">{t.important && <span className="imp-mini" aria-label="중요">★</span>}{t.title}</span>
                  <span className="mini-when">{t.due ? `${md(t.due)} 마감` : t.followUp ? `${md(t.followUp)} 확인` : STATUS_LABEL[t.status]}</span>
                </button></li>
              ))}</ul>
              : <Empty>남은 업무가 없습니다.</Empty>)}
          </Section>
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
                  <Progress label={p.completion} code={p.code} />
                  {p.nextGoal && <div className="row-sub">다음 목표 → {p.nextGoal}</div>}
                </button>
              ))}</div>
            </Section>
          )}
        </div>
      </div>

    </div>
  );
}

const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;

export function Progress({ label, code }: { label: string; code?: { done: number; total: number } | null }) {
  const pct = /^(\d+)%$/.exec(label)?.[1];
  return (
    <div className="progress" aria-label={`완료율 ${label}${code ? `, 코드 기준 파일 ${code.total}개 중 ${code.done}개 완료` : ''}`}>
      <div className="bar"><span style={{ width: pct ? `${Math.min(100, +pct)}%` : 0 }} /></div>
      {code && <span className="progress-basis">코드 {code.done}/{code.total}</span>}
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

/** 프로젝트마다 늘 같은 색: id로 다섯 색 중 하나를 고른다. */
export function tagColor(id: string) {
  let n = 0;
  for (const c of id) n = (n * 31 + c.charCodeAt(0)) >>> 0;
  return n % 5;
}
