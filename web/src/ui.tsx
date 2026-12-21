import type { ReactNode } from 'react';
import {
  LEGACY_STATUS_LABEL, PRIORITY_LABEL, STATUS_LABEL, daysBetween, isOpen, kstDate, type Priority, type Status, type Task,
} from '@awm/shared';
import { isDemo, type ApiError } from './api.ts';
import { IconAlert, IconExternal, IconRefresh } from './icons.tsx';

/** Status chip: colour + text, never colour alone (DEV-05, DEV-11). */
export function StatusPill({ s }: { s: Status }) {
  return <span className={`pill st-${s.toLowerCase()}`}>{STATUS_LABEL[s]}</span>;
}
export function PriorityTag({ p }: { p: Priority }) {
  return <span className={`prio prio-${p.toLowerCase()}`}>{PRIORITY_LABEL[p]}</span>;
}
export function ImportantBadge() {
  return <span className="imp"><span aria-hidden="true">★</span> 중요</span>;
}

/** Legacy value note, e.g. "(이전: 보류)" so the original status stays visible. */
export function legacyNote(t: Pick<Task, 'rawStatus' | 'rawPriority'>): string {
  const parts: string[] = [];
  if (LEGACY_STATUS_LABEL[t.rawStatus]) parts.push(`상태 ${LEGACY_STATUS_LABEL[t.rawStatus]}`);
  if (/^P[0-4]$/.test(t.rawPriority) && !['P1', 'P2', 'P3'].includes(t.rawPriority)) parts.push(`우선순위 ${t.rawPriority}`);
  return parts.length ? `이전 값: ${parts.join(', ')}` : '';
}

const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;

export type Tone = '' | 'warn' | 'danger' | 'info';
/** Due / follow-up wording that distinguishes overdue, due today and check today (DEV-05). */
export function dueLabel(due: string | null, today = kstDate()): { text: string; tone: Tone } | null {
  if (!due) return null;
  const n = daysBetween(today, due);
  if (n < 0) return { text: `마감 ${-n}일 지남`, tone: 'danger' };
  if (n === 0) return { text: '오늘 마감', tone: 'warn' };
  if (n === 1) return { text: '내일 마감', tone: '' };
  return { text: `마감 ${md(due)}`, tone: '' };
}
export function followUpLabel(day: string | null, today = kstDate()): { text: string; tone: Tone } | null {
  if (!day) return null;
  const n = daysBetween(today, day);
  if (n < 0) return { text: `확인 예정 ${-n}일 지남`, tone: 'info' };
  if (n === 0) return { text: '확인 예정: 오늘', tone: 'info' };
  if (n === 1) return { text: '확인 예정: 내일', tone: '' };
  return { text: `확인 예정 ${md(day)}`, tone: '' };
}

/**
 * The one task card used on Today, the task list and project detail (DEV-05):
 *   ★ 중요 · 높음 · 진행 중
 *   김준현 부장님 면담
 *   회사 업무 | 확인 예정: 오늘
 * Empty optional values take no space.
 */
/** 프로젝트마다 늘 같은 색: id로 다섯 색 중 하나를 고른다. */
export function tagColor(id: string) {
  let n = 0;
  for (const c of id) n = (n * 31 + c.charCodeAt(0)) >>> 0;
  return n % 5;
}

