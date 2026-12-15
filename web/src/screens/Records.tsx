import { confirmLeave, useUnsaved } from './useUnsaved.ts';
import { useRef,useState, type FormEvent } from 'react';
import { RECORD_LABEL, type RecordItem, type RecordKind } from '@awm/shared';
import { api, ApiError } from '../api.ts';
import { useQuery } from '../query.ts';
import { go, type RecordSub, type Route } from '../router.ts';
import { useApi, useApp } from '../state.tsx';
import { Empty, ErrorNote, Skeleton, SourceLink } from '../ui.tsx';
import { IconBack, IconSearch } from '../icons.tsx';

const emphasis = [
  ['000000', /(?:\d{4}[-./년]\s*)?\d{1,2}[-./월]\s*\d{1,2}일?|\d{1,2}:\d{2}(?::\d{2})?|(?:오전|오후)?\s*\d{1,2}시(?:\s*\d{1,2}분)?/g],
  ['C62828', /위험|오류|금지|주의사항|장애|실패|⚠️?/g],
  ['C2410C', /담당자?|기한|마감|후속 조치|조치 필요|실행 업무|☐/g],
  ['C2185B', /❗|📌|결정 사항|결정사항|핵심 결정|최종 결정|반드시|확정 사항|중요 사항|핵심 요약/g],
  ['15803D', /\b(?:[A-Z]{2,}[0-9]*|TypeScript|React|Python|Java)\b|인공지능|기계학습|데이터베이스/g],
  ['1565C0', /전력 AI|Notion|Cloudflare|GitHub|한국전력공사|전력거래소/g],
  ['1565C0', /(?:화자|발언자|참석자|Speaker)\s*(?:\d+|[A-Z])|(?:^|[\s【\[])[가-힣]{2,4}\s*(?:부장|팀장|실장|과장|차장|대리|책임|선임)님?(?=\s*[:：\]】]|\t)|^(?!일시|기한|결정|회의|안건|담당|장소|시간|일정|주제|요약|내용|참석|중요)[가-힣]{2,4}(?=\s*[:：](?:\s|$))/gm],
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
    <strong key={i} style={{color:color==='1565C0'?'light-dark(#1565C0, #91caff)':'#'+color,colorScheme:'light dark',fontWeight:700}}>{text}</strong>:text) : value;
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
  const meetings = tab.sub === 'meetings'||tab.sub==='transcripts';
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
      {!r ? q.loading && <Skeleton rows={6}/> : meeting ? <Editor record={r} base={base}/> : <><h2>{r.title}</h2>
          {r.fields['신뢰 상태'] === 'AI 보충' && <p className="callout warn"><span>AI 보충</span>회사에서 확인된 사실이 아니라 AI가 보충한 설명입니다.</p>}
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
    </article>
  );
}

