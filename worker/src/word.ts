import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';

// Edit only regular Word text runs. Paragraphs, tabs, line breaks and fields
// delimit independent cells so an edit never reorders speakers or timestamps.
const part = 'word/document.xml';
const entities: Record<string,string> = {lt:'<',gt:'>',amp:'&',apos:"'",quot:'"'};
function decode(s:string) {
  return s.replace(/&(lt|gt|amp|apos|quot|#x[\da-fA-F]+|#\d+);/g, (_,k:string)=>
    entities[k] ?? String.fromCodePoint(k.startsWith('#x') ? parseInt(k.slice(2),16) : Number(k.slice(1))));
}
function encode(s:string) {
  return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}
type Run = {start:number; end:number; text:string};
export function openWord(bytes:Uint8Array) {
  let total=0, entries=0;
  const files=unzipSync(bytes,{filter(entry){
    total+=entry.originalSize;
    if(++entries>350 || total>12_000_000 || entry.originalSize>6_000_000 ||
       /(^\/|\\|(^|\/)\.\.(\/|$)|vbaProject|_xmlsignatures)/i.test(entry.name)) throw Error('Unsupported archive');
    return true;
  }});
  if(!files[part] || !files['[Content_Types].xml'] || files[part].length>3_000_000)throw Error('Unsupported file');
  const xml=strFromU8(files[part]);
  if(!xml.includes('<w:document') || /<!DOCTYPE|<w:(del|ins|moveFrom|moveTo)\b|\uFFFD/.test(xml))throw Error('Unsupported document');
  const groups:Run[][]=[];
  let group:Run[]=[];
  const flush=()=>{ if(group.length)groups.push(group); group=[]; };
  const tokens=/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<\/?w:(?:p|tab|br|cr|fldChar|instrText|hyperlink|drawing|sym)\b[^>]*>/g;
  for(const m of xml.matchAll(tokens)){
    if(m[1]===undefined){flush();continue}
    if(m[1])group.push({start:m.index!,end:m.index!+m[0].length,text:decode(m[1])});
  }
  flush();
  if(!groups.length||groups.length>4000)throw Error('No editable text');
  const cells=groups.map(g=>g.map(r=>r.text).join(''));
  const separators=groups.map((g,i)=>{
    const before=xml.slice(i?groups[i-1].at(-1)!.end:0,g[0].start);
    return /<w:pStyle[^>]+w:val="(?:Heading\d+|Title|제목[^"]*)"/i.test(before)?'heading':
      /<w:tab\s*\/>/.test(before)&&!before.includes('</w:p>')?'tab':'line';
  });
  return {cells,separators, patch(changes:Map<number,string>){
    const chunks:string[]=[];
    let cursor=0;
    for(let i=0;i<cells.length;i++){
      const next=changes.get(i),old=cells[i];
      if(next===undefined || old===next)continue;
      // Preserve formatting before and after the edit, even across run boundaries.
      let a=0,b=0;
      while(a<Math.min(next.length,old.length)&&next[a]===old[a])a++;
      if(a && /[\uD800-\uDBFF]/.test(old[a-1]))a--;
      while(b<Math.min(next.length,old.length)-a&&next[next.length-b-1]===old[old.length-b-1])b++;
      if(b && /[\uDC00-\uDFFF]/.test(old[old.length-b]))b--;
      let off=0, inserted=false;
      for(const run of groups[i]){
        const end=off+run.text.length;
        if(end>a && off<old.length-b || (!inserted && a===old.length && end===a) || (a===old.length-b && off===a)){
          const value=run.text.slice(0,Math.max(0,a-off))+(inserted?'':next.slice(a,next.length-b))+run.text.slice(Math.max(0,old.length-b-off));
          inserted=true;
          chunks.push(xml.slice(cursor,run.start),'<w:t xml:space="preserve">'+encode(value)+'</w:t>');
          cursor=run.end;
        }
        off=end;
      }
    }
    files[part]=strToU8(chunks.join('')+xml.slice(cursor));
    const updated=zipSync(files,{level:3});
    const check=openWord(updated).cells;
    if(check.length!==cells.length||cells.some((v,i)=>check[i]!== (changes.get(i)??v)))throw Error('Word validation failed');
    return updated;
  }};
}
