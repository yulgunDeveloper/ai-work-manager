/**
 * Fictional sample data (가상 데이터) for tests and the local mock server. Not production data.
 * Mirrors the property names of the real Notion data sources.
 */
import { AREAS, CAL_SYNC, kstDate } from '@awm/shared';

/** Options exactly as they exist in the real Notion 업무 관리 DB (legacy values included). */
export const NOTION_STATUS_OPTIONS = ['INBOX', 'TODO', 'IN_PROGRESS', 'WAITING', 'HOLD', 'DONE', 'CANCELLED'];
export const NOTION_PRIORITY_OPTIONS = ['P0', 'P1', 'P2', 'P3', 'P4'];
import type { DataSources } from '../app.ts';
import { FakeNotion } from './fake-notion.ts';
import { PROJECT, RECORDS, TASK } from '../schema.ts';

export const DS: DataSources = {
  tasks: '00000000-0000-4000-9000-000000000001',
  projects: '00000000-0000-4000-9000-000000000002',
  journal: '00000000-0000-4000-9000-000000000003',
  decision: '00000000-0000-4000-9000-000000000005',
};

const areas = [...AREAS];
export function makeFake(): FakeNotion {
  const n = new FakeNotion();
  n.addDataSource(DS.tasks, {
    [TASK.title]: { type: 'title' }, [TASK.ref]: { type: 'unique_id' }, [TASK.area]: { type: 'select', options: areas },
    [TASK.priority]: { type: 'select', options: NOTION_PRIORITY_OPTIONS }, [TASK.status]: { type: 'status', options: NOTION_STATUS_OPTIONS },
    [TASK.important]: { type: 'checkbox' }, [TASK.requester]: { type: 'rich_text' }, [TASK.assignee]: { type: 'rich_text' },
    [TASK.doneCriteria]: { type: 'rich_text' }, [TASK.nextAction]: { type: 'rich_text' }, [TASK.waitReason]: { type: 'rich_text' },
    [TASK.calendarId]: { type: 'rich_text' }, [TASK.calSync]: { type: 'select', options: [...CAL_SYNC] }, [TASK.webKey]: { type: 'rich_text' },
    [TASK.requestedOn]: { type: 'date' }, [TASK.due]: { type: 'date' }, [TASK.followUp]: { type: 'date' }, [TASK.doneOn]: { type: 'date' },
    [TASK.project]: { type: 'relation' }, [TASK.journals]: { type: 'relation' }, [TASK.decisions]: { type: 'relation' },
    [TASK.parent]: { type: 'relation' }, [TASK.edited]: { type: 'last_edited_time' }, '지연 여부': { type: 'formula' },
  });
  n.addDataSource(DS.projects, {
    [PROJECT.title]: { type: 'title' }, '프로젝트 ID': { type: 'unique_id' }, [PROJECT.area]: { type: 'select', options: areas },
    [PROJECT.status]: { type: 'status', options: ['예정', '진행', '보류', '종료'] }, [PROJECT.purpose]: { type: 'rich_text' },
    [PROJECT.risk]: { type: 'rich_text' }, [PROJECT.nextGoal]: { type: 'rich_text' }, [PROJECT.start]: { type: 'date' }, [PROJECT.end]: { type: 'date' },
    [PROJECT.tasks]: { type: 'relation' }, [PROJECT.journals]: { type: 'relation' },
    [PROJECT.decisions]: { type: 'relation' }, [PROJECT.completion]: { type: 'formula' },
  });
  n.addDataSource(DS.journal, {
    [RECORDS.journal.title]: { type: 'title' }, [RECORDS.journal.area]: { type: 'select', options: areas }, [RECORDS.journal.date]: { type: 'date' },
    '핵심 요약': { type: 'rich_text' }, '중요사항': { type: 'rich_text' }, '일정 연결': { type: 'rich_text' }, '관련 프로젝트': { type: 'relation' },
    '관련 업무': { type: 'relation' }, '검토 필요': { type: 'checkbox' },
  });
  n.addDataSource(DS.decision, {
    [RECORDS.decision.title]: { type: 'title' }, '업무 영역': { type: 'select', options: areas }, '결정일': { type: 'date' },
    '상태': { type: 'select', options: ['논의 중', '확정', '변경', '철회'] }, '결정자': { type: 'rich_text' }, '결정 내용': { type: 'rich_text' },
    '결정 이유': { type: 'rich_text' }, '검토 대안': { type: 'rich_text' }, '재검토 조건': { type: 'rich_text' }, '관련 프로젝트': { type: 'relation' },
  });
  return n;
}

