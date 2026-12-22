import type { Project, RecordItem, StructureDoc, Task } from '@awm/shared';
import { StructureSection } from './Structure.tsx';
import { go, type Route } from '../router.ts';
import { useApi, useApp } from '../state.tsx';
import { invalidatePrefix } from '../query.ts';
import { Empty, ErrorNote, PartialNote, Section, Skeleton, SourceLink, TaskCard } from '../ui.tsx';
import { IconBack } from '../icons.tsx';
import { Progress } from './Today.tsx';

export function Projects({ route }: { route: Route }) {
  const { area } = useApp();
  // All projects once (cached); the area filter is applied here.
  const all = useApi<Project[]>('projects');
  const list = { ...all, data: all.data && all.data.filter((p) => !area || p.area === area) };
  const id = route.id;
  return (
    <div className={`split${id ? ' has-detail split-full' : ''}`}>
      <div className="list-pane page">
        <header className="page-head">
          <h1 className="grow">프로젝트</h1>
        </header>
        {list.error && <ErrorNote error={list.error} onRetry={list.reload} />}
        {!list.data ? list.loading && <Skeleton rows={4} /> : list.data.length ? (
          <div className="list">
            {list.data.map((p) => (
              <button key={p.id} type="button" className={`row${p.id === id ? ' active' : ''}`} onClick={() => go(`projects/${p.id}`)}>
                <div className="row-top"><span className="row-title">{p.title}</span><span className={`meta pst pst-${p.status}`}>{p.status}</span></div>
                <Progress label={p.completion} code={p.code} />
                {p.nextGoal && <div className="row-sub">다음 목표 → {p.nextGoal}</div>}
                {p.risk && <div className="row-sub risk">위험 · {p.risk}</div>}
              </button>
            ))}
          </div>
        ) : <Empty>프로젝트가 없습니다.</Empty>}
      </div>
      {id && <div className="detail-pane"><ProjectDetail key={id} id={id} /></div>}
    </div>
  );
}

type PD = Project & { tasks: Task[]; journals: RecordItem[]; decisions: RecordItem[]; structure: StructureDoc | null; failed: string[] };

function ProjectDetail({ id }: { id: string }) {
  const q = useApi<PD>(`projects/${id}`);
  const p = q.data;
  const open = p?.tasks.filter((t) => t.status !== 'DONE' && t.status !== 'CANCELLED') ?? [];
  const failed = (k: string) => p?.failed.some((f) => f.startsWith(k));
  return (
    <article className="panel">
      <div className="panel-head">
        <button type="button" className="icon-btn back" onClick={() => go('projects')} aria-label="목록으로"><IconBack /></button>
        <div className="grow" />{p && <SourceLink href={p.url} />}
      </div>
      {q.error && <ErrorNote error={q.error} onRetry={q.reload} />}
      {!p ? q.loading && <Skeleton rows={6} /> : (
        <>
          <div className="detail-title">
            <div className="row-meta"><span className="meta">{p.status}</span>{p.area && <span className="meta">{p.area}</span>}
              {(p.start || p.end) && <span className="meta">{p.start ?? '?'} ~ {p.end ?? '?'}</span>}</div>
            <h2>{p.title}</h2>
            <Progress label={p.completion} code={p.code} />
            <p className="hint">{p.code ? '완료율은 아래 코드 구조에서 완료 파일 수 ÷ 전체 파일 수입니다. 상자를 누르면 바로 바뀝니다.' : '완료율은 완료 건수 ÷ 취소 제외 전체 건수이며 실제 공정률과 다를 수 있습니다. 코드 구조를 만들면 파일 기준으로 바뀝니다.'}</p>
          </div>
          <dl className="facts">
            {p.purpose && <div className="wide"><dt>목적</dt><dd>{p.purpose}</dd></div>}
            {p.nextGoal && <div className="wide"><dt>다음 목표</dt><dd>{p.nextGoal}</dd></div>}
            {p.risk && <div className="wide"><dt>위험요소</dt><dd>{p.risk}</dd></div>}
          </dl>
          {q.partial && <PartialNote what="관련 항목을" />}
          <StructureSection projectId={p.id} doc={p.structure} failed={failed('structure')} onSaved={() => { invalidatePrefix('home', 'projects'); q.reload(); }} />
          <Section title="진행 업무" count={failed('tasks') ? null : open.length}>
            {failed('tasks') ? <Empty>업무를 불러오지 못했습니다.</Empty> : open.length ? <div className="list">{open.map((t) => <TaskCard key={t.id} t={t} onOpen={() => go(`tasks/${t.id}`)} />)}</div> : <Empty>진행 중인 업무가 없습니다.</Empty>}
          </Section>
          <RelList title="결정" items={p.decisions} kind="decision" failed={failed('decisions')} />
          <RelList title="일지" items={p.journals.slice(0, 10)} kind="journal" failed={failed('journals')} />
        </>
      )}
    </article>
  );
}

function RelList({ title, items, kind, failed }: { title: string; items: RecordItem[]; kind: string; failed?: boolean }) {
  if (!failed && items.length === 0) return null;
  return (
    <Section title={title} count={failed ? null : items.length}>
      {failed ? <Empty>불러오지 못했습니다.</Empty> : items.length ? (
        <div className="list">{items.map((r) => (
          <button key={r.id} type="button" className="row" onClick={() => go(`records/${kind}/${r.id}`)}>
            <div className="row-top"><span className="row-title">{r.title}</span>{r.badge && <span className="meta">{r.badge}</span>}</div>
            {r.summary && <div className="row-sub clamp">{r.summary}</div>}
          </button>
        ))}</div>
      ) : null}
    </Section>
  );
}
