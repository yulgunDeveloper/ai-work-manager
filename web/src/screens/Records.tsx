import { confirmLeave, useUnsaved } from './useUnsaved.ts';
import { useRef,useState, type FormEvent } from 'react';
import { RECORD_LABEL, type RecordItem, type RecordKind } from '@awm/shared';
import { api, ApiError } from '../api.ts';
import { useQuery } from '../query.ts';
import { go, type RecordSub, type Route } from '../router.ts';
import { useApi, useApp, useHome } from '../state.tsx';
import { Empty, ErrorNote, Skeleton, SourceLink } from '../ui.tsx';
import { IconBack, IconSearch } from '../icons.tsx';

import { palette, labels, colorName, plain, formatDocumentRuns, isSummary, isHeading, normalizeDocumentMarkers, type Run, type Color } from '../documentStyle.ts';

function renderedRuns(runs:Run[]) {
  return runs.map(({text,color,bold},i)=><span key={i} style={{color:'#'+palette[color as Color],fontWeight:bold?700:400}}>{text}</span>);
}
function highlight(value:string,enabled=true) {
  return enabled ? renderedRuns(formatDocumentRuns(value)) : value;
}

interface Filters { q: string; from: string; to: string }

/**
 * 기록 탭 (DEV-02): 최근 기록 · 회의록 · 녹취록 · 업무일지 · 결정.
 * 최근 기록은 첫 화면과 같은 home 데이터(최근 업무일지 10건)를 그대로 보여 준다: 추가 요청이 없다.
 * 회의록·녹취록은 업무일지 DB에서 제목에 ‘회의록’·‘녹취’가 들어간 항목이다(기존 회의록 탭 통합, 데이터 이동 없음).
 */
const SUBS: { sub: RecordSub; label: string; kind: RecordKind; titleWord?: string }[] = [
  { sub: 'recent', label: '최근 기록', kind: 'journal' },
  { sub: 'meetings', label: '회의록', kind: 'journal', titleWord: '회의록' },
  { sub: 'transcripts', label: '녹취록', kind: 'journal', titleWord: '녹취' },
  { sub: 'journal', label: RECORD_LABEL.journal, kind: 'journal' },
  { sub: 'decision', label: RECORD_LABEL.decision, kind: 'decision' },
];

export function Records({ route }: { route: Route }) {
  const { area } = useApp();
  const tab = SUBS.find((x) => x.sub === route.sub) ?? SUBS[0];
  const { kind, titleWord } = tab;
  const meetings = false; // list/navigation keep their theme; document styling is scoped to detail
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
  const recent = tab.sub === 'recent';
  const home = useHome();
  const first = useQuery<RecordItem[]>(recent ? null : key, { fetcher: () => api<RecordItem[]>('records/search', { method: 'POST', resource: 'records', body: { ...body, cursor: null } }) });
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
        {recent ? <>
          {home.error && <ErrorNote error={home.error} onRetry={home.reload} />}
          {!home.data ? home.loading && <Skeleton rows={4} />
            : home.data.failed.includes('journals') ? <Empty>기록을 불러오지 못했습니다.</Empty>
            : (() => {
              const list = home.data.journals.filter((j) => !area || j.area === area);
              return list.length ? (
                <div className="list">{list.map((r) => (
                  <button key={r.id} type="button" className={`row${r.id === id ? ' active' : ''}`} onClick={() => go(`${base}/${r.id}`)}>
                    <div className="row-top"><span className="row-title">{r.title}</span></div>
                    {r.summary && <div className="row-sub clamp">{r.summary}</div>}
                    <div className="row-meta">{r.date && <span className="meta-text">{r.date}</span>}{!area && r.area && <span className="meta">{r.area}</span>}</div>
                  </button>
                ))}</div>
              ) : <Empty>최근 기록이 없습니다.</Empty>;
            })()}
          <p className="hint">최근 업무일지와 회의록 10건입니다. 더 찾으려면 옆 탭에서 검색하세요.</p>
        </> : <>
        <form className="search" onSubmit={submit} role="search">
          <label className="search-box"><IconSearch size={18} /><span className="sr-only">검색어</span>
            <input type="search" value={draft.q} maxLength={100} placeholder={titleWord ? `${tab.label} 제목 검색` : '제목·요약에서 검색'} onChange={(e) => setDraft({ ...draft, q: e.target.value })} />
          </label>
          <div className="field-row">
            <label className="field">시작<input type="date" value={draft.from} onChange={(e) => setDraft({ ...draft, from: e.target.value })} /></label>
            <label className="field">종료<input type="date" value={draft.to} onChange={(e) => setDraft({ ...draft, to: e.target.value })} /></label>
            <button type="submit" className="btn">검색</button>
          </div>
          <p className="hint">{titleWord ? `업무일지 중 제목에 ‘${titleWord}’이(가) 들어간 항목을 최신순으로 표시합니다.` : <>검색 범위: {RECORD_LABEL[kind]}의 제목과 {kind === 'journal' ? '핵심 요약' : '결정 내용'}</>}{area ? ` · ${area} 영역만` : ''}</p>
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
        </>}
      </div>
      {id && <div className="detail-pane"><RecordDetail key={id} id={id} base={base} /></div>}
    </div>
  );
}

