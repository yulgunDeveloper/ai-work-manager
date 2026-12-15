import { confirmLeave, useUnsaved } from './useUnsaved.ts';
import { useState, type FormEvent } from 'react';
import { RECORD_LABEL, type RecordItem, type RecordKind } from '@awm/shared';
import { api, ApiError } from '../api.ts';
import { useQuery } from '../query.ts';
import { go, type RecordSub, type Route } from '../router.ts';
import { useApi, useApp } from '../state.tsx';
import { Empty, ErrorNote, Skeleton, SourceLink } from '../ui.tsx';
import { IconBack, IconSearch } from '../icons.tsx';

const emphasis = [
  ['000000', /(?:\d{4}[-./년]\s*)?\d{1,2}[-./월]\s*\d{1,2}일?|\d{1,2}:\d{2}(?::\d{2})?|(?:오전|오후)?\s*\d{1,2}시(?:\s*\d{1,2}분)?/g],
  ['1565C0', /(?:화자|발언자|참석자|Speaker)\s*(?:\d+|[A-Z])|(?:^|[\s【\[])[가-힣]{2,4}\s*(?:부장|팀장|실장|과장|차장|대리|책임|선임)님?(?=\s*[:：\]】]|\t)|^(?!일시|기한|결정|회의|안건|담당|장소|시간|일정|주제|요약|내용|참석|중요)[가-힣]{2,4}(?=\s*[:：](?:\s|$))/gm],
  ['C2185B', /(?:❗|⚠️?|☐|📌)[ \t]*[^·\n。!?]{1,38}|(?:결정 사항|결정사항|핵심 결정|최종 결정|반드시|조치 필요|후속 조치|확정 사항|중요 사항)/g],
] as const;
function segments(value:string) {
  const marks:string[] = [];
  for(const [color,pattern] of emphasis) {
    for(const match of value.matchAll(pattern)) {
      const start=match.index!;
      for(let i=start;i<start+match[0].length;i++) marks[i] ??= color;
    }
  }
  const parts:{text:string;color?:string}[]=[];
  for(let i=0,j=0;i<value.length;i=j){
    j=i+1;while(j<value.length && marks[j]===marks[i]) j++;
    parts.push({text:value.slice(i,j),color:marks[i]});
  }
  return parts;
}
function highlight(value:string,enabled:boolean) {
  return enabled ? segments(value).map(({text,color},i)=>color==='000000'? <span key={i} style={{color:'light-dark(black, white)',colorScheme:'light dark',fontWeight:400}}>{text}</span> : color?
    <strong key={i} style={{color:color==='1565C0'?'light-dark(#1565C0, #91caff)':'light-dark(#C2185B, #ff94bf)',colorScheme:'light dark',fontWeight:700}}>{text}</strong>:text) : value;
}

interface Filters { q: string; from: string; to: string }

/**
 * 기록 탭 (DEV-02): 회의록 · 녹취록 · 업무일지 · 지식 · 결정.
 * 회의록·녹취록은 업무일지 DB에서 제목에 ‘회의록’·‘녹취’가 들어간 항목이다(기존 회의록 탭 통합, 데이터 이동 없음).
 */
const SUBS: { sub: RecordSub; label: string; kind: RecordKind; titleWord?: string }[] = [
  { sub: 'meetings', label: '회의록', kind: 'journal', titleWord: '회의록' },
  { sub: 'transcripts', label: '녹취록', kind: 'journal', titleWord: '녹취' },
  { sub: 'journal', label: RECORD_LABEL.journal, kind: 'journal' },
  { sub: 'knowledge', label: RECORD_LABEL.knowledge, kind: 'knowledge' },
  { sub: 'decision', label: RECORD_LABEL.decision, kind: 'decision' },
];

