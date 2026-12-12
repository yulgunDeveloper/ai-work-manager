import type { ReactNode } from 'react';
import { STATUS_LABEL, daysBetween, kstDate, type Status, type Task } from '@awm/shared';
import type { ApiError } from './api.ts';
import { IconAlert, IconExternal, IconRefresh } from './icons.tsx';

export function StatusPill({ s }: { s: Status }) {
  return <span className={`pill st-${s.toLowerCase()}`}>{STATUS_LABEL[s]}</span>;
}
export function PriorityTag({ p }: { p: string | null }) {
  if (!p) return null;
  return <span className={`prio prio-${p.toLowerCase()}`} title={`우선순위 ${p}`}>{p}</span>;
}

export function dueLabel(due: string | null, today = kstDate()): { text: string; tone: '' | 'warn' | 'danger' } | null {
  if (!due) return null;
  const n = daysBetween(today, due);
  if (n < 0) return { text: `${-n}일 지남`, tone: 'danger' };
  if (n === 0) return { text: '오늘 마감', tone: 'warn' };
  if (n === 1) return { text: '내일 마감', tone: 'warn' };
  return { text: `${due.slice(5).replace('-', '/')} 마감`, tone: '' };
}

export function TaskRow({ t, onOpen, active, showArea }: { t: Task; onOpen: () => void; active?: boolean; showArea?: boolean }) {
  const due = dueLabel(t.due);
  const today = kstDate();
  return (
    <button type="button" className={`row${active ? ' active' : ''}${t.priority === 'P0' ? ' row-p0' : ''}`} onClick={onOpen} aria-current={active || undefined}>
      <div className="row-top">
        <PriorityTag p={t.priority} />
        <span className="row-title">{t.title}</span>
        {t.important && <span className="star" aria-label="중요">●</span>}
      </div>
      {(t.nextAction || t.status === 'WAITING') && (
        <div className="row-sub">
          {t.status === 'WAITING'
            ? <>대기 · {t.assignee || '상대 미기록'}{t.requestedOn ? ` · ${daysBetween(t.requestedOn, today)}일 경과` : ''}{t.followUp ? ` · 확인 ${t.followUp.slice(5).replace('-', '/')}` : ''}</>
            : <>다음 → {t.nextAction}</>}
        </div>
      )}
      <div className="row-meta">
        <StatusPill s={t.status} />
        {showArea && t.area && <span className="meta">{t.area}</span>}
        {due && <span className={`meta due ${due.tone}`}>{due.text}</span>}
        {t.calSync === '대기' && <span className="meta cal-wait">캘린더 반영 대기</span>}
        {t.calSync === '실패' && <span className="meta due danger">캘린더 반영 실패</span>}
      </div>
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

export function ErrorNote({ error, onRetry, compact }: { error: ApiError; onRetry?: () => void; compact?: boolean }) {
  return (
    <div className={`note note-error${compact ? ' compact' : ''}`} role="alert">
      <IconAlert size={18} />
      <div>
        <strong>{error.message}</strong>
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
  const u = safeUrl(href);
  if (!u) return null;
  return <a className="ext" href={u} target="_blank" rel="noreferrer noopener">{label}<IconExternal size={15} /></a>;
}

export function timeOf(iso: string | null) {
  if (!iso) return '—';
  return new Date(iso).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Seoul' });
}