type RD = RecordItem & { files?:Attachment[]; version:string; fields: Record<string, string>; blocks: { id:string; editable:boolean; runs?:Run[]; type: string; text: string; checked?: boolean }[]; bodyComplete: boolean };
type Attachment={id:string;name:string};
function RecordDetail({ id, base }: { id: string; base: string }) {
  const q = useApi<RD>(`records/${id}`);
  const r = q.data;
  const meeting = r?.kind === 'journal' && /회의록|녹취|녹음/.test(r.title);
  return (
    <article className="panel">
      <div className="panel-head">
        <button type="button" className="icon-btn back" onClick={() => go(base)} aria-label="목록으로"><IconBack /></button>
        <div className="grow" />{r && <SourceLink href={r.url} label={meeting ? '노션 원본·첨부 열기' : '근거 원본 열기'} />}
      </div>
      {q.error && <ErrorNote error={q.error} onRetry={q.reload} />}
      {!r ? q.loading && <Skeleton rows={6}/> : meeting ? <Editor record={r} base={base}/> : <div className="documentView"><h2>{r.title}</h2>
          {r.fields['신뢰 상태'] === 'AI 보충' && <p className="callout warn"><span>AI 보충</span>회사에서 확인된 사실이 아니라 AI가 보충한 설명입니다.</p>}
          <dl className="facts">{Object.entries(r.fields).map(([k, v]) => <div key={k} className={v.length > 24 ? 'wide' : ''}><dt>{k}</dt><dd>{highlight(v)}</dd></div>)}</dl>
          <div className="doc">
            {viewBlocks(r.blocks)}
            {!r.bodyComplete && <p className="hint">본문 일부만 표시했습니다. 전체는 원본에서 확인하세요.</p>}
          </div>
          </div>}
    </article>
  );
}

