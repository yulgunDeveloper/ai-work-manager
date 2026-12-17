import { expect, it } from 'vitest';
import { setup } from './helpers.ts';
import { DS, d, sel, t } from '../src/testing/seed.ts';
import { RECORDS } from '../src/schema.ts';

it('reads and edits meeting records beyond the old 200-block limit without dropping text',async()=>{
  const {call,notion}=setup();
  const b=Array.from({length:225},(_,i)=>({type:'paragraph',paragraph:{rich_text:[{type:'text',text:{content:'발언 '+(i+1)}}]}}));
  const page=await notion.createPage(DS.journal,{
    [RECORDS.journal.title]:t('가상 회의록'),[RECORDS.journal.area]:sel('회사'),[RECORDS.journal.date]:d('2026-12-17')
  },b);
  const path='/api/records/'+page.id;
  const detail=await call('GET',path);
  expect(detail.status).toBe(200);
  expect(detail.json.data.bodyComplete).toBe(true);
  expect(detail.json.data.blocks.map((x:any)=>x.text)).toEqual(b.map(x=>x.paragraph.rich_text[0].text.content));
  const updated=await call('PATCH',path,{version:detail.json.data.version,title:'가상 장문 회의록'});
  expect(updated.status).toBe(200);
  expect(updated.json.data.bodyComplete).toBe(true);
  expect(updated.json.data.blocks).toHaveLength(225);
  expect(updated.json.data.blocks.at(-1).text).toBe('발언 225');
  expect(updated.json.data.title).toBe('가상 장문 회의록');
});