export function Records({ route }: { route: Route }) {
  const { area } = useApp();
  const tab = SUBS.find((x) => x.sub === route.sub) ?? SUBS[0];
  const { kind, titleWord } = tab;
  const meetings = tab.sub === 'meetings';
  const base = 'records/' + tab.sub;
  // Search terms stay in memory, never in the URL.
  const [draft, setDraft] = useState<Filters>({ q: '', from: '', to: '' });
  const [applied, setApplied] = useState<Filters>(draft);
  const body = { kind, area: area || undefined, q: titleWord ?? (applied.q || undefined), from: applied.from || undefined, to: applied.to || undefined };
  const filterItems = (items: RecordItem[]) => (titleWord
    ? items.filter((item) => item.title.includes(titleWord) && item.title.toLowerCase().includes(applied.q.trim().toLowerCase()))
    : items);
  // First page is cached per search (DEV-01): returning to this tab shows it at once.
  const key = 'records/search:' + JSON.stringify(body) + '|' + applied.q;
  const first = useQuery<RecordItem[]>(key, { fetcher: () => api<RecordItem[]>('records/search', { method: 'POST', resource: 'records', body: { ...body, cursor: null } }) });
  const [more, setMore] = useState<{ key: string; items: RecordItem[]; cursor: string | null; error: ApiError | null; loading: boolean }>({ key: '', items: [], cursor: null, error: null, loading: false });
  const pageKey = key + '|' + first.fetchedAt;
  const extra = more.key === pageKey ? more : { key: pageKey, items: [], cursor: null, error: null, loading: false };
  const cursor = extra.cursor ?? first.nextCursor;
  const items = first.data ? [...filterItems(first.data), ...extra.items] : [];

  async function loadMore() {
    if (!cursor) return;
    setMore({ ...extra, loading: true, error: null });
    try {
      const r = await api<RecordItem[]>('records/search', { method: 'POST', resource: 'records', body: { ...body, cursor } });
      setMore({ key: pageKey, items: [...extra.items, ...filterItems(r.data)], cursor: r.nextCursor, error: null, loading: false });
    } catch (e) { setMore({ ...extra, error: e as ApiError, loading: false }); }
  }

  const submit = (e: FormEvent) => { e.preventDefault(); setApplied(draft); };
  const id = route.id;
  const loading = first.loading || extra.loading;
  const error = first.error ?? extra.error;

  return (
    <div className={`split${id ? ' has-detail' : ''}`}>
      <div className="list-pane page">
        <header className="page-head"><h1>기록</h1></header>
        <div className="filters" role="tablist" aria-label="기록 종류">
          {SUBS.map((x) => <button key={x.sub} type="button" role="tab" aria-selected={x.sub === tab.sub} className={`filter${x.sub === tab.sub ? ' on' : ''}`} onClick={() => go(`records/${x.sub}`)}>{x.label}</button>)}
        </div>
        <form className="search" onSubmit={submit} role="search">
          <label className="search-box"><IconSearch size={18} /><span className="sr-only">검색어</span>
            <input type="search" value={draft.q} maxLength={100} placeholder={titleWord ? `${tab.label} 제목 검색` : '제목·요약에서 검색'} onChange={(e) => setDraft({ ...draft, q: e.target.value })} />
          </label>
          <div className="field-row">
            <label className="field">시작<input type="date" value={draft.from} onChange={(e) => setDraft({ ...draft, from: e.target.value })} /></label>
            <label className="field">종료<input type="date" value={draft.to} onChange={(e) => setDraft({ ...draft, to: e.target.value })} /></label>
            <button type="submit" className="btn">검색</button>
          </div>
          <p className="hint">{titleWord ? `업무일지 중 제목에 ‘${titleWord}’이(가) 들어간 항목을 최신순으로 표시합니다.` : <>검색 범위: {RECORD_LABEL[kind]}의 제목과 {kind === 'journal' ? '핵심 요약' : kind === 'knowledge' ? '핵심 설명' : '결정 내용'}</>}{area ? ` · ${area} 영역만` : ''}</p>
        </form>
        {error && <ErrorNote error={error} onRetry={() => (extra.error ? loadMore() : first.reload())} />}
        {items.length ? (
          <div className="list">{items.map((r) => (
            <button key={r.id} type="button" className={`row${r.id === id ? ' active' : ''}`} onClick={() => go(`${base}/${r.id}`)}>
              <div className="row-top"><span className="row-title">{highlight(r.title,meetings)}</span>{r.badge && <span className="meta">{r.badge}</span>}</div>
              {r.summary && <div className="row-sub clamp">{highlight(r.summary,meetings)}</div>}
              <div className="row-meta">{r.date && <span className="meta-text">{highlight(r.date,meetings)}</span>}{!area && r.area && <span className="meta">{r.area}</span>}</div>
            </button>
          ))}</div>
        ) : loading ? <Skeleton rows={4} /> : !error && first.data && <Empty>{cursor ? '이 페이지에 결과가 없습니다. 더 보기로 이전 기록을 확인하세요.' : '조건에 맞는 기록이 없습니다.'}</Empty>}
        {cursor && <button type="button" className="btn btn-block" disabled={loading} onClick={loadMore}>{extra.loading ? '불러오는 중…' : '더 보기'}</button>}
      </div>
      {id && <div className="detail-pane"><RecordDetail key={id} id={id} base={base} /></div>}
    </div>
  );
}

