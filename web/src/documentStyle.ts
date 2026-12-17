/** Document policy v2. Only rendering/explicit formatting changes; source text is never rewritten. */
export type Run = { text: string; color: string; bold: boolean };
export const palette = { pink: 'C2185B', red: 'C62828', gray: '6B7280', default: '1F2937' } as const;
export type Color = keyof typeof palette;
export const labels: Record<Color,string> = { pink:'핵심·결정', red:'위험·주의', gray:'보조 정보', default:'본문' };
export const colorName = (hex?: string): Color => (Object.keys(palette) as Color[]).find(k=>palette[k]===hex) ?? 'default';
export const plain = (text:string):Run => ({text,color:'default',bold:false});
const warning = /\[청취 불가\]|⚠️?|(?:위험|오류|주의사항|금지사항|실패|장애)(?:\s*(?:발생|확인|가능성|원인|대응|방지|사항))?|금지(?=\s|[.:：]|$)/gu;
const decision = /(?:최종|핵심|주요)\s*(?:결정|요구사항)|결정\s*사항|확정\s*사항|중요\s*(?:사항|요구사항)|핵심\s*요약|반드시/gu;
const auxiliary = /(?:\d{4}[-./년]\s*)?\d{1,2}[-./월]\s*\d{1,2}일?(?!\d)|\d{1,2}:\d{2}(?::\d{2})?|(?:오전|오후)?\s*\d{1,2}시(?:\s*\d{1,2}분)?|^(?:출처|작성자|일시|일자|날짜|참고 자료)\s*[:：].*$/gu;
const terms = /\b(?:API|LLM|MCP|AI|EMS|SQL|GPU|CPU|SCADA|VPN|EDR|DRM|RAG|LoRA|JSON|HTTP|HTTPS|TypeScript|React|Python|Java)\b|인공지능|기계학습|데이터베이스/gu;
const labelsPattern = /(?:화자|발언자|Speaker)\s*(?:\d+|[A-Z])|(?:^|[\s【\[])[가-힣]{2,4}\s*(?:부장|팀장|실장|과장|차장|대리|책임|선임)님?(?=\s*[:：\]】]|\t)/gu;
// Legacy stored Notion annotations: keep semantic red/pink, neutralize other colors.
// For old emphasis on technical terms, use neutral bold instead of old green/blue.
function legacy(run: Run): Run {
  const original = run.color.replace(/_background$/, '');
  const color = original === 'red' || original === 'pink' || original === 'gray' ? original : 'default';
  return { text: run.text, color, bold: color==='red'||color==='pink'||(color==='default' && run.bold && !['orange','yellow','brown','purple'].includes(original)) };
}
type Candidate = {start:number;end:number;color:Color;priority:number;bold:boolean};
export function formatDocumentRuns(value:string, stored?:Run[], seen = new Set<string>(), automatic=true): Run[] {
  const output:Run[]=[];
  const push=(r:Run)=>{
    if(!r.text)return;
    const last=output.at(-1);
    if(last&&last.color===r.color&&last.bold===r.bold)last.text+=r.text;
    else output.push(r);
  };
  const source=stored?.map(legacy)??[];
  const valid=source.map(r=>r.text).join('')===value;
  // Each source line is a display paragraph. Select at most two colored emphases;
  // warnings always outrank decisions, including legacy annotations.
  let offset=0;
  for(const [index,line] of value.split('\n').entries()) {
    if(index)push(plain('\n'));
    const color:Color[]=Array(line.length).fill('default');
    const bold:boolean[]=Array(line.length).fill(false);
    const candidates:Candidate[]=[];
    const add=(start:number,end:number,c:Color,priority:number,b=true)=>{
      if(start>=end)return;
      candidates.push({start,end,color:c,priority,bold:b});
    };
    if(valid){let pos=0;for(const r of source){
      const start=Math.max(0,pos-offset),end=Math.min(line.length,pos+r.text.length-offset);pos+=r.text.length;
      if(start>=end)continue;
      if(r.color==='red'||r.color==='pink'){
        // Don't color an entire legacy sentence/paragraph; automatic keywords can still be emphasized.
        if(end-start<=Math.min(36,line.length<=16?line.length:Math.max(4,Math.floor(line.length*.65))))add(start,end,r.color,r.color==='red'?3:1);
      }else if(r.color==='gray')for(let i=start;i<end;i++)color[i]='gray';
      else if(r.bold) for(let i=start;i<end;i++)bold[i]=true;
    }}
    const matches=(re:RegExp,fn:(m:RegExpMatchArray)=>void)=>{for(const m of line.matchAll(re))fn(m)};
    if(automatic){
      matches(warning,m=>add(m.index!,m.index!+m[0].length,'red',4));
      matches(decision,m=>add(m.index!,m.index!+m[0].length,'pink',2));
    }
    // Only the first occurrence of each known term is bold, never colored.
    matches(terms,m=>{const first=!seen.has(m[0]);seen.add(m[0]);for(let i=m.index!;i<m.index!+m[0].length;i++){color[i]='default';bold[i]=first;}});
    matches(labelsPattern,m=>{for(let i=m.index!;i<m.index!+m[0].length;i++)bold[i]=true;});
    const meta=new Set<number>();
    matches(auxiliary,m=>{for(let i=m.index!;i<m.index!+m[0].length;i++){meta.add(i);color[i]='gray';bold[i]=false;}});
    let emphasis=0;
    const picked=new Set<number>();
    for(const c of candidates.sort((a,b)=>b.priority-a.priority||a.start-b.start||b.end-a.end)){
      if(emphasis>=2)break;
      if(Array.from({length:c.end-c.start},(_,i)=>i+c.start).some(i=>picked.has(i)||meta.has(i)))continue;
      for(let i=c.start;i<c.end;i++){color[i]=c.color;bold[i]=c.bold;picked.add(i)}
      emphasis++;
    }
    for(let i=0,j=0;i<line.length;i=j){j=i+1;while(j<line.length&&color[j]===color[i]&&bold[j]===bold[i])j++;push({text:line.slice(i,j),color:color[i],bold:bold[i]});}
    offset+=line.length+1;
  }
  return output;
}
export const isSummary = (text: string) => /^(?:[\s#\d.📌❗✅]*)(?:핵심\s*요약|요약|결론)\s*[:：]?\s*$/u.test(text.trim());
export const isHeading = (text:string) => /^(?:[\s#\d.📌❗✅]*)(?:중요\s*사항|핵심\s*요약|요약|결론|할\s*일|결정\s*사항|주요\s*논의|미결\s*사항|확인\s*필요\s*사항|후속\s*조치|사용자\s*담당\s*업무|기타\s*담당자\s*업무|전문용어(?:\s*및\s*영어\s*약어)?)(?:\s*[:：])?\s*$/u.test(text.trim());
/** Old decorative prefixes in authored notes (never called for verbatim transcripts). */
export function normalizeDocumentMarkers(value:string):string {
  return value.replace(/^([ \t]*)(?:📌|❗)[ \t]*/gmu,'$1')
    .replace(/^([ \t]*)(?:✅|☑(?!️))[ \t]*/gmu,'$1☑️ ')
    .replace(/^([ \t]*)⚠(?!️)[ \t]*/gmu,'$1⚠️ ');
}
