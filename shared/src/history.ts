import type { HistoryEntry } from './types.ts';

/**
 * 사용자 화면에 기본으로 보여 줄 주요 변경(DEV-08). 나머지(업무명 오타, 다음 행동 문구 등)는 '상세 이력'에서만 보인다.
 * 필드 이름은 Notion 속성명 그대로 기록된다.
 */
export const MAJOR_HISTORY_FIELDS = ['생성', '삭제', '상태', '마감일', '확인 예정일', '담당자', '우선순위', '완료일', '프로젝트'] as const;

/** 근거 입력이 필요한 주요 변경: 완료 처리와 재개. */
export function needsReason(h: Pick<HistoryEntry, 'field' | 'to' | 'from'>): boolean {
  return h.field === '상태' && (/^(DONE|완료)$/.test(h.to) || /^(DONE|완료|CANCELLED|취소)$/.test(h.from));
}

export function isMajorHistory(h: Pick<HistoryEntry, 'field'>): boolean {
  return (MAJOR_HISTORY_FIELDS as readonly string[]).includes(h.field);
}

/** 사유가 없거나 예전 자리표시 문구면 빈 문자열. */
export function historyReason(h: Pick<HistoryEntry, 'reason'>): string {
  const r = (h.reason ?? '').trim();
  return r === '사유 미입력' ? '' : r;
}

/** ISO 시각 → 'YYYY-MM-DD HH:mm' (KST). 날짜만 있으면 그대로. */
export function formatKst(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t) || !/T/.test(iso)) return iso;
  return new Date(t + 9 * 3600_000).toISOString().slice(0, 16).replace('T', ' ');
}