// write-format helpers
export const t = (s: string) => ({ title: [{ type: 'text', text: { content: s } }] });
export const r = (s: string) => ({ rich_text: [{ type: 'text', text: { content: s } }] });
export const sel = (s: string) => ({ select: { name: s } });
export const st = (s: string) => ({ status: { name: s } });
export const d = (s: string) => ({ date: { start: s } });
export const rel = (...ids: string[]) => ({ relation: ids.map((id) => ({ id })) });

const addDays = (day: string, n: number) => new Date(Date.parse(day + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);

/** Rich demo workspace for the mock server (all values fictional). */
export async function seedDemo(n: FakeNotion, today = kstDate()) {
  const p1 = await n.createPage(DS.projects, {
    [PROJECT.title]: t('API 구조 개선'), [PROJECT.area]: sel('회사'), [PROJECT.status]: st('진행'),
    [PROJECT.purpose]: r('응답 지연을 줄이고 유지보수 비용을 낮춘다'), [PROJECT.risk]: r('외부 연동 사양 미확정'),
    [PROJECT.nextGoal]: r('구조 분석 결과 공유'), [PROJECT.start]: d(addDays(today, -20)), [PROJECT.end]: d(addDays(today, 40)),
    [PROJECT.completion]: { formula: { type: 'number', number: 0.4 } },
  });
  await n.appendBlocks(p1.id, [
    { type: 'heading_3', heading_3: { rich_text: [{ type: 'text', text: { content: '코드 구조' } }] } },
    { type: 'code', code: { language: 'plain text', rich_text: [{ type: 'text', text: { content: [
      '# ai-agent-lab', '## 공통 기반', 'main.py | 완료 | 실행', 'config.py | 완료 | 환경 설정', 'llm.py | 완료 | Qwen 호출',
      '## 문서 준비', 'document_loader.py | 완료 | PDF 읽기', 'chunker.py | 완료 | 문서 자르기', 'embedding.py | 완료 | 글을 벡터로',
      'retriever.py | 지금 | 저장과 검색', 'ingest.py | 다음 | 한 번에 실행',
      '## 답변 기능', 'rag.py | 7단계 | 답변 생성', 'guardrails.py | 8단계 | 질문 제한', 'memory.py | 9단계 | 문맥 유지',
      'router.py | 10단계 | 의도 파악', 'agent.py | 11단계 | 전체 지휘',
    ].join('\n') } }] } },
  ]);
  const p2 = await n.createPage(DS.projects, {
    [PROJECT.title]: t('관리비 집행 점검'), [PROJECT.area]: sel('입대의'), [PROJECT.status]: st('진행'),
    [PROJECT.purpose]: r('분기 관리비 집행 내역 검토'), [PROJECT.nextGoal]: r('견적 비교표 완성'),
    [PROJECT.completion]: { formula: { type: 'string', string: '미산정' } },
  });
  const task = (title: string, o: Record<string, any>) => n.createPage(DS.tasks, { [TASK.title]: t(title), ...o }, [
    { type: 'heading_3', heading_3: { rich_text: [{ type: 'text', text: { content: '목적' } }] } },
    { type: 'paragraph', paragraph: { rich_text: [{ type: 'text', text: { content: '가상 데이터입니다.' } }] } },
    { type: 'heading_3', heading_3: { rich_text: [{ type: 'text', text: { content: '변경 이력' } }] } },
  ]);
  await task('서버 장애 원인 보고', { [TASK.area]: sel('회사'), [TASK.priority]: sel('P0'), [TASK.status]: st('IN_PROGRESS'), [TASK.important]: { checkbox: true },
    [TASK.requestedOn]: d(addDays(today, -6)), [TASK.nextAction]: r('로그 수집 후 원인 정리'), [TASK.due]: d(today), [TASK.requester]: r('팀장'), [TASK.assignee]: r('본인'), [TASK.project]: rel(p1.id) });
  await task('API 구조 분석 결과 공유', { [TASK.area]: sel('회사'), [TASK.priority]: sel('P1'), [TASK.status]: st('TODO'),
    [TASK.requestedOn]: d(addDays(today, -3)), [TASK.nextAction]: r('엔드포인트 목록 정리'), [TASK.doneCriteria]: r('분석 결과 공유'), [TASK.requester]: r('팀장'), [TASK.assignee]: r('본인'),
    [TASK.due]: d(addDays(today, 3)), [TASK.calSync]: sel('확인됨'), [TASK.calendarId]: r('evt_demo_1'), [TASK.project]: rel(p1.id) });
  await task('보안 점검표 제출', { [TASK.area]: sel('회사'), [TASK.priority]: sel('P2'), [TASK.status]: st('TODO'), [TASK.due]: d(addDays(today, -2)),
    [TASK.requestedOn]: d(addDays(today, -9)), [TASK.nextAction]: r('체크리스트 마지막 항목 확인') });
  await task('배포 스크립트 검토 회신', { [TASK.area]: sel('회사'), [TASK.priority]: sel('P2'), [TASK.status]: st('WAITING'), [TASK.assignee]: r('인프라팀'),
    [TASK.waitReason]: r('검토 의견 회신 대기'), [TASK.followUp]: d(addDays(today, 1)), [TASK.requestedOn]: d(addDays(today, -4)) });
  await task('회의록 템플릿 정리', { [TASK.area]: sel('회사'), [TASK.priority]: sel('P3'), [TASK.status]: st('TODO') });
  await task('누군가 API 문서를 정리해야 함', { [TASK.area]: sel('회사'), [TASK.priority]: sel('P2'), [TASK.status]: st('INBOX') });
  await task('엘리베이터 수리 견적 비교', { [TASK.area]: sel('입대의'), [TASK.priority]: sel('P1'), [TASK.status]: st('TODO'), [TASK.important]: { checkbox: true },
    [TASK.due]: d(today), [TASK.nextAction]: r('업체 3곳 견적 수령'), [TASK.project]: rel(p2.id) });
  await task('수광선 정기 모임 장소 예약', { [TASK.area]: sel('수광선'), [TASK.priority]: sel('P2'), [TASK.status]: st('TODO'), [TASK.due]: d(addDays(today, 6)) });
  await task('건강검진 예약', { [TASK.area]: sel('개인'), [TASK.priority]: sel('P2'), [TASK.status]: st('HOLD') });
  await task('주간 보고 작성', { [TASK.area]: sel('회사'), [TASK.priority]: sel('P2'), [TASK.status]: st('DONE'), [TASK.requestedOn]: d(addDays(today, -5)), [TASK.doneOn]: d(addDays(today, -1)) });

  for (let i = 0; i < 6; i++) {
    const day = addDays(today, -i);
    await n.createPage(DS.journal, {
      [RECORDS.journal.title]: t(`${day}_회사_업무일지`), [RECORDS.journal.area]: sel('회사'), [RECORDS.journal.date]: d(day),
      '핵심 요약': r(i === 0 ? 'API 구조 분석 착수, 장애 원인 1차 확인' : `업무 진행 기록 ${i}`), '관련 프로젝트': rel(p1.id),
    }, [
      { type: 'heading_2', heading_2: { rich_text: [{ type: 'text', text: { content: '📌 핵심 요약' } }] } },
      { type: 'paragraph', paragraph: { rich_text: [{ type: 'text', text: { content: '가상 일지 본문입니다.' } }] } },
    ]);
  }
  await n.createPage(DS.journal, {
    [RECORDS.journal.title]: t(`${today}_입대의_업무일지`), [RECORDS.journal.area]: sel('입대의'), [RECORDS.journal.date]: d(today),
    '핵심 요약': r('엘리베이터 수리 안건 논의'), '관련 프로젝트': rel(p2.id),
  });
  await n.createPage(DS.decision, {
    [RECORDS.decision.title]: t('API 버전 관리 방식'), '업무 영역': sel('회사'), '결정일': d(addDays(today, -5)), '상태': sel('확정'),
    '결정자': r('팀장'), '결정 내용': r('URL 경로에 버전 표기'), '결정 이유': r('클라이언트 캐시 호환'), '관련 프로젝트': rel(p1.id),
  });
  return { p1, p2 };
}