/** projectName: 프로젝트 ID → 이름. 주면 업무 제목 앞에 첫 화면과 같은 프로젝트 이름표를 붙인다(버튼 아님). */
export function TaskCard({ t, onOpen, active, showArea = true, projectName }: { t: Task; onOpen: () => void; active?: boolean; showArea?: boolean; projectName?: (id: string) => string | null }) {
  const projs = projectName ? t.projectIds.map((id) => ({ id, name: projectName(id) })).filter((p): p is { id: string; name: string } => !!p.name) : [];
  const today = kstDate();
  const open = isOpen(t);
  const due = open ? dueLabel(t.due, today) : null;
  const fu = open ? followUpLabel(t.followUp, today) : null;
  const sub = t.status === 'WAITING'
    ? [t.assignee && `대기 · ${t.assignee}`, t.requestedOn && `${daysBetween(t.requestedOn, today)}일 경과`].filter(Boolean).join(' · ')
    : t.nextAction ? `다음 → ${t.nextAction}` : '';
  const cls = ['row', 'task-card', active && 'active', due?.tone === 'danger' && 'is-overdue', t.important && 'is-important'].filter(Boolean).join(' ');
  return (
    <button type="button" className={cls} onClick={onOpen} aria-current={active || undefined}>
      <div className="card-top">
        {t.important && <><ImportantBadge /><span className="dot" aria-hidden="true">·</span></>}
        <PriorityTag p={t.priority} /><span className="dot" aria-hidden="true">·</span><StatusPill s={t.status} />
      </div>
      {projs.length ? (
        <div className="title-line">
          <span className={`proj-tag pt-${tagColor(projs[0].id)}`} title={projs.map((p) => p.name).join(', ')}>{projs[0].name}{projs.length > 1 && ` +${projs.length - 1}`}</span>
          <span className="row-title">{t.title}</span>
        </div>
      ) : <span className="row-title">{t.title}</span>}
      {sub && <div className="row-sub">{sub}</div>}
      {(showArea && t.area) || due || fu || t.calSync === '실패' || t.doneOn ? (
        <div className="row-meta">
          {showArea && t.area && <span className="meta-text">{t.area} 업무</span>}
          {due && <span className={`meta due ${due.tone}`}>{due.text}</span>}
          {fu && <span className={`meta due ${fu.tone}`}>{fu.text}</span>}
          {!open && t.doneOn && <span className="meta-text">완료 {md(t.doneOn)}</span>}
          {t.calSync === '실패' && <span className="meta due danger">캘린더 반영 실패</span>}
        </div>
      ) : null}
    </button>
  );
}

export function Section(props: { title: string; count?: number | null; action?: ReactNode; children: ReactNode; id?: string }) {
  return (
    <section className="section" aria-labelledby={props.id}>
      <div className="section-head">
        <h2 id={props.id}>{props.title}{props.count != null && <span className="count">{props.count}</span>}</h2>
        {props.action}
      </div>
      {props.children}
    </section>
  );
}

export function ErrorNote({ error, onRetry, compact, stale }: { error: ApiError; onRetry?: () => void; compact?: boolean; stale?: string | null }) {
  return (
    <div className={`note note-error${compact ? ' compact' : ''}`} role="alert">
      <IconAlert size={18} />
      <div>
        <strong>{stale ? '최신 정보를 불러오지 못했습니다.' : error.message}</strong>
        {stale && <div className="note-sub">{error.message} 화면은 {stale} 기준 내용입니다.</div>}
        {error.status === 429 && <div className="note-sub">잠시 후 자동으로 줄어듭니다. 잠깐 기다렸다 다시 시도하세요.</div>}
        {error.requestId && <div className="note-sub mono">요청 ID {error.requestId.slice(0, 8)}</div>}
      </div>
      {onRetry && error.retryable !== false && <button type="button" className="btn btn-small" onClick={onRetry}><IconRefresh size={16} />다시 시도</button>}
    </div>
  );
}

export function PartialNote({ what }: { what: string }) {
  return <div className="note note-warn" role="status"><IconAlert size={18} /><div>{what} 일부만 불러왔습니다. 표시된 숫자는 전체가 아닐 수 있습니다.</div></div>;
}

export function Empty({ children }: { children: ReactNode }) { return <p className="empty">{children}</p>; }

export function Skeleton({ rows = 3 }: { rows?: number }) {
  return <div aria-busy="true" aria-label="불러오는 중">{Array.from({ length: rows }, (_, i) => <div key={i} className="skel" />)}</div>;
}

/** Only Notion / Google links leave the app; anything else is dropped. */
export function safeUrl(u: string | undefined): string | null {
  if (!u) return null;
  try {
    const url = new URL(u);
    return url.protocol === 'https:' && /(^|\.)(notion\.so|notion\.com|google\.com)$/.test(url.hostname) ? url.href : null;
  } catch { return null; }
}
export function SourceLink({ href, label = 'Notion에서 열기' }: { href: string; label?: string }) {
  // 예시 화면의 가짜 데이터에는 열 수 있는 Notion 페이지가 없다.
  const u = isDemo() ? null : safeUrl(href);
  if (!u) return null;
  return <a className="ext" href={u} target="_blank" rel="noreferrer noopener">{label}<IconExternal size={15} /></a>;
}

export function timeOf(iso: string | null) {
  if (!iso) return '—';
  return new Date(iso).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Seoul' });
}
