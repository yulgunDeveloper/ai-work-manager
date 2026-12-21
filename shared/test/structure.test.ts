import { describe, expect, it } from 'vitest';
import { cycleState, fileNote, parseStructure, structState, structureProgress } from '../src/structure.ts';

describe('코드 구조도 글 읽기', () => {
  it('reads root, groups and file boxes with their state', () => {
    const s = parseStructure('# ai-agent-lab\r\n\r\n## 공통 기반\nmain.py | 완료 | 실행\n- llm.py | 완료 · Qwen\n## 문서 준비\nretriever.py | 지금 | 저장과 검색\ningest.py | 다음 | 한 번에 실행\nrag.py');
    expect(s.root).toBe('ai-agent-lab');
    expect(s.groups.map((g) => g.name)).toEqual(['공통 기반', '문서 준비']);
    expect(s.groups[0].files[1]).toMatchObject({ name: 'llm.py', label: '완료 · Qwen', desc: '', state: 'done' });
    expect(s.groups[1].files.map((f) => f.state)).toEqual(['now', 'later', 'later']);
  });
  it('puts files written before any group into one unnamed group, and keeps extra bars in the description', () => {
    const s = parseStructure('a.ts | 진행 중 | x | y');
    expect(s.groups).toEqual([{ name: '', files: [{ name: 'a.ts', label: '진행 중', desc: 'x | y', state: 'now', line: 0 }] }]);
  });
  it('a click cycles 대기 → 진행 중 → 완료 → 대기 on that line only, keeping other words', () => {
    const text = '# app\n## 묶음\n- rag.py | 7단계 | 답변 생성\nllm.py | 완료 · Qwen\nx.py';
    const one = cycleState(text, 2);
    expect(one.split('\n')[2]).toBe('- rag.py | 진행중 | 7단계 · 답변 생성');
    expect(one.split('\n').filter((_, i) => i !== 2)).toEqual(text.split('\n').filter((_, i) => i !== 2));
    const two = cycleState(one, 2);
    expect(two.split('\n')[2]).toBe('- rag.py | 완료 | 7단계 · 답변 생성');
    expect(cycleState(two, 2).split('\n')[2]).toBe('- rag.py | 대기 | 7단계 · 답변 생성');
    expect(cycleState(text, 3).split('\n')[3]).toBe('llm.py | 대기 | Qwen');
    expect(cycleState(text, 4).split('\n')[4]).toBe('x.py | 진행중');
    expect(cycleState('ingest.py | 다음 | 한 번에 실행', 0)).toBe('ingest.py | 진행중 | 한 번에 실행');
    expect(cycleState(text, 0)).toBe(text); // 파일 줄이 아니면 그대로
    expect(parseStructure(text).groups[0].files.map((f) => f.line)).toEqual([2, 3, 4]);
  });
  it('the box always shows one of the three words; other words in the state slot move to the note', () => {
    const f = parseStructure('a | 7단계 | 답변\nb | 완료 · Qwen\nc | 지금\nd').groups[0].files;
    expect(f.map((x) => x.state)).toEqual(['later', 'done', 'now', 'later']);
    expect(f.map(fileNote)).toEqual(['7단계 · 답변', 'Qwen', '', '']);
  });
  it('progress counts finished boxes over all boxes; none → null', () => {
    expect(structureProgress('# a\n## g\nx | 완료\ny | 진행중\nz')).toEqual({ done: 1, total: 3 });
    expect(structureProgress('# only root\n## empty group')).toBeNull();
    expect(structureProgress('')).toBeNull();
  });
  it('classifies states', () => {
    expect(['완료', '지금', '진행', '7단계', '', '미완료'].map(structState)).toEqual(['done', 'now', 'now', 'later', 'later', 'later']);
  });
});
