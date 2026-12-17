import { useState } from 'react';
import {
  LEGACY_VIEWS, STATUS_LABEL, TASK_VIEWS, applyView, byPriority, countByStatus, isOpen, kstDate, normalizeStatus,
  type Status, type Task, type TaskView,
} from '@awm/shared';
import { api, ApiError } from '../api.ts';
import { go, type Route } from '../router.ts';
import { useApi, useApp, useHome } from '../state.tsx';
import { Empty, ErrorNote, PartialNote, Skeleton, TaskCard } from '../ui.tsx';
import { IconClose, IconPlus } from '../icons.tsx';
import { TaskDetail } from './TaskDetail.tsx';
import { QuickAdd } from './QuickAdd.tsx';
import { Timeline } from './Timeline.tsx';

/** 상태 필터 (DEV-03): 미완료 · 전체 · 5개 상태. Wraps onto new lines instead of scrolling sideways. */
type Filter = 'open' | 'all' | Status;
const FILTERS: Filter[] = ['open', 'all', 'TODO', 'IN_PROGRESS', 'WAITING', 'DONE', 'CANCELLED'];
const FILTER_LABEL = (f: Filter) => (f === 'open' ? '미완료' : f === 'all' ? '전체' : STATUS_LABEL[f]);

function parseFilter(q: URLSearchParams): { filter: Filter; view: TaskView | null } {
  let view = q.get('view');
  let status = q.get('status');
  const legacy = view ? LEGACY_VIEWS[view] : undefined; // old bookmarks: ?view=urgent|waiting
  if (legacy) { if (typeof legacy === 'string') view = legacy; else { view = null; status = legacy.status; } }
  if (view && view in TASK_VIEWS) return { filter: 'open', view: view as TaskView };
  if (status === 'all' || status === 'open') return { filter: status, view: null };
  const s = status ? normalizeStatus(status) : null; // INBOX/HOLD → 할 일/대기
  return { filter: s ?? 'open', view: null };
}