type Run={text:string;color:string;bold:boolean};
const palette:Record<string,string>={pink:'C2185B',green:'15803D',blue:'1565C0',orange:'C2410C',red:'C62828',purple:'7635A5',brown:'81512E',yellow:'977100',gray:'596579',default:'000000'};
const labels=['핵심·결정','기술 용어','화자·기관','담당·기한','위험·오류','보라','갈색','노랑','회색','검정'];
const colorName=(hex?:string)=>Object.keys(palette).find(k=>palette[k]===hex)||'default';
function automatic(text:string):Run[]{
  return segments(text).map(p=>({text:p.text,color:colorName(p.color),bold:!!p.color&&p.color!=='000000'}));
}
function draw(el:HTMLElement,runs:Run[]){
  el.replaceChildren(...runs.map(r=>{
    const node=document.createElement('span');
    node.style.color='#'+(palette[r.color]||'000000');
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
type Section={key:string;rows:Row[];heading:boolean;after?:string;hidden:boolean;label:string};
function sections(r:RD,pivot:number,transcript:boolean){
  const result:Section[]=[];
  function part(rows:Row[],hidden:boolean,key:string){
    let title:Row|undefined,body:Row[]=[];
    function flush(){
      if(!body.length&&!title&&rows.some(b=>b.type!=='divider'))return;
      const label=title?.text.split('\n')[0]||'본문';
      if(title?.text.includes('\n')){
        const runs=rowRuns(title);
        body.unshift({...title,text:title.text.slice(label.length+1),runs:sliceRuns(runs,label.length+1)});
        title={...title,text:label,runs:sliceRuns(runs,0,label.length)};
      }
      if(title)result.push({key:title.id,rows:[title],heading:true,hidden,label:'소제목'});
      result.push({
        key:body.length?'body-'+body[0].id:'new-'+(title?.id||key),rows:body,heading:false,hidden,after:title?.id,label:label+' 내용'
      });
      body=[];
    }
    for(const b of rows){
      if(b.type==='divider')continue;
      if(b.type.startsWith('h')||/^(?:❗|📌|✅)?\s*(?:중요\s*사항|핵심\s*요약|할\s*일|결정\s*사항)[:：]?$/.test(b.text.trim())){
        flush();title=b;
      }else body.push(b);
    }
    flush();
  }
  if(pivot>0||pivot===0&&r.title.includes('회의록')){
    part(r.blocks.slice(0,pivot),transcript,'minutes');
    part(r.blocks.slice(pivot),!transcript,'transcript');
  }else part(r.blocks,false,'end');
  return result;
}
const plain=(text:string):Run=>({text,color:'default',bold:false});
const prefixOf=(b:Row)=>b.type==='todo'?(b.checked?'☑ ':'☐ '):b.type==='li'?'• ':'';
function rowRuns(b:Row){
  const styled=b.runs?.some(p=>p.color!=='default'||p.bold);
  return styled&&b.runs?b.runs.map(p=>({...p,color:p.color.replace('_background','')})):automatic(b.text);
}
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
  const groups=sections(r,pivot,transcript);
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
    if(!color||(color!=='000000')!==document.queryCommandState('bold'))document.execCommand('bold');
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
      const {Document,Packer,Paragraph,TextRun}=await import('docx');
      const value=(key:string)=>form.current!.querySelector<HTMLInputElement>('[name="'+key+'"]')!.value;
      const title=transcript?value('title').replace(/회의록/g,'녹취록'):value('title');
      const children=[new Paragraph({children:[new TextRun({text:title,bold:true,size:32})]}),new Paragraph([value('date'),r.area].filter(Boolean).join(' · '))];
      function paragraph(runs:Run[],heading=false){
        const lines:InstanceType<typeof TextRun>[]=[];
        for(const run of runs)run.text.split('\n').forEach((text,i)=>lines.push(new TextRun({text,break:i?1:0,bold:heading||run.bold,color:palette[run.color],size:heading?26:21})));
        children.push(new Paragraph({children:lines,spacing:{after:120}}));
      }
      for(const el of fields().filter(e=>!e.closest('[hidden]'))){
        const runs=read(el);
        if(!runs.length)continue;

        paragraph(runs,el.dataset.heading==='true');
      }
      const link=document.createElement('a');
      link.href=URL.createObjectURL(await Packer.toBlob(new Document({sections:[{children}]})));
      link.download=title.replace(/[^가-힣a-zA-Z0-9 _.-]/g,'_').slice(0,110)+'.docx';
      link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000);
    }catch{setError('다운로드에 실패했습니다.')}finally{setBusy(false)}
  }
  return <div ref={form} key={epoch} className="paperEditor" onInput={()=>setDirty(true)}>
    <style>{`
    .paperEditor{background:white;color:#192637;color-scheme:light;border-radius:12px;padding:12px;min-width:0}
    .paperEditor input{color:#111;background:white;width:100%;border:1px solid #e2e7ee;border-radius:7px;padding:8px;font:inherit;min-width:0}
    .paperEditor button{font-size:13px;border-radius:7px;border:1px solid #dde4ec;padding:6px 9px;color:#30425b;background:white;cursor:pointer}
    .paperEditor button:disabled{opacity:.55}
    .paperEditor button[aria-pressed=true],.paperEditor button.save{background:#245bc9;color:white}
    .paperEditor .tools{position:sticky;top:0;z-index:3;background:white;padding:9px 0;border-block:1px solid #e4e9ef}
    .paperEditor .line{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
    .paperEditor [data-block]{padding:5px 6px;white-space:pre-wrap;overflow-wrap:anywhere;font-size:15px;line-height:1.8;min-height:32px;outline:none;border-radius:5px;color:black}
    .paperEditor [data-block]:focus{box-shadow:0 0 0 2px #9abefc;background:#f9fbff}
    .paperEditor [data-heading=true]{font-size:18px;margin-top:14px}
    .paperEditor [data-heading=true] *{font-weight:700!important}
    .paperEditor [data-block]:empty:before{content:'본문 입력';color:#687990;pointer-events:none}
    .paperEditor [data-heading=false]{border:1px solid #d5dce7;padding:12px;min-height:64px;margin-top:6px;border-radius:9px}
    `}</style>
    <div className="line">
      <input aria-label="제목" name="title" defaultValue={meta.title} disabled={busy} style={{flex:'1 1 135px',fontSize:17,fontWeight:700}}/>
      <button style={{color:'#1565C0',display:'flex',alignItems:'center',gap:5}} disabled={busy||!r.bodyComplete} onClick={download}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/></svg>다운로드</button>
    </div>
    <div className="line" style={{margin:'10px 0'}}>
      <input aria-label="업무일" type="date" name="date" style={{width:155}} disabled={busy} defaultValue={meta.date}/>
      {split&&['회의록','녹취록'].map((v,i)=><button key={v} aria-pressed={part===i} onClick={()=>select(i)}>{v}</button>)}
    </div>
    <div hidden={split&&transcript}>
      {r.fields['일정 연결']}
    </div>
    <div className="tools">
      <div className="line" onMouseDown={e=>e.preventDefault()}>
        {Object.values(palette).map((c,i)=><button key={c} disabled={busy} aria-label={labels[i]} title={labels[i]} onClick={()=>format(c)} style={{background:'#'+c,width:24,height:24,borderRadius:20}}/>)}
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
    <p style={{fontSize:12,color:'#54657c'}}>항목별로 여러 줄을 한 번에 수정하거나 지울 수 있습니다.</p>
    {!r.bodyComplete&&<p role="alert">본문 일부만 불러왔습니다. 전체 내용은 Notion에서 확인하세요.</p>}
    {groups.map(g=><section key={g.key} hidden={g.hidden||deleted.has(g.key)}>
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
        <button type="button" disabled={busy||!r.bodyComplete} style={{border:0,color:'#9d3434',fontSize:12}} onClick={()=>{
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
