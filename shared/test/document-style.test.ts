import { describe, it, expect } from 'vitest';
import { formatDocumentRuns, normalizeDocumentMarkers, palette, type Run } from '../../web/src/documentStyle.ts';
const join=(runs:Run[])=>runs.map(r=>r.text).join('');
describe('document policy',()=>{
  it('preserves text and original line breaks, with only the four policy colors',()=>{
    const text='화자 1: 2026-12-17 09:05\nLLM과 API를 확인했습니다. 오류 발생 및 결정 사항';
    const runs=formatDocumentRuns(text);
    expect(join(runs)).toBe(text);
    expect(runs.every(r=>Object.keys(palette).includes(r.color))).toBe(true);
    expect(runs.find(r=>r.text.includes('2026-12-17'))?.color).toBe('gray');
    expect(runs.some(r=>r.text.includes('화자 1')&&r.bold&&r.color==='default')).toBe(true);
  });
  it('limits colored emphasis to two per line, with warnings ahead of decisions',()=>{
    const runs=formatDocumentRuns('핵심 결정 / 중요 사항 / 오류 발생 / 위험 가능성');
    expect(runs.filter(r=>r.color==='red'||r.color==='pink')).toHaveLength(2);
    expect(runs.filter(r=>r.color==='pink')).toHaveLength(0);
    expect(runs.filter(r=>r.color==='red').every(r=>r.bold)).toBe(true);
  });
  it('neutralizes old green, blue, orange, and background annotations, and bolds first known term only',()=>{
    const source:Run[]=[{text:'LLM',color:'green',bold:true},{text:' / ',color:'orange',bold:true},{text:'LLM',color:'blue_background',bold:true}];
    const runs=formatDocumentRuns(join(source),source);
    expect(join(runs)).toBe(join(source));
    expect(runs.filter(r=>r.text==='LLM'&&r.bold)).toHaveLength(1);
    expect(runs.every(r=>r.color==='default')).toBe(true);
  });
  it('normalizes decorative markers only for authored notes when explicitly invoked',()=>{
    expect(normalizeDocumentMarkers('📌 결정 사항\n✅ 완료\n⚠ 주의\n❓ 확인')).toBe('결정 사항\n☑️ 완료\n⚠️ 주의\n❓ 확인');
    expect(join(formatDocumentRuns('📌 원문\n✅ 발언'))).toBe('📌 원문\n✅ 발언');
  });
});
