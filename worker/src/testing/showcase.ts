/**
 * 로그인 전 예시 화면(체험 모드)에 넣는 가짜 데이터. 실제 업무와 무관한, 일반 개발자가 할 법한 내용만 둔다.
 * 영역은 회사·개인만 쓴다(그 밖의 영역 이름은 예시 화면에 나오지 않는다).
 * 테스트·로컬 목 서버용 데이터는 seed.ts(seedDemo)이고, 이 파일은 공개 예시 화면 전용이다.
 */
import { DS, d, r, rel, sel, st, t } from './seed.ts';
import type { FakeNotion } from './fake-notion.ts';
import { PROJECT, RECORDS, TASK } from '../schema.ts';

export const SHOWCASE_AREAS = ['회사', '개인'] as const;

const addDays = (day: string, n: number) => new Date(Date.parse(day + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const text = (s: string) => [{ type: 'text', text: { content: s } }];

const STRUCTURE = [
  '# search-chatbot',
  '## 공통 기반',
  'main.py | 완료 | 실행',
  'config.py | 완료 | 환경 설정',
  'llm_client.py | 완료 | 언어 모델 호출',
  '## 문서 준비',
  'loader.py | 진행중 | PDF·위키 읽기',
  'splitter.py | 대기 | 문서 자르기',
  'embedder.py | 대기 | 글을 벡터로',
  'vector_store.py | 대기 | 저장과 검색',
  'indexer.py | 대기 | 전체 색인 실행',
  '## 답변 기능',
  'retriever.py | 대기 | 관련 문서 찾기',
  'answer.py | 대기 | 답변 만들기',
  'guard.py | 대기 | 질문 제한',
  'history.py | 대기 | 대화 기억',
  'api.py | 대기 | 웹 API',
].join('\n');

export async function seedShowcase(n: FakeNotion, today: string) {
  const chatbot = await n.createPage(DS.projects, {
    [PROJECT.title]: t('사내 검색 챗봇'), [PROJECT.area]: sel('회사'), [PROJECT.status]: st('진행'),
    [PROJECT.purpose]: r('사내 문서를 찾아 질문에 답하는 챗봇을 만든다'), [PROJECT.risk]: r('문서별 열람 권한 구분 방식 미정'),
    [PROJECT.nextGoal]: r('검색 정확도 80% 달성'), [PROJECT.start]: d(addDays(today, -20)), [PROJECT.end]: d(addDays(today, 40)),
    [PROJECT.completion]: { formula: { type: 'number', number: 0.3 } },
  }, [
    { type: 'heading_3', heading_3: { rich_text: text('코드 구조') } },
    { type: 'code', code: { language: 'plain text', rich_text: text(STRUCTURE) } },
  ]);
  const payment = await n.createPage(DS.projects, {
    [PROJECT.title]: t('결제 API 리팩터링'), [PROJECT.area]: sel('회사'), [PROJECT.status]: st('진행'),
    [PROJECT.purpose]: r('결제 응답 시간을 줄이고 테스트를 보강한다'), [PROJECT.risk]: r('외부 결제사 점검 일정과 겹칠 수 있음'),
    [PROJECT.nextGoal]: r('v2 엔드포인트 스테이징 배포'), [PROJECT.start]: d(addDays(today, -35)), [PROJECT.end]: d(addDays(today, 10)),
    [PROJECT.completion]: { formula: { type: 'number', number: 0.5 } },
  });
  const blog = await n.createPage(DS.projects, {
    [PROJECT.title]: t('개인 기술 블로그'), [PROJECT.area]: sel('개인'), [PROJECT.status]: st('진행'),
    [PROJECT.purpose]: r('공부한 내용을 정리해 공개한다'), [PROJECT.nextGoal]: r('한 달에 글 두 편'),
    [PROJECT.completion]: { formula: { type: 'string', string: '미산정' } },
  });

  const task = (title: string, o: Record<string, any>) => n.createPage(DS.tasks, { [TASK.title]: t(title), ...o });
  await task('운영 서버 응답 지연 원인 분석', { [TASK.area]: sel('회사'), [TASK.priority]: sel('P0'), [TASK.status]: st('IN_PROGRESS'), [TASK.important]: { checkbox: true },
    [TASK.requestedOn]: d(addDays(today, -3)), [TASK.due]: d(today), [TASK.nextAction]: r('느린 쿼리 로그 확인'), [TASK.requester]: r('팀장'), [TASK.assignee]: r('본인'), [TASK.project]: rel(payment.id) });
  await task('PR #142 코드 리뷰', { [TASK.area]: sel('회사'), [TASK.priority]: sel('P1'), [TASK.status]: st('TODO'), [TASK.important]: { checkbox: true },
    [TASK.requestedOn]: d(addDays(today, -1)), [TASK.due]: d(today), [TASK.nextAction]: r('변경된 테스트부터 확인'), [TASK.requester]: r('동료 개발자') });
  await task('결제 승인 API 단위 테스트 추가', { [TASK.area]: sel('회사'), [TASK.priority]: sel('P2'), [TASK.status]: st('TODO'),
    [TASK.requestedOn]: d(addDays(today, -8)), [TASK.due]: d(addDays(today, -2)), [TASK.nextAction]: r('실패 케이스 3개 작성'), [TASK.project]: rel(payment.id) });
  await task('임베딩 모델 비교 결과 공유', { [TASK.area]: sel('회사'), [TASK.priority]: sel('P1'), [TASK.status]: st('TODO'),
    [TASK.requestedOn]: d(addDays(today, -4)), [TASK.due]: d(addDays(today, 3)), [TASK.doneCriteria]: r('비교표와 추천안 공유'), [TASK.project]: rel(chatbot.id) });
  await task('스테이징 배포 승인', { [TASK.area]: sel('회사'), [TASK.priority]: sel('P2'), [TASK.status]: st('WAITING'), [TASK.assignee]: r('QA 팀'),
    [TASK.waitReason]: r('QA 확인 결과 대기'), [TASK.followUp]: d(addDays(today, 1)), [TASK.requestedOn]: d(addDays(today, -2)), [TASK.project]: rel(payment.id) });
  await task('검색 결과 평가 데이터 만들기', { [TASK.area]: sel('회사'), [TASK.priority]: sel('P2'), [TASK.status]: st('TODO'),
    [TASK.due]: d(addDays(today, 7)), [TASK.project]: rel(chatbot.id) });
  await task('API 문서 최신화', { [TASK.area]: sel('회사'), [TASK.priority]: sel('P3'), [TASK.status]: st('TODO') });
  await task('신규 입사자 개발 환경 가이드', { [TASK.area]: sel('회사'), [TASK.priority]: sel('P2'), [TASK.status]: st('INBOX') });
  await task('RAG 정리 글 초안 쓰기', { [TASK.area]: sel('개인'), [TASK.priority]: sel('P2'), [TASK.status]: st('TODO'),
    [TASK.due]: d(addDays(today, 6)), [TASK.project]: rel(blog.id) });
  await task('다음 분기 공부 계획 세우기', { [TASK.area]: sel('개인'), [TASK.priority]: sel('P3'), [TASK.status]: st('HOLD') });
  // 완료한 업무(월간 탭에 기간 막대로 보인다)
  await task('벡터 DB 선정', { [TASK.area]: sel('회사'), [TASK.priority]: sel('P1'), [TASK.status]: st('DONE'),
    [TASK.requestedOn]: d(addDays(today, -12)), [TASK.doneOn]: d(addDays(today, -6)), [TASK.project]: rel(chatbot.id) });
  await task('CI 캐시 설정 개선', { [TASK.area]: sel('회사'), [TASK.priority]: sel('P2'), [TASK.status]: st('DONE'),
    [TASK.requestedOn]: d(addDays(today, -9)), [TASK.doneOn]: d(addDays(today, -4)) });
  await task('주간 개발 회의 정리', { [TASK.area]: sel('회사'), [TASK.priority]: sel('P3'), [TASK.status]: st('DONE'),
    [TASK.requestedOn]: d(addDays(today, -3)), [TASK.doneOn]: d(addDays(today, -1)) });

  const notes = ['검색 챗봇 문서 준비 단계 마무리', '결제 API 느린 쿼리 2건 발견', 'CI 빌드 시간 30% 단축', '벡터 DB 후보 비교', '스프린트 목표 정리'];
  for (let i = 0; i < notes.length; i++) {
    const day = addDays(today, -i);
    await n.createPage(DS.journal, {
      [RECORDS.journal.title]: t(`${day}_회사_업무일지`), [RECORDS.journal.area]: sel('회사'), [RECORDS.journal.date]: d(day),
      '핵심 요약': r(notes[i]), '관련 프로젝트': rel(i % 2 ? payment.id : chatbot.id),
    }, [
      { type: 'heading_2', heading_2: { rich_text: text('📌 핵심 요약') } },
      { type: 'paragraph', paragraph: { rich_text: text(notes[i] + '. (예시 일지입니다)') } },
    ]);
  }
  await n.createPage(DS.journal, {
    [RECORDS.journal.title]: t(`${addDays(today, -1)}_스프린트 계획 회의록`), [RECORDS.journal.area]: sel('회사'), [RECORDS.journal.date]: d(addDays(today, -1)),
    '핵심 요약': r('이번 스프린트는 결제 v2 배포와 검색 정확도 개선에 집중'), '관련 프로젝트': rel(payment.id),
  }, [
    { type: 'heading_2', heading_2: { rich_text: text('결정 사항') } },
    { type: 'bulleted_list_item', bulleted_list_item: { rich_text: text('결제 v2는 다음 주 스테이징 배포') } },
    { type: 'bulleted_list_item', bulleted_list_item: { rich_text: text('검색 평가 데이터 100건 작성') } },
  ]);
  await n.createPage(DS.decision, {
    [RECORDS.decision.title]: t('벡터 DB로 pgvector 사용'), '업무 영역': sel('회사'), '결정일': d(addDays(today, -6)), '상태': sel('확정'),
    '결정자': r('개발팀'), '결정 내용': r('기존 PostgreSQL에 pgvector 확장을 쓴다'), '결정 이유': r('운영 DB를 하나로 유지'),
    '검토 대안': r('전용 벡터 DB 서비스'), '관련 프로젝트': rel(chatbot.id),
  });
  return { chatbot, payment, blog };
}
