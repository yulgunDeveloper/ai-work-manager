/**
 * 프로젝트 코드 구조도. 코드와 연결하지 않고, 사람이 적은 글을 그림으로 바꾼다.
 * 글 형식(한 줄에 하나):
 *   # 최상위 이름            → 맨 위 상자
 *   ## 묶음 이름             → 묶음(열)
 *   파일명 | 상태 | 설명      → 묶음 안의 상자. 상태가 '완료'로 시작하면 완료, '지금'·'진행'이면 진행중, 그 밖(대기, 7단계 등)은 대기
 * 화면에는 상태를 늘 대기·진행중·완료 세 단어로만 쓰고, 상태 칸의 다른 말은 설명 앞에 붙인다(fileNote).
 * 화면에서 상자를 누르면 대기 → 진행중 → 완료 → 대기 순으로 상태 칸만 바뀐다(cycleState).
 */
export type StructState = 'done' | 'now' | 'later';
export interface StructFile { name: string; label: string; desc: string; state: StructState; /** 글에서 몇째 줄(0부터) */ line: number }
export interface StructGroup { name: string; files: StructFile[] }
export interface Structure { root: string; groups: StructGroup[] }
export interface StructureDoc { text: string; version: string }

export const STRUCTURE_MAX = 8000;
export const STRUCTURE_HEADING = '코드 구조';
export const STRUCTURE_STATE_LABEL: Record<StructState, string> = { done: '완료', now: '진행중', later: '대기' };

export const STRUCTURE_SAMPLE = `# ai-agent-lab
## 공통 기반
main.py | 완료 | 실행
config.py | 완료 | 환경 설정
## 문서 준비
retriever.py | 진행중 | 저장과 검색
ingest.py | 대기 | 한 번에 실행
## 답변 기능
rag.py | 대기 | 답변 생성`;

export function structState(label: string): StructState {
  const l = label.trim();
  if (l.startsWith('완료')) return 'done';
  if (l.startsWith('지금') || l.startsWith('진행')) return 'now';
  return 'later';
}

export function parseStructure(text: string): Structure {
  const out: Structure = { root: '', groups: [] };
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    if (/^#\s/.test(line) || line === '#') { out.root = line.replace(/^#\s*/, ''); continue; }
    if (line.startsWith('##')) { out.groups.push({ name: line.replace(/^#+\s*/, ''), files: [] }); continue; }
    const [name = '', label = '', ...rest] = line.replace(/^[-*]\s+/, '').split('|').map((s) => s.trim());
    if (!name) continue;
    if (!out.groups.length) out.groups.push({ name: '', files: [] });
    out.groups[out.groups.length - 1].files.push({ name, label, desc: rest.join(' | '), state: structState(label), line: i });
  }
  return out;
}

const NEXT: Record<StructState, StructState> = { later: 'now', now: 'done', done: 'later' };
const STATE_LEAD = /^(완료|대기|다음|이후|진행\s*중|진행|지금)(?=$|[\s·:\-])[\s·:\-]*/;

/** 한 줄의 상태를 다음 단계로 바꾼 글. 상태 칸에 '7단계'처럼 다른 말이 있으면 설명 앞으로 옮겨 잃지 않는다. */
export function cycleState(text: string, line: number): string {
  const lines = text.split(/\r?\n/);
  const file = parseStructure(text).groups.flatMap((g) => g.files).find((f) => f.line === line);
  if (!file) return text;
  const desc = fileNote(file);
  const indent = /^\s*(?:[-*]\s+)?/.exec(lines[line])![0];
  lines[line] = `${indent}${file.name} | ${STRUCTURE_STATE_LABEL[NEXT[file.state]]}${desc ? ` | ${desc}` : ''}`;
  return lines.join('\n');
}

/** 상자 아래 설명: 상태 칸에서 상태 낱말을 뺀 나머지('7단계' 등)와 설명. */
export function fileNote(f: Pick<StructFile, 'label' | 'desc'>): string {
  return [f.label.trim().replace(STATE_LEAD, ''), f.desc].filter(Boolean).join(' · ');
}

/** 구조도 진행률: 완료 상자 수 ÷ 전체 상자 수. 상자가 없으면 null. */
export function structureProgress(text: string): { done: number; total: number } | null {
  const files = parseStructure(text).groups.flatMap((g) => g.files);
  return files.length ? { done: files.filter((f) => f.state === 'done').length, total: files.length } : null;
}
