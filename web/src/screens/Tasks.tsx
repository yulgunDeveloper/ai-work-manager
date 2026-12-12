import { useEffect, useState } from 'react';
import { HOME_FILTERS, STATUS_LABEL, type HomeFilter, type Status, type Task } from '@awm/shared';
import { api, ApiError } from '../api.ts';
import { go, type Route } from '../router.ts';
import { useApi, useApp } from '../state.tsx';
import { Empty, ErrorNote, PartialNote, Skeleton, TaskRow } from '../ui.tsx';
import { IconClose, IconPlus } from '../icons.tsx';
import { TaskDetail } from './TaskDetail.tsx';
import { TaskForm } from './TaskForm.tsx';

const TABS: (Status | '')[] = ['', 'INBOX', 'TODO', 'IN_PROGRESS', 'WAITING', 'HOLD', 'DONE', 'CANCELLED'];
const VIEWS = Object.keys(HOME_FILTERS) as HomeFilter[];

export function Tasks({ route }: { route: Route }) {
  const { area } = useApp();
  const view = VIEWS.includes(route.query.get('view') as HomeFilter) ? (route.query.get('view') as HomeFilter) : null;
  const status = (TABS.includes(route.query.get('status') as Status) ? route.query.get('status') : '') as Status | '';
  const qs = new URLSearchParams();
  if (area) qs.set('area', area);
  if (view) qs.set('view', view); else if (status) qs.set('status', status);
  const path = `tasks?${qs}`;
  const list = useApi<Task[]>(path);
  const [more, setMore] = useState<{ items: Task[]; cursor: string | null; error: ApiError | null; loading: boolean }>({ items: [], cursor: null, error: null, loading: false });
  useEffect(() => setMore({ items: [], cursor: null, error: null, loading: false }), [path, list.fetchedAt]);
  const cursor = more.cursor ?? list.nextCursor;
  const items = [...(list.data ?? []), ...more.items];

  async function loadMore() {
    if (!cursor) return;
    setMore((m) => ({ ...m, loading: true, error: null }));
    try {
      const r = await api<Task[]>(`${path}&cursor=${encodeURIComponent(cursor)}`);
      setMore((m) => ({ items: [...m.items, ...r.data], cursor: r.nextCursor, error: null, loading: false }));
    } catch (e) { setMore((m) => ({ ...m, error: e as ApiError, loading: false })); }
  }

  const keep = (extra = '') => { const q = new URLSearchParams(route.query); return `${q.toString() ? '?' + q : ''}${extra}`; };
  const id = route.id;
  const hasDetail = !!id;

  return (
    <div className={`split${hasDetail ? ' has-detail' : ''}`}>
      <div className="list-pane page">
        <header className="page-head">
          <h1>업무</h1>
          <button type="button" className="btn btn-primary" onClick={() => go(`tasks/new${keep()}`)}><IconPlus size={18} />업무 추가</button>
        </header>
        {view ? (
          <div className="chips"><span className="chip chip-on">{HOME_FILTERS[view]}
            <button type="button" aria-label="필터 해제" onClick={() => go('tasks')}><IconClose size={14} /></button></span></div>
        ) : (
          <div className="tabs" role="tablist" aria-label="상태">
            {TABS.map((s) => (
              <button key={s || 'all'} type="button" role="tab" aria-selected={status === s} className={status === s ? 'on' : ''}
                onClick={() => go(s ? `tasks?status=${s}` : 'tasks')}>{s ? STATUS_LABEL[s] : '진행 중인 전체'}</button>
            ))}
          </div>
        )}
        {list.error && <ErrorNote error={list.error} onRetry={list.reload} />}
        {list.partial && <PartialNote what="업무를" />}
        {!list.data && list.loading ? <Skeleton rows={5} /> : list.data && (
          items.length ? (
            <div className="list">
              {items.map((t) => <TaskRow key={t.id} t={t} active={t.id === id} showArea={!area} onOpen={() => go(`tasks/${t.id}${keep()}`)} />)}
            </div>
          ) : <Empty>{view ? `${HOME_FILTERS[view]} 업무가 없습니다.` : '해당하는 업무가 없습니다.'}</Empty>
        )}
        {more.error && <ErrorNote error={more.error} onRetry={loadMore} compact />}
        {cursor && <button type="button" className="btn btn-block" onClick={loadMore} disabled={more.loading}>{more.loading ? '불러오는 중…' : '더 보기'}</button>}
      </div>
      {hasDetail && (
        <div className="detail-pane">
          {id === 'new'
            ? <TaskForm key="new" onClose={() => go(`tasks${keep()}`)} />
            : <TaskDetail key={id} id={id!} onClose={() => go(`tasks${keep()}`)} />}
        </div>
      )}
    </div>
  );
}
