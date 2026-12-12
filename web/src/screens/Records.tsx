import { useEffect, useState, type FormEvent } from 'react';
import { RECORD_KINDS, RECORD_LABEL, type RecordItem, type RecordKind } from '@awm/shared';
import { api, ApiError } from '../api.ts';
import { go, type Route } from '../router.ts';
import { useApi, useApp } from '../state.tsx';
import { Empty, ErrorNote, Skeleton, SourceLink } from '../ui.tsx';
import { IconBack, IconSearch } from '../icons.tsx';

interface Filters { q: string; from: string; to: string }

export function Records({ route }: { route: Route }) {
  const { area, tick } = useApp();
  const kind = (RECORD_KINDS.includes(route.sub as RecordKind) ? route.sub : 'journal') as RecordKind;
  // Search terms stay in memory, never in the URL.
  const [draft, setDraft] = useState<Filters>({ q: '', from: '', to: '' });
  const [applied, setApplied] = useState<Filters>(draft);
  const [st, setSt] = useState<{ items: RecordItem[]; cursor: string | null; error: ApiError | null; loading: boolean }>({ items: [], cursor: null, error: null, loading: true });

  async function load(cursor: string | null) {
    setSt((s) => ({ ...s, loading: true, error: null, ...(cursor ? {} : { items: [] }) }));
    try {
      const r = await api<RecordItem[]>('records/search', { method: 'POST', resource: 'records', body: { kind, area: area || undefined, ...applied, q: applied.q || undefined, from: applied.from || undefined, to: applied.to || undefined, cursor } });
      setSt((s) => ({ items: cursor ? [...s.items, ...r.data] : r.data, cursor: r.nextCursor, error: null, loading: false }));
    } catch (e) { setSt((s) => ({ ...s, loading: false, error: e as ApiError })); }
  }
  useEffect(() => { load(null); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [kind, area, applied, tick]);

  const submit = (e: FormEvent) => { e.preventDefault(); setApplied(draft); };
  const id = route.id;

  return (
    <div className={`split${id ? ' has-detail' : ''}`}>
      <div className="list-pane page">
        <header className="page-head"><h1>기록</h1></header>
        <div className="tabs" role="tablist" aria-label="기록 종류">
          {RECORD_KINDS.map((k) => <button key={k} type="button" role="tab" aria-selected={k === kind} className={k === kind ? 'on' : ''} onClick={() => go(`records/${k}`)}>{RECORD_LABEL[k]}</button>)}
        </div>
        <form className="search" onSubmit={submit} role="search">
          <label className="search-box"><IconSearch size={18} /><span className="sr-only">검색어</span>
            <input type="search" value={draft.q} maxLength={100} placeholder="제목·요약에서 검색" onChange={(e) => setDraft({ ...draft, q: e.target.value })} />
          </label>
          <div className="field-row">
            <label className="field">시작<input type="date" value={draft.from} onChange={(e) => setDraft({ ...draft, from: e.target.value })} /></label>
            <label className="field">종료<input type="date" value={draft.to} onChange={(e) => setDraft({ ...draft, to: e.target.value })} /></label>
            <button type="submit" className="btn">검색</button>
          </div>
          <p className="hint">검색 범위: {RECORD_LABEL[kind]}의 제목과 {kind === 'journal' ? '핵심 요약' : kind === 'knowledge' ? '핵심 설명' : '결정 내용'}{area ? ` · ${area} 영역만` : ''}</p>
        </form>
        {st.error && <ErrorNote error={st.error} onRetry={() => load(st.items.length ? st.cursor : null)} />}
        {st.items.length ? (
          <div className="list">{st.items.map((r) => (
            <button key={r.id} type="button" className={`row${r.id === id ? ' active' : ''}`} onClick={() => go(`records/${kind}/${r.id}`)}>
              <div className="row-top"><span className="row-title">{r.title}</span>{r.badge && <span className="meta">{r.badge}</span>}</div>
              {r.summary && <div className="row-sub clamp">{r.summary}</div>}
              <div className="row-meta">{r.date && <span className="meta">{r.date}</span>}{!area && r.area && <span className="meta">{r.area}</span>}</div>
            </button>
          ))}</div>
        ) : st.loading ? <Skeleton rows={4} /> : !st.error && <Empty>조건에 맞는 기록이 없습니다.</Empty>}
        {st.cursor && <button type="button" className="btn btn-block" disabled={st.loading} onClick={() => load(st.cursor)}>{st.loading ? '불러오는 중…' : '더 보기'}</button>}
      </div>
      {id && <div className="detail-pane"><RecordDetail key={id} id={id} kind={kind} /></div>}
    </div>
  );
}

type RD = RecordItem & { fields: Record<string, string>; blocks: { type: string; text: string; checked?: boolean }[]; bodyComplete: boolean };

function RecordDetail({ id, kind }: { id: string; kind: RecordKind }) {
  const q = useApi<RD>(`records/${id}`, 'records');
  const r = q.data;
  return (
    <article className="panel">
      <div className="panel-head">
        <button type="button" className="icon-btn back" onClick={() => go(`records/${kind}`)} aria-label="목록으로"><IconBack /></button>
        <div className="grow" />{r && <SourceLink href={r.url} label="근거 원본 열기" />}
      </div>
      {q.error && <ErrorNote error={q.error} onRetry={q.reload} />}
      {!r ? q.loading && <Skeleton rows={6} /> : (
        <>
          <div className="detail-title">
            <div className="row-meta"><span className="meta">{RECORD_LABEL[r.kind]}</span>{r.area && <span className="meta">{r.area}</span>}{r.date && <span className="meta">{r.date}</span>}</div>
            <h2>{r.title}</h2>
          </div>
          {r.fields['신뢰 상태'] === 'AI 보충' && <p className="callout warn"><span>AI 보충</span>회사에서 확인된 사실이 아니라 AI가 보충한 설명입니다.</p>}
          <dl className="facts">{Object.entries(r.fields).map(([k, v]) => <div key={k} className={v.length > 24 ? 'wide' : ''}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
          <div className="doc">
            {r.blocks.map((b, i) => {
              switch (b.type) {
                case 'h1': case 'h2': return <h3 key={i}>{b.text}</h3>;
                case 'h3': return <h4 key={i}>{b.text}</h4>;
                case 'li': return <p key={i} className="li">{b.text}</p>;
                case 'todo': return <p key={i} className="li">{b.checked ? '☑' : '☐'} {b.text}</p>;
                case 'quote': return <blockquote key={i}>{b.text}</blockquote>;
                case 'code': return <pre key={i}>{b.text}</pre>;
                case 'divider': return <hr key={i} />;
                default: return <p key={i}>{b.text}</p>;
              }
            })}
            {!r.bodyComplete && <p className="hint">본문 일부만 표시했습니다. 전체는 원본에서 확인하세요.</p>}
          </div>
        </>
      )}
    </article>
  );
}