export function Tasks({ route }: { route: Route }) {
  const { area } = useApp();
  const { filter, view } = parseFilter(route.query);
  const monthly = route.query.get('layout') === 'month';
  const today = kstDate();
  const home = useHome();
  const open = home.data ? home.data.tasks.filter((t) => isOpen(t) && (!area || t.area === area)) : null;
  const areaQs = area ? `&area=${encodeURIComponent(area)}` : '';
  const closedStatus = filter === 'DONE' || filter === 'CANCELLED' ? filter : filter === 'all' ? 'closed' : null;
  const closed = useApi<Task[]>(closedStatus && !monthly ? `tasks?status=${closedStatus}${areaQs}` : null);
  const counts = useApi<{ counts: Record<string, number>; byArea: Record<string, Record<string, number>> }>('tasks/counts', { staleMs: 5 * 60_000 });
  const [more, setMore] = useState<{ key: string; items: Task[]; cursor: string | null; error: ApiError | null; loading: boolean }>({ key: '', items: [], cursor: null, error: null, loading: false });
  const listKey = `${closedStatus}|${area}|${closed.fetchedAt}`;
  const extra = more.key === listKey ? more : { key: listKey, items: [], cursor: null, error: null, loading: false };
  const cursor = extra.cursor ?? closed.nextCursor;

  async function loadMore() {
    if (!cursor || !closedStatus) return;
    setMore({ ...extra, loading: true, error: null });
    try {
      const r = await api<Task[]>(`tasks?status=${closedStatus}${areaQs}&cursor=${encodeURIComponent(cursor)}`);
      setMore({ key: listKey, items: [...extra.items, ...r.data], cursor: r.nextCursor, error: null, loading: false });
    } catch (e) { setMore({ ...extra, error: e as ApiError, loading: false }); }
  }

  // Counts per filter.
  const openBy = open ? countByStatus(open) : null;
  const closedBy = counts.data ? (area ? counts.data.byArea[area] ?? { DONE: 0, CANCELLED: 0 } : counts.data.counts) : null;
  const countOf = (f: Filter): number | null => {
    if (f === 'open') return open ? open.length : null;
    if (f === 'DONE' || f === 'CANCELLED') return closedBy ? closedBy[f] ?? 0 : null;
    if (f === 'all') return open && closedBy ? open.length + (closedBy.DONE ?? 0) + (closedBy.CANCELLED ?? 0) : null;
    return openBy ? openBy[f] ?? 0 : null;
  };

  let items: Task[] | null;
  if (view) items = open && applyView(open, view, today);
  else if (filter === 'open') items = open && [...open].sort(byPriority);
  else if (filter === 'DONE' || filter === 'CANCELLED') items = closed.data && [...closed.data, ...extra.items];
  else if (filter === 'all') items = open && closed.data ? [...[...open].sort(byPriority), ...closed.data, ...extra.items] : null;
  else items = open && open.filter((t) => t.status === filter).sort(byPriority);
  const source = closedStatus ? closed : home;
  const loading = !items && (source.loading || home.loading);

  const keep = () => { const q = new URLSearchParams(route.query); return q.toString() ? '?' + q : ''; };
  const id = route.id;

  return (
    <div className={`split${monthly ? ' split-wide' : ''}${id ? ' has-detail' : ''}`}>
      <div className="list-pane page">
        <header className="page-head">
          <h1>업무</h1>
          <button type="button" className="btn" onClick={() => go(`tasks/new${keep()}`)}><IconPlus size={18} />상세 등록</button>
        </header>
        <div className="seg" role="group" aria-label="보기 방식">
          <button type="button" aria-pressed={!monthly} onClick={() => go('tasks')}>목록</button>
          <button type="button" aria-pressed={monthly} onClick={() => go('tasks?layout=month')}>월간</button>
        </div>
        {monthly ? <Timeline route={route} activeId={id} /> : <>
        {view ? (
          <div className="chips"><span className="chip chip-on">{TASK_VIEWS[view]} {items ? items.length : ''}건
            <button type="button" aria-label="보기 해제" onClick={() => go('tasks')}><IconClose size={14} /></button></span></div>
        ) : (
          <div className="filters" role="group" aria-label="상태 필터">
            {FILTERS.map((f) => {
              const n = countOf(f);
              const on = filter === f;
              return (
                <button key={f} type="button" aria-pressed={on} className={`filter${on ? ' on' : ''}`}
                  onClick={() => go(f === 'open' ? 'tasks' : `tasks?status=${f}`)}>
                  {on && <span aria-hidden="true">✓ </span>}{FILTER_LABEL(f)}{n != null && <span className="filter-n">{n}</span>}
                </button>
              );
            })}
          </div>
        )}
        {home.error && !closedStatus && <ErrorNote error={home.error} onRetry={home.reload} stale={home.data ? home.fetchedAt?.slice(11, 16) : null} />}
        {closed.error && closedStatus && <ErrorNote error={closed.error} onRetry={closed.reload} />}
        {home.partial && <PartialNote what="업무를" />}
        {loading ? <Skeleton rows={5} /> : items && (
          items.length ? (
            <div className="list">
              {items.map((t) => <TaskCard key={t.id} t={t} active={t.id === id} showArea={!area} onOpen={() => go(`tasks/${t.id}${keep()}`)} />)}
            </div>
          ) : <Empty>{view ? `${TASK_VIEWS[view]} 업무가 없습니다.` : `${FILTER_LABEL(filter)} 업무가 없습니다.`}</Empty>
        )}
        {extra.error && <ErrorNote error={extra.error} onRetry={loadMore} compact />}
        {closedStatus && cursor && <button type="button" className="btn btn-block" onClick={loadMore} disabled={extra.loading}>{extra.loading ? '불러오는 중…' : '더 보기'}</button>}
        </>}
      </div>
      {id && (
        <div className="detail-pane">
          {id === 'new'
            ? <QuickAdd key="new" variant="panel" startDetailed onClose={() => go(`tasks${keep()}`)} onCreated={(t) => go(`tasks/${t.id}${keep()}`, true)} />
            : <TaskDetail key={id} id={id} onClose={() => go(`tasks${keep()}`)} />}
        </div>
      )}
    </div>
  );
}