function automatic(text:string):Run[]{ return formatDocumentRuns(text); }
function viewBlocks(blocks:RD['blocks']) {
  const seen=new Set<string>(); let number=0, sub=0, summary=false;
  return blocks.map((b,i)=>{
    const text=normalizeDocumentMarkers(b.text);
    const value=renderedRuns(formatDocumentRuns(text,b.runs,seen));
    if(b.type.startsWith('h')||isHeading(b.text)){
      summary=isSummary(b.text);
      const prefix=/^\s*\d+(?:\.\d+)*[.)]?\s+/.test(b.text)||summary?'':b.type==='h3'?(number||1)+'.'+(++sub)+'. ': (++number)+'. ';
      if(b.type!=='h3')sub=0;
      return b.type==='h3'?<h4 key={i}>{prefix}{value}</h4>:<h3 key={i}>{prefix}{value}</h3>;
    }
    switch(b.type){
      case 'li':return <p key={i} className="li">{value}</p>;
      case 'todo':return <p key={i} className="checklist">{b.checked?'☑️':'☐'} {value}</p>;
      case 'quote':return <blockquote key={i}>{value}</blockquote>;
      case 'code':return <pre key={i}>{b.text}</pre>;
      case 'divider':return <hr key={i}/>;
      default:return <p key={i} className={summary?'docSummary':undefined}>{value}</p>;
    }
  });
}
function draw(el:HTMLElement,runs:Run[]){
  el.replaceChildren(...runs.map(r=>{
    const node=document.createElement('span');
    node.style.color='#'+(palette[r.color as Color]||palette.default);
    node.style.fontWeight=r.bold?'700':'400';
    node.textContent=r.text;
    return node;
  }));
}
function read(el:HTMLElement){
  const out:Run[]=[];
  function add(text:string,node:HTMLElement){
    if(!text)return;
    const style=getComputedStyle(node);
    const color=colorName(style.color.match(/\d+/g)?.slice(0,3).map(n=>Number(n).toString(16).padStart(2,'0')).join('').toUpperCase());
    const bold=Number(style.fontWeight)>=600;
    const last=out.at(-1);
    if(last&&last.bold===bold&&last.color===color)last.text+=text;
    else out.push({text,color,bold});
  }
  function visit(node:Node){
    if(node.nodeType===3)add(node.textContent||'',node.parentElement!);
    if(node instanceof HTMLElement){
      if(node.tagName==='BR'&&node.nextSibling)add('\n',node);
      if(node!==el&&/^(DIV|P)$/.test(node.tagName)&&node.previousSibling)add('\n',node);
      node.childNodes.forEach(visit);
    }
  }
  visit(el);
  return out;
}
type Row=RD['blocks'][number];
type Section={key:string;rows:Row[];heading:boolean;after?:string;hidden:boolean;label:string;summary?:boolean;number?:string};
function sections(r:RD,pivot:number,transcript:boolean){
  const result:Section[]=[];
  function part(rows:Row[],hidden:boolean,key:string){
    let title:Row|undefined,body:Row[]=[]; let number=0,sub=0;
    function flush(){
      if(!body.length&&!title&&rows.some(b=>b.type!=='divider'))return;
      const label=title?.text.split('\n')[0]||'본문';
      if(title?.text.includes('\n')){
        const runs=rowRuns(title);
        body.unshift({...title,text:title.text.slice(label.length+1),runs:sliceRuns(runs,label.length+1)});
        title={...title,text:label,runs:sliceRuns(runs,0,label.length)};
      }
      const summary=!!title&&isSummary(label)&&!transcript;
      let prefix:string|undefined;
      if(title&&!transcript&&!summary){
        if(title.type==='h3'){++sub;prefix=(number||1)+'.'+sub+'.';}
        else {++number;sub=0;prefix=number+'.';}
        if(/^\s*\d+(?:\.\d+)*[.)]?\s+/.test(label)) prefix=undefined;
      }
      if(title)result.push({key:title.id,rows:[title],heading:true,hidden,label:'소제목',number:prefix});
      result.push({
        key:body.length?'body-'+body[0].id:'new-'+(title?.id||key),rows:body,heading:false,hidden,after:title?.id,label:label+' 내용',summary
      });
      body=[];
    }
    for(const b of rows){
      if(b.type==='divider')continue;
      if(b.type.startsWith('h')||isHeading(b.text)){
        flush();title=b;
      }else body.push(b);
    }
    flush();
  }
  if(pivot>0||pivot===0&&r.title.includes('회의록')){
    part(r.blocks.slice(0,pivot),transcript,'minutes');
    part(r.blocks.slice(pivot),!transcript,'transcript');
  }else part(r.blocks,false,'end');
  if(!transcript){
    const i=result.findIndex(g=>g.summary&&!g.hidden);
    if(i>0&&result[i-1].heading){const first=result.findIndex(g=>!g.hidden);if(first>=0&&first<i-1){const summary=result.splice(i-1,2);result.splice(first,0,...summary);}}
  }
  return result;
}
const prefixOf=(b:Row)=>b.type==='todo'?(b.checked?'☑️ ':'☐ '):b.type==='li'?'• ':'';
function rowRuns(b:Row){return b.runs??automatic(b.text);}
function groupRuns(rows:Row[]){
  return rows.flatMap((b,i)=>[...(i?[plain('\n')]:[]),...(prefixOf(b)?[plain(prefixOf(b))]:[]),...rowRuns(b)]);
}
function sliceRuns(runs:Run[],start:number,end=Infinity){
  let pos=0;
  return runs.flatMap(r=>{
    const text=r.text.slice(Math.max(0,start-pos),Math.max(0,end-pos));
    pos+=r.text.length;
    return text?[{...r,text}]:[];
  });
}
// Keep untouched Notion blocks and their original formatting at both ends of a change.
function edits(group:Section,runs:Run[]){
  const text=runs.map(r=>r.text).join('');
  if(!group.rows.length)return text?[{block:'',after:group.after,runs}]:[];
  const rows=group.rows.slice();
  const same=(a:Run[],b:Run[])=>{
    const normal=(v:Run[])=>v.flatMap(r=>Array.from(r.text,c=>c+':'+r.color+':'+r.bold));
    return JSON.stringify(normal(a))===JSON.stringify(normal(b));
  };
  let start=0,end=text.length;
  while(rows.length>1){
    const old=groupRuns([rows[0]]);
    const stop=start+old.reduce((n,r)=>n+r.text.length,0);
    if(stop>end||stop<end&&text[stop]!=='\n'||!same(old,sliceRuns(runs,start,stop)))break;
    start=Math.min(stop+1,end);rows.shift();
  }
  while(rows.length>1){
    const old=groupRuns([rows.at(-1)!]);
    const stop=end-old.reduce((n,r)=>n+r.text.length,0);
    if(stop<start||stop>start&&text[stop-1]!=='\n'||!same(old,sliceRuns(runs,stop,end)))break;
    end=Math.max(start,stop-1);rows.pop();
  }
  return rows.map((b,i)=>{
    const from=start;
    let stop=end;
    if(i<rows.length-1){
      let cursor=start;
      for(let n=b.text.split('\n').length;n>0;n--){
        const next=text.indexOf('\n',cursor);
        if(next<0||next>=end){stop=end;break}
        stop=next;cursor=next+1;
      }
    }
    start=Math.min(end,stop+1);
    const prefix=prefixOf(b);
    return {block:b.id,runs:sliceRuns(runs,from+(text.startsWith(prefix,from)?prefix.length:0),stop)};
  });
}