type RD = RecordItem & { files?:Attachment[]; version:string; fields: Record<string, string>; blocks: { id:string; editable:boolean; type: string; text: string; checked?: boolean }[]; bodyComplete: boolean };

function fit(el:HTMLTextAreaElement|null){
  if(!el)return;
  el.style.height='auto';
  el.style.height=(el.scrollHeight+2)+'px';
}

type Attachment={id:string;name:string};
type Doc={version:string;cells:string[];separators:string[];content:string};
type Part={id:string;text:string;heading:boolean;tab?:boolean};
function sections(parts:Part[]){
  const groups:Part[][]=[];
  for(const part of parts){
    const last=groups.at(-1);
    if(!last||part.heading||last[0].heading)groups.push([part]);
    else last.push(part);
  }
  return groups;
}
function joined(group:Part[]){
  return group.map((p,i)=>(i?(p.tab?'\t':'\n'):'')+p.text).join('');
}
function Fields({groups}:{groups:Part[][]}){
  return <div style={{display:'grid',gap:10,gridTemplateColumns:'minmax(0,1fr)'}}>
    {groups.map((group,i)=>{
      const first=group[0],label=first.heading?'소제목':groups[i-1]?.[0].heading?groups[i-1][0].text+' 내용':'본문';
      return <textarea key={first.id} aria-label={label} name={'section-'+first.id} defaultValue={joined(group)}
        ref={fit} onInput={e=>fit(e.currentTarget)} rows={1} required
        style={{width:'100%',minHeight:44,lineHeight:1.65,fontWeight:first.heading?700:400,tabSize:4}}/>;
    })}
  </div>;
}
function changedText(groups:Part[][],form:FormData){
  const edits=new Map<string,string>();
  for(const group of groups){
    const next=String(form.get('section-'+group[0].id)??'');
    if(next===joined(group))continue;
    // Split only at original block boundaries. Extra lines belong to the last block.
    let rest=next;
    for(let i=0;i<group.length;i++){
      const part=group[i],after=group[i+1];
      let end=rest.length;
      if(after){
        const separator=after.tab?'\t':'\n';
        let offset=0;
        for(let j=0;j<part.text.split(separator).length;j++){
          end=rest.indexOf(separator,offset);
          if(end<0)throw Error('문단 구분을 유지해 주세요. 기존 줄바꿈과 화자 사이의 탭을 확인하세요.');
          offset=end+1;
        }
      }
      const text=rest.slice(0,end);
      rest=rest.slice(end+1);
      if(text!==part.text){
        if(!text.trim())throw Error('비어 있는 문단을 확인하세요.');
        edits.set(part.id,text);
      }
    }
  }
  return edits;
}
function WordForm({page,file,close}:{page:string;file:Attachment;close:()=>void}){
  const path='records/'+page+'/files/'+file.id;
  const q=useApi<Doc>(path);
  const [saved,setSaved]=useState<Doc>();
  const [snapshot,setSnapshot]=useState<Doc>();
  const [dirty,setDirty]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const {toast,refresh}=useApp();
  useUnsaved(dirty);
  const doc=snapshot??saved??q.data;
  const groups=sections(doc?.cells.map((text,i)=>({id:String(i),text,heading:doc.separators[i]==='heading',tab:doc.separators[i]==='tab'}))??[]);
  async function save(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    if(!doc||busy)return;
    setError('');
    try{
      const changes=Array.from(changedText(groups,new FormData(e.currentTarget)),([i,v])=>[Number(i),v]);
      if(!changes.length)return setError('변경된 내용이 없습니다.');
      setBusy(true);
      const result=await api<Doc>(path,{method:'PATCH',body:{version:doc.version,changes}});
      setSaved(result.data);setSnapshot(undefined);setDirty(false);
      refresh();toast('Notion 첨부파일을 저장하고 다시 확인했습니다.','ok');
    }catch(e){setError(e instanceof Error?e.message:'저장하지 못했습니다.')}
    finally{setBusy(false)}
  }
  return <form onSubmit={save} onInput={()=>{setSnapshot(doc??undefined);setDirty(true);setError('')}}>
    <h3 style={{overflowWrap:'anywhere'}}>{file.name}</h3>
    <p className="hint">이 Word 파일에만 저장됩니다. Notion 페이지 본문과 다른 첨부파일은 유지됩니다.</p>
    <div style={{position:'sticky',top:0,zIndex:2,paddingBlock:8,background:'var(--surface)'}}>
      <div style={{display:'flex',gap:6,flexWrap:'wrap'}}>
        <button className="btn btn-primary" disabled={!dirty||busy}>{busy?'검증 중…':'파일 저장'}</button>
        <button type="button" className="btn" disabled={busy} onClick={()=>{if(!dirty||confirmLeave())close()}}>{dirty?'취소':'닫기'}</button>
        {doc&&!dirty&&<button className="btn" type="button" style={{color:'var(--info)'}} onClick={()=>{
          const link=document.createElement('a');
          link.href=URL.createObjectURL(new Blob([Uint8Array.from(atob(doc.content),c=>c.charCodeAt(0))],{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'}));
          link.download=file.name;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000);
        }}>다운로드</button>}
      </div>
      {error&&<p role="alert">{error}</p>}
      {saved&&!dirty&&<p role="status">Notion 파일 저장 및 확인 완료</p>}
    </div>
    {q.error&&!doc&&<ErrorNote error={q.error} onRetry={q.reload}/>}
    {doc?<fieldset key={doc.version} disabled={busy} style={{minWidth:0,padding:0,border:0}}><Fields groups={groups}/></fieldset>:q.loading&&<Skeleton rows={5}/>}
  </form>
}

function MeetingActions({record,base,busy,edit,setEdit}:{record:RD;base:string;busy:boolean;edit:RD|null;setEdit:(value:RD|null)=>void}){
  const {refresh,toast}=useApp();
  const [pending,setPending]=useState(false);
  const [error,setError]=useState('');
  const [dirty,setDirty]=useState(false);
  useUnsaved(dirty);
  const start=(x:RD|null)=>{setDirty(false);setEdit(x);setError('')};
  const current=edit||record;
  const initial={title:current.title,date:current.date||'',summary:current.summary||'',important:current.fields['중요사항']||''};
  const groups=sections(current.blocks.filter(b=>b.type!=='divider').map(b=>({id:b.id,text:b.text,heading:b.type.startsWith('h')||/^(?:[①-⑳0-9. 📌☐]*)?(?:할\s*일|결정\s*사항|후속\s*조치|중요\s*사항)[:：]?$/.test(b.text.trim())})));
  const marker=current.title.includes('회의록')?'회의록':current.title.includes('녹취')?'녹취록':'녹음';
  async function write(updates:Record<string,unknown>[],remove=false){
    if(pending)return;
    if(remove&&!window.confirm('「'+current.title+'」 회의록과 첨부파일을 Notion 휴지통으로 이동할까요? 연결된 할 일은 유지됩니다.'))return;
    setPending(true);setError('');
    let saved=0;
    let version=current.version;
    try{
      for(const changes of updates){
        const result=await api<RD>('records/'+current.id,{method:remove?'DELETE':'PATCH',body:{version,...changes}});
        if(!remove){
          version=result.data.version;
          setEdit(result.data);
          saved++;
        }
      }
      start(null);if(remove)go(base);refresh();toast(remove?'휴지통으로 이동했습니다.':'Notion 본문을 저장했습니다.','ok');
    }catch(e){setError((saved?'일부 변경만 저장됐습니다. ':'')+(e instanceof Error?e.message:'처리 결과를 다시 확인하세요.'))}
    finally{setPending(false)}
  }
  function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    const form=new FormData(e.currentTarget);
    const changes:Record<string,string>={};
    for(const [key,old] of Object.entries(initial)){
      let value=String(form.get(key));
      if(key==='title'){value=value.trim();if(!value)return setError('제목을 입력하세요.');if(!/회의록|녹취|녹음/.test(value))value+=' '+marker}
      if(value!==old)changes[key]=value;
    }
    const updates:Record<string,string>[]=Object.keys(changes).length?[changes]:[];
    try{
      for(const [block,text] of changedText(groups,form)){
        if(text.length>19000)return setError('한 문단은 19,000자 이내로 입력하세요.');
        updates.push({block,text});
      }
    }catch(e){return setError((e as Error).message)}
    if(!updates.length)return setError('변경된 내용이 없습니다.');
    void write(updates)
  }
  return <div style={{marginBlock:12}}>
    {!edit?<div style={{display:'flex',gap:8}}>
      <button className="btn" disabled={pending||busy} onClick={()=>start(record)}>본문 수정</button>
      {record.title.includes('회의록')&&<button className="btn" style={{color:'#C62828'}} disabled={pending||busy} onClick={()=>write([{confirm:true}],true)}>삭제</button>}
    </div>:<form onSubmit={submit}>
      <fieldset disabled={pending} style={{border:0,minWidth:0,padding:0}}>
        <div onInput={()=>setDirty(true)} style={{display:'grid',gridTemplateColumns:'minmax(0,1fr)',gap:12,marginBlock:12}}>
            <label>제목<input style={{width:'100%'}} name="title" required maxLength={300} defaultValue={initial.title}/></label>
            <label>회의 날짜<input style={{width:'100%'}} name="date" type="date" required={!!initial.date} defaultValue={initial.date}/></label>
            <label>핵심 요약<textarea ref={fit} onInput={e=>fit(e.currentTarget)} style={{width:'100%'}} name="summary" rows={5} maxLength={2000} defaultValue={initial.summary}/></label>
            <label>중요사항<textarea ref={fit} onInput={e=>fit(e.currentTarget)} style={{width:'100%'}} name="important" rows={4} maxLength={2000} defaultValue={initial.important}/></label>
          {current.blocks.length>0&&<strong>본문</strong>}
          <Fields groups={groups}/>
        </div>
        <p className="hint">Notion 페이지 본문을 수정합니다. Word 문서는 파일 수정 버튼에서 변경하세요.</p>
        {!current.bodyComplete&&<p className="hint">본문 일부만 표시됩니다.</p>}
        <button className="btn" type="submit">{pending?'저장 중…':'저장'}</button>{' '}
        <button className="btn" type="button" onClick={()=>{if(!dirty||confirmLeave()){start(null);refresh()}}}>취소</button>
      </fieldset>
    </form>}
    {error&&<p role="alert">{error}</p>}
  </div>
}

function RecordDetail({ id, base }: { id: string; base: string }) {
  const q = useApi<RD>(`records/${id}`);
  const r = q.data;
  const meeting = r?.kind === 'journal' && /회의록|녹취|녹음/.test(r.title);
  const [file,setFile]=useState<Attachment>();
  const [edit,setEdit]=useState<RD|null>(null);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  async function download() {
    if (!r) return;
    setSaving(true);
    setFailed(false);
    try {
      const { Document, Packer, Paragraph, TextRun, HeadingLevel } = await import('docx');
      const runs = (v:string) => segments(v).map(({text,color})=>new TextRun({text,color,bold:!!color && color!=='000000'}));
      const children = [
        new Paragraph({ children: runs(r.title), heading: HeadingLevel.TITLE }),
        new Paragraph({children:runs([r.date, r.area].filter(Boolean).join(' · '))}),
        ...Object.entries(r.fields).map(([k,v]) => new Paragraph({children:runs(k + ' · ' + v)})),
        ...r.blocks.flatMap(b => b.text.split('\n').map(text => new Paragraph({
          children: runs((b.type === 'todo' ? (b.checked ? '☑ ' : '☐ ') : b.type === 'li' ? '• ' : '') + text),
          heading: b.type.startsWith('h') ? HeadingLevel.HEADING_2 : undefined,
        }))),
      ];
      if (!r.bodyComplete) children.push(new Paragraph('본문 일부만 저장되었습니다. 전체 내용은 노션 원본을 확인하세요.'));
      const blob = await Packer.toBlob(new Document({ sections: [{ children }] }));
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = r.title.replace(/[^가-힣a-zA-Z0-9 _.-]/g, '_').slice(0,100) + '.docx';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    } catch { setFailed(true); } finally { setSaving(false); }
  }
  return (
    <article className="panel">
      <div className="panel-head">
        <button type="button" className="icon-btn back" onClick={() => go(base)} aria-label="목록으로"><IconBack /></button>
        <div className="grow" />{r && <SourceLink href={r.url} label={meeting ? '노션 원본·첨부 열기' : '근거 원본 열기'} />}
      </div>
      {q.error && <ErrorNote error={q.error} onRetry={q.reload} />}
      {!r ? q.loading && <Skeleton rows={6} /> : (
        <>
          <div className="detail-title">
            <div className="row-meta"><span className="meta">{RECORD_LABEL[r.kind]}</span>{r.area && <span className="meta">{r.area}</span>}{r.date && <span className="meta">{highlight(r.date,meeting)}</span>}</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <h2 style={{ flex: 1, minWidth: 0, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>{highlight(r.title,meeting)}</h2>
              {meeting && !edit && !file && (
                <button type="button" className="btn" disabled={saving || q.loading} onClick={download}
                  style={{ flex: 'none', color: 'var(--info)', padding: '6px 10px', fontSize: 'var(--fs-sm)' }}
                  title="화면 내용을 Word 문서로 다운로드">
                  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/></svg>
                  {saving ? '준비 중…' : '다운로드'}
                </button>
              )}
            </div>
            {meeting && !edit && !file && <p className="hint">화면의 요약과 본문을 Word 파일로 받습니다. 첨부 원본은 파일 수정 화면에서 받을 수 있습니다.</p>}
            {failed && <p role="alert">저장하지 못했습니다. 다시 시도해 주세요.</p>}
          </div>
          {meeting&&!edit&&!file&&<div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
            {r.files?.map(f=><button key={f.id} type="button" className="btn" title={f.name} style={{color:'var(--info)',whiteSpace:'normal',overflowWrap:'anywhere'}} onClick={()=>setFile(f)}>
              {/녹취|녹음|전사/.test(f.name)?'녹취록':f.name.includes('회의록')?'회의록':f.name} 파일 수정
            </button>)}
          </div>}
          {file&&<WordForm key={file.id} page={r.id} file={file} close={()=>setFile(undefined)}/>}
          {!file&&meeting && r.version && <MeetingActions edit={edit} setEdit={setEdit} record={r} base={base} busy={q.loading||saving}/> }
          {r.fields['신뢰 상태'] === 'AI 보충' && <p className="callout warn"><span>AI 보충</span>회사에서 확인된 사실이 아니라 AI가 보충한 설명입니다.</p>}
          {!file&&!edit&&<>
          <dl className="facts">{Object.entries(r.fields).map(([k, v]) => <div key={k} className={v.length > 24 ? 'wide' : ''}><dt>{highlight(k,meeting)}</dt><dd>{highlight(v,meeting)}</dd></div>)}</dl>
          <div className="doc">
            {r.blocks.map((b, i) => {
              switch (b.type) {
                case 'h1': case 'h2': return <h3 key={i}>{highlight(b.text,meeting)}</h3>;
                case 'h3': return <h4 key={i}>{highlight(b.text,meeting)}</h4>;
                case 'li': return <p key={i} className="li">{highlight(b.text,meeting)}</p>;
                case 'todo': return <p key={i} className="li">{b.checked ? '☑' : '☐'} {highlight(b.text,meeting)}</p>;
                case 'quote': return <blockquote key={i}>{highlight(b.text,meeting)}</blockquote>;
                case 'code': return <pre key={i}>{highlight(b.text,meeting)}</pre>;
                case 'divider': return <hr key={i} />;
                default: return <p key={i}>{highlight(b.text,meeting)}</p>;
              }
            })}
            {!r.bodyComplete && <p className="hint">본문 일부만 표시했습니다. 전체는 원본에서 확인하세요.</p>}
          </div>
          </>}
        </>
      )}
    </article>
  );
}
