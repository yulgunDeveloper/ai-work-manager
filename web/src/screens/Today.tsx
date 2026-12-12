import { HOME_FILTERS, formatKoreanDate, kstDate, type CalendarEvent, type HomeData, type HomeFilter } from '@awm/shared';
import { go } from '../router.ts';
import { useApi, useApp } from '../state.tsx';
import { Empty, ErrorNote, PartialNote, Section, Skeleton, TaskRow, timeOf, safeUrl } from '../ui.tsx';
import { IconCalendar, IconExternal } from '../icons.tsx';

const TILES: { key: HomeFilter; tone: string }[] = [
  { key: 'urgent', tone: 'danger' }, { key: 'dueToday', tone: 'warn' }, { key: 'waiting', tone: 'info' }, { key: 'overdue', tone: 'danger' },
];

export function Today() {
  const { area, name } = useApp();
  const home = useApi<HomeData>(`home${area ? `?area=${encodeURIComponent(area)}` : ''}`);
  const h = home.data;
  const today = kstDate();
  const openTask = (id: string) => go(`tasks/${id}`);
  // Each task appears once on this screen: in the first section that claims it.
  const seen = new Set(h?.focus.map((t) => t.id));
  const fresh = (list: HomeData['focus']) => list.filter((t) => !seen.has(t.id) && (seen.add(t.id), true));
  const important = h ? fresh(h.important) : [];
  const inProgress = h ? fresh(h.inProgress) : [];
  const waiting = h ? fresh(h.waiting) : [];

  return (
    <div className="page">
      <header className="hero">
        <p className="eyebrow">{formatKoreanDate(today)}{area ? ` · ${area}` : ''}</p>
        <h1>{name ? `${name}님, ` : ''}오늘 할 일</h1>
        <p className="hero-sub">{home.fetchedAt ? `${timeOf(home.fetchedAt)} 기준 Notion 데이터` : home.loading ? '불러오는 중…' : '아직 불러오지 못했습니다'}</p>
      </header>

      {home.error && <ErrorNote error={home.error} onRetry={home.reload} />}
      {home.partial && h && <PartialNote what={h.failed.length ? '일부 영역을' : '업무를'} />}

      <div className="tiles" role="list">
        {TILES.map(({ key, tone }) => {
          const n = home.error ? undefined : h?.counts[key]; // a failed refresh never shows stale or zero counts
          return (
            <button key={key} type="button" role="listitem" className={`tile ${n ? 'tile-' + tone : ''}`} disabled={n === undefined}
              onClick={() => go(`tasks?view=${key}`)} aria-label={`${HOME_FILTERS[key]} ${n ?? '알 수 없음'}건, 목록 보기`}>
              <span className="tile-n">{n ?? '–'}</span>
              <span className="tile-l">{HOME_FILTERS[key]}</span>
            </button>
          );
        })}
      </div>

      <div className="grid-2">
        <div>
          <Section title="핵심 업무" id="s-focus" count={h?.focus.length}>
            {!h && home.loading ? <Skeleton /> : h && (h.focus.length ? <div className="list">{h.focus.map((t) => <TaskRow key={t.id} t={t} onOpen={() => openTask(t.id)} showArea={!area} />)}</div>
              : <Empty>지금 처리할 핵심 업무가 없습니다.</Empty>)}
          </Section>
          {important.length > 0 && (
            <Section title="중요사항" id="s-imp" count={important.length}>
              <div className="list">{important.map((t) => <TaskRow key={t.id} t={t} onOpen={() => openTask(t.id)} showArea={!area} />)}</div>
            </Section>
          )}
          {inProgress.length > 0 && (
            <Section title="진행 중" id="s-prog" count={inProgress.length}>
              <div className="list">{inProgress.map((t) => <TaskRow key={t.id} t={t} onOpen={() => openTask(t.id)} showArea={!area} />)}</div>
            </Section>
          )}
          {waiting.length > 0 && (
            <Section title="회신 대기" id="s-wait" count={waiting.length}>
              <div className="list">{waiting.map((t) => <TaskRow key={t.id} t={t} onOpen={() => openTask(t.id)} showArea={!area} />)}</div>
            </Section>
          )}
        </div>
        <div>
          <CalendarCard today={today} />
          <Section title="프로젝트" id="s-proj" action={<button type="button" className="link" onClick={() => go('projects')}>전체</button>}>
            {h?.failed.includes('projects') ? <Empty>프로젝트를 불러오지 못했습니다.</Empty>
              : !h ? <Skeleton rows={2} />
              : h.projects.length ? (
                <div className="list">{h.projects.slice(0, 4).map((p) => (
                  <button key={p.id} type="button" className="row" onClick={() => go(`projects/${p.id}`)}>
                    <div className="row-top"><span className="row-title">{p.title}</span><span className="meta">{p.status}</span></div>
                    <Progress label={p.completion} />
                    {p.nextGoal && <div className="row-sub">다음 목표 → {p.nextGoal}</div>}
                  </button>
                ))}</div>
              ) : <Empty>진행 중인 프로젝트가 없습니다.</Empty>}
          </Section>
          <Section title="최근 일지" id="s-jr" action={<button type="button" className="link" onClick={() => go('records/journal')}>전체</button>}>
            {h?.failed.includes('journals') ? <Empty>일지를 불러오지 못했습니다.</Empty>
              : !h ? <Skeleton rows={2} />
              : h.journals.length ? (
                <div className="list">{h.journals.map((j) => (
                  <button key={j.id} type="button" className="row" onClick={() => go(`records/journal/${j.id}`)}>
                    <div className="row-top"><span className="row-title">{j.title}</span></div>
                    {j.summary && <div className="row-sub clamp">{j.summary}</div>}
                  </button>
                ))}</div>
              ) : <Empty>최근 일지가 없습니다.</Empty>}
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

function CalendarCard({ today }: { today: string }) {
  const { calendar, connectCalendar } = useApp();
  const ev = useApi<CalendarEvent[]>(calendar === 'on' ? `calendar?from=${today}&to=${today}` : null, 'calendar');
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
      ) : ev.error ? <ErrorNote error={ev.error} onRetry={ev.reload} compact />
        : !ev.data ? <Skeleton rows={2} />
        : ev.data.length ? (
          <ol className="events">{ev.data.map((e) => {
            const u = safeUrl(e.url);
            return (
              <li key={e.id} className={e.important ? 'ev-important' : ''}>
                <span className="ev-time">{e.allDay ? '종일' : timeOf(e.start)}</span>
                <span className="ev-title">{e.title}{e.important && <span className="sr-only"> (중요)</span>}</span>
                {u && <a href={u} target="_blank" rel="noreferrer noopener" aria-label={`${e.title} 원본 열기`}><IconExternal size={16} /></a>}
              </li>
            );
          })}</ol>
        ) : <Empty>오늘 일정이 없습니다.</Empty>}
    </Section>
  );
}