function Editor({record,base}:{record:RD;base:string}){
  const {refresh,toast}=useApp();
  const [r,setRecord]=useState(record);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const [deleted,setDeleted]=useState<Set<string>>(()=>new Set());
  const [epoch,reset]=useState(0);
  const [dirty,setDirty]=useState(false);
  useUnsaved(dirty);
  const form=useRef<HTMLDivElement>(null);
  const changed=useRef(new Set<string>());
  const [part,select]=useState(base.endsWith('transcripts')?1:0);
  const pivot=r.blocks.findIndex(b=>/녹취|녹음.*전사|대화 전문|화자별 전사문/.test(b.text)&& (b.type.startsWith('h')||b.text.length<30&&/^(?:#*\s*)?(?:원본\s*)?녹취록/.test(b.text)));
  const split=pivot>0||pivot===0&&r.title.includes('회의록');
  const transcript=split?part===1:/녹취|녹음/.test(r.title)&&!r.title.includes('회의록');
  const seen=new Set<string>();
  const groups=sections({...r,blocks:r.blocks.map((b,i)=>{
    if(i===pivot)seen.clear();
    const verbatim=split?i>=pivot:transcript;
    const text=verbatim?b.text:normalizeDocumentMarkers(b.text);
    return {...b,text,runs:formatDocumentRuns(text,b.runs,seen)};
  })},pivot,transcript);
  const meta={title:r.title,date:r.date||''};
  const fields=()=>Array.from(form.current!.querySelectorAll<HTMLElement>('[data-block]'));
  function mark(el:HTMLElement){changed.current.add(el.dataset.block!);setDirty(true)}
  function format(color?:string){
    const sel=getSelection();
    if(!sel?.rangeCount||sel.isCollapsed)return setError('본문에서 바꿀 문구를 먼저 선택하세요.');
    const node=sel.getRangeAt(0).commonAncestorContainer;
    const el=fields().find(e=>e.contains(node));
    if(!el)return setError('한 항목 안에서 문구를 선택해 주세요.');
    setError('');
    document.execCommand('styleWithCSS',false,'true');
    if(color)document.execCommand('foreColor',false,'#'+color);
    if(!color||(color!==palette.default&&color!==palette.gray)!==document.queryCommandState('bold'))document.execCommand('bold');
    const raw=read(el);
    if(color)draw(el,formatDocumentRuns(raw.map(p=>p.text).join(''),raw,new Set(),false));
    mark(el);
  }
  function restore(next:RD){
    changed.current.clear();setDeleted(new Set());setDirty(false);setRecord(next);reset(n=>n+1);setError('');
  }
  async function save(remove=false){
    if(remove&&!confirm('이 항목의 회의록, 녹취록과 첨부파일을 함께 Notion 휴지통으로 이동할까요?'))return;
    let current=r;
    setBusy(true);setError('');
    try{
      const updates:Record<string,string>={};
      for(const [key,old] of Object.entries(meta)){
        const input=form.current!.querySelector<HTMLInputElement>('[name="'+key+'"]')!;
        if(input.value!==old)updates[key]=input.value;
      }
      if(updates.title!==undefined){
        updates.title=updates.title.trim();
        if(!updates.title)throw Error('제목을 입력해 주세요.');
        if(!/회의록|녹취|녹음/.test(updates.title))updates.title+=r.title.includes('회의록')?' 회의록':' 녹취록';
      }
      const patch=async(body:object)=>{
        current=(await api<RD>('records/'+r.id,{method:remove?'DELETE':'PATCH',body:{version:current.version,...body}})).data;
      };
      if(remove){
        await patch({confirm:true});setDirty(false);go(base);
      }else{
        if(Object.keys(updates).length)await patch(updates);
        for(const el of fields()){
          const block=el.dataset.block!;
          if(deleted.has(block)||!changed.current.has(block))continue;
          const runs=read(el);
          const group=groups.find(g=>g.key===block)!;
          for(const update of edits(group,runs)){
            if(split&&pivot===0&&block==='new-minutes')throw Error('빈 회의록의 첫 항목은 Notion에서 녹취록 앞에 추가해 주세요.');
            const original=r.blocks.find(b=>b.id===update.block);
            if(original?.type.startsWith('h')&&original.text.includes('\n')){
              const head=groups.find(g=>g.key===original.id)!;
              const tail=groups.find(g=>g.key==='body-'+original.id)!;
              const headRuns=read(fields().find(e=>e.dataset.block===head.key)!);
              const bodyRuns=read(fields().find(e=>e.dataset.block===tail.key)!);
              const first=edits(tail,bodyRuns).find(x=>x.block===original.id)?.runs??rowRuns(tail.rows[0]);
              update.runs=[...headRuns,...(headRuns.length&&first.length?[plain('\n')]:[]),...first];
            }
            await patch(update);
          }
          changed.current.delete(block);
        }
        // Remove body text before the heading so partial failures keep the boundary.
        const targets=new Set(groups.filter(g=>deleted.has(g.key)).flatMap(g=>g.rows.map(b=>b.id)));
        for(const row of [...r.blocks].reverse()){
          if(targets.has(row.id)&&current.blocks.some(b=>b.id===row.id)){
            await patch({block:row.id,runs:[]});
          }
        }
        restore(current);
      }
      refresh();toast(remove?'휴지통으로 이동했습니다.':'Notion에 저장했습니다.','ok');
    }catch(e){
      if(current!==r)setRecord({...r,version:current.version});
      setError((current!==r?'일부만 저장되었습니다. ':'')+(e instanceof Error?e.message:'저장 실패'));
    }finally{setBusy(false)}
  }
  async function download(){
    setBusy(true);setError('');
    try{
      const {Document,Packer,Paragraph,TextRun,HeadingLevel}=await import('docx');
      const value=(key:string)=>form.current!.querySelector<HTMLInputElement>('[name="'+key+'"]')!.value;
      const title=transcript?value('title').replace(/회의록/g,'녹취록'):value('title');
      const children=[new Paragraph({children:[new TextRun({text:title,bold:true,size:32,color:palette.default})],spacing:{after:120}}),new Paragraph({children:[new TextRun({text:[value('date'),r.area].filter(Boolean).join(' · '),color:palette.gray,size:20})],spacing:{after:240}})];
      function paragraph(runs:Run[],heading=false,summary=false,number?:string){
        const lines:InstanceType<typeof TextRun>[][]=[[]];
        if(number)lines[0].push(new TextRun({text:number+' ',bold:true,color:palette.default,size:26}));
        for(const run of runs)run.text.split('\n').forEach((text,i)=>{
          if(i)lines.push([]);
          if(text)lines.at(-1)!.push(new TextRun({text,bold:heading||run.bold,color:palette[run.color as Color]??palette.default,size:heading?26:22}));
        });
        for(const line of lines)children.push(new Paragraph({children:line,heading:heading?HeadingLevel.HEADING_2:undefined,keepNext:heading,spacing:{before:heading?260:0,after:120,line:340},...(summary?{shading:{fill:'FCEEF3'}}:{})}));
      }
      const seen=new Set<string>();
      for(const el of fields().filter(e=>!e.closest('[hidden]'))){
        const raw=read(el);
        if(!raw.length)continue;
        const runs=formatDocumentRuns(raw.map(p=>p.text).join(''),raw,seen);
        const group=groups.find(g=>g.key===el.dataset.block);
        paragraph(runs,el.dataset.heading==='true',!!group?.summary,group?.number);
      }
      const link=document.createElement('a');
      link.href=URL.createObjectURL(await Packer.toBlob(new Document({sections:[{children}]})));
      const date=value('date');
      const kind=transcript?'원본녹취록':'회의록';
      const name=title.replace(/^\d{4}-\d{2}-\d{2}[ _-]*/,'').replace(/(?:원본\s*)?(?:녹취록|회의록)/g,'').trim().replace(/[^가-힣a-zA-Z0-9 _.-]/g,'_').replace(/^[ _.-]+|[ _.-]+$/g,'').slice(0,90);
      link.download=[date,name||'업무',kind].filter(Boolean).join('_')+'.docx';
      link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000);
    }catch{setError('다운로드에 실패했습니다.')}finally{setBusy(false)}
  }
  return <div ref={form} key={epoch} className="paperEditor" onInput={()=>setDirty(true)}>
    <style>{`
    .paperEditor{background:white;color:#1F2937;color-scheme:light;border-radius:12px;padding:12px;min-width:0}
    .paperEditor input{color:#1F2937;background:white;width:100%;border:1px solid #e2e7ee;border-radius:7px;padding:8px;font:inherit;min-width:0}
    .paperEditor button{font-size:13px;border-radius:7px;border:1px solid #dde4ec;padding:6px 9px;color:#30425b;background:white;cursor:pointer}
    .paperEditor button:disabled{opacity:.55}
    .paperEditor button[aria-pressed=true],.paperEditor button.save{background:#245bc9;color:white}
    .paperEditor .tools{position:sticky;top:0;z-index:3;background:white;padding:9px 0;border-block:1px solid #e4e9ef}
    .paperEditor .line{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
    .paperEditor [data-block]{padding:5px 6px;white-space:pre-wrap;overflow-wrap:anywhere;font-size:15px;line-height:1.85;min-height:32px;outline:none;border-radius:5px;color:#1F2937}
    .paperEditor [data-block]:focus{box-shadow:0 0 0 2px #9abefc;background:#f9fbff}
    .paperEditor [data-heading=true]{font-size:18px;margin-top:22px;padding-top:4px;padding-bottom:4px}
    .paperEditor section[data-summary=true] [data-block]{background:#FCEEF3;border-color:#f4d6e1}
    .paperEditor .section-number{font-size:18px;font-weight:700;color:#1F2937;flex:none}
    .paperEditor [data-heading=true] *{font-weight:700!important}
    .paperEditor [data-block]:empty:before{content:'본문 입력';color:#6B7280;pointer-events:none}
    .paperEditor [data-heading=false]{border:1px solid #e5e7eb;padding:12px;min-height:64px;margin-top:6px;margin-bottom:10px;border-radius:7px}
    `}</style>
    <div className="line">
      <input aria-label="제목" name="title" defaultValue={meta.title} disabled={busy} style={{flex:'1 1 135px',fontSize:17,fontWeight:700}}/>
      <button style={{color:'#1565C0',display:'flex',alignItems:'center',gap:5}} disabled={busy||!r.bodyComplete} onClick={download}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/></svg>다운로드</button>
    </div>
    <div className="line" style={{margin:'10px 0'}}>
      <input aria-label="업무일" type="date" name="date" style={{width:155,color:'#6B7280'}} disabled={busy} defaultValue={meta.date}/>
      {split&&['회의록','녹취록'].map((v,i)=><button key={v} aria-pressed={part===i} onClick={()=>select(i)}>{v}</button>)}
    </div>
    <div hidden={split&&transcript} style={{color:'#6B7280'}}>
      {r.fields['일정 연결']}
    </div>
    <div className="tools">
      <div className="line" onMouseDown={e=>e.preventDefault()}>
        {(Object.keys(palette) as Color[]).map(k=><button key={k} disabled={busy} aria-label={labels[k]} title={labels[k]} onClick={()=>format(palette[k])} style={{background:'#'+palette[k],width:24,height:24,borderRadius:20}}/>)}
        <button disabled={busy} onClick={()=>format()}><b>굵게</b></button>
        <button disabled={busy} onClick={()=>{
          const el=fields().find(e=>e.contains(getSelection()?.anchorNode||null));
          if(!el)return setError('자동 강조할 항목을 먼저 선택하세요.');
          draw(el,automatic(read(el).map(p=>p.text).join('')));mark(el);setError('');
        }}>항목 자동 강조</button>
        <button className="save" disabled={busy||!dirty} onClick={()=>save()}>{busy?'처리 중…':'저장'}</button>
        {dirty&&<button disabled={busy} onClick={()=>{if(confirmLeave())restore(record)}}>취소</button>}
      </div>
      {error&&<div role="alert" style={{color:'#C62828'}}>{error}</div>}
    </div>
    <p style={{fontSize:12,color:'#6B7280'}}>항목별로 여러 줄을 한 번에 수정하거나 지울 수 있습니다.</p>
    {!r.bodyComplete&&<p role="alert">본문 일부만 불러왔습니다. 전체 내용은 Notion에서 확인하세요.</p>}
    {groups.map(g=><section key={g.key} data-summary={g.summary||undefined} hidden={g.hidden||deleted.has(g.key)}>
      {g.number&&<span className="section-number" aria-hidden="true">{g.number}</span>}
      <div role="textbox" aria-label={g.label} aria-multiline data-block={g.key} data-heading={g.heading} contentEditable={!busy}
        ref={el=>{
          if(!el||el.dataset.ready)return;
          el.dataset.ready='1';
          draw(el,groupRuns(g.rows));
        }}
        onInput={e=>mark(e.currentTarget)}
        onDrop={e=>e.preventDefault()}
        onPaste={e=>{e.preventDefault();document.execCommand('insertText',false,e.clipboardData.getData('text/plain'))}}
        onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();document.execCommand('insertLineBreak')}}}/>
      {!g.heading&&(g.after||g.rows.length>0)&&!(split&&g.after===r.blocks[pivot].id)&&<div style={{textAlign:'right'}}>
        <button type="button" disabled={busy||!r.bodyComplete} style={{border:0,color:'#C62828',fontSize:12}} onClick={()=>{
          const title=fields().find(el=>el.dataset.block===g.after)?.textContent?.trim()||'본문';
          if(!confirm('「'+title+'」 항목을 삭제할까요? 소제목과 바로 아래 편집칸이 함께 사라집니다. 저장 전에는 취소할 수 있습니다.'))return;
          const next=new Set(deleted);
          if(g.after)next.add(g.after);
          next.add(g.key);setDeleted(next);setDirty(true);setError('');
        }}>항목 삭제</button>
      </div>}
    </section>)}
    <button disabled={busy} style={{color:'#C62828',marginTop:22}} onClick={()=>save(true)}>기록 전체 삭제</button>
  </div>
}
