/** Notion property names, kept in one place so the rest of the Worker speaks English. */
export const TASK = {
  title: '업무명', ref: '업무 ID', area: '업무 영역', priority: '우선순위', status: '상태', important: '중요 표시',
  requester: '요청자', assignee: '담당자', doneCriteria: '완료 기준', nextAction: '다음 행동', waitReason: '대기 사유',
  calendarId: '캘린더 ID', calSync: '일정 반영 상태', webKey: '웹 요청 키',
  requestedOn: '요청일', due: '마감일', followUp: '확인 예정일', doneOn: '완료일',
  project: '프로젝트', journals: '관련 업무일지', decisions: '관련 결정사항', parent: '상위 업무', edited: '최종 수정일',
} as const;

export const PROJECT = {
  title: '프로젝트명', area: '업무 영역', status: '상태', purpose: '프로젝트 목적', risk: '위험요소', nextGoal: '다음 목표',
  start: '시작일', end: '종료 예정일', tasks: '관련 업무', journals: '업무일지', knowledge: '관련 지식', decisions: '결정사항',
  completion: '완료율',
} as const;

/** Per record kind: title, area, date, searchable summary, badge, relation to project, extra fields shown on detail. */
export const RECORDS = {
  journal: { title: '일지명', area: '업무 영역', date: '업무일', summary: '핵심 요약', badge: null, project: '관련 프로젝트',
    fields: ['핵심 요약', '중요사항', '일정 연결'] },
  knowledge: { title: '지식명', area: '업무 영역', date: '최종 확인일', summary: '핵심 설명', badge: '신뢰 상태', project: '관련 프로젝트',
    fields: ['분류', '신뢰 상태', '학습 상태', '핵심 설명', '활용 목적'] },
  decision: { title: '결정명', area: '업무 영역', date: '결정일', summary: '결정 내용', badge: '상태', project: '관련 프로젝트',
    fields: ['상태', '결정자', '결정 내용', '결정 이유', '검토 대안', '재검토 조건'] },
} as const;

/** Marker used for change-history lines the Worker appends to a task page. */
export const HISTORY_MARK = '[변경 이력]';
export const HISTORY_HEADING = '변경 이력';
