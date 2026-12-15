import { confirmLeave, useUnsaved } from './useUnsaved.ts';
import { useState, type FormEvent } from 'react';
import {
  AREAS, PRIORITIES, PRIORITY_LABEL, STATUSES, STATUS_LABEL, formatKst, historyReason, isMajorHistory, isOpen, needsReason,
  type HistoryEntry, type Task, type TaskDetail as TD, type TaskInput,
} from '@awm/shared';
import { api, ApiError } from '../api.ts';
import { go } from '../router.ts';
import { taskDeleted, taskSaved, useApi, useApp, useHome } from '../state.tsx';
import { ErrorNote, ImportantBadge, PriorityTag, Skeleton, SourceLink, StatusPill, dueLabel, followUpLabel, legacyNote } from '../ui.tsx';
import { IconBack, IconCheck } from '../icons.tsx';

type Field = keyof TaskInput;
const LABEL: Record<Field, string> = {
  title: '업무명', area: '영역', status: '상태', priority: '우선순위', important: '중요 표시', due: '마감일', followUp: '확인 예정일',
  requestedOn: '요청일', nextAction: '다음 행동', doneCriteria: '완료 기준', requester: '요청자', assignee: '담당자', waitReason: '대기 사유',
};
const show = (k: Field, v: unknown) => (v === null || v === undefined || v === '' ? '(없음)'
  : k === 'important' ? (v ? '중요' : '일반')
  : k === 'status' ? STATUS_LABEL[v as Task['status']]
  : k === 'priority' ? PRIORITY_LABEL[v as Task['priority']]
  : String(v));

export function TaskDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const q = useApi<TD>(`tasks/${id}`);
  const home = useHome();
  // Open instantly from the cached list; history arrives with the detail request.
  const cached = home.data?.tasks.find((x) => x.id === id) ?? null;
  const t: Task | null = q.data ?? cached;
  const [mode, setMode] = useState<'view' | 'edit' | 'done'>('view');
  const { toast } = useApp();
  const [busy, setBusy] = useState(false);
  async function remove() {
    if (!t || busy || !confirm('“' + t.title + '” 업무를 삭제할까요?\nNotion 휴지통으로 이동합니다(복구 가능). 기존 캘린더 일정은 유지됩니다.')) return;
    const hash = location.hash;
    setBusy(true);
    try {
      await api('tasks/' + t.id, { method: 'DELETE', body: { version: (q.data ?? t).version } });
      taskDeleted(t.id);
      toast('업무를 Notion 휴지통으로 옮겼습니다.');
      if (location.hash === hash) onClose();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : '삭제 결과를 확인할 수 없습니다.', 'warn');
      q.reload();
    } finally { setBusy(false); }
  }
  // Editing needs the exact version from the detail request (conflict detection).
  const ready = !!q.data;

  return (
    <article className="panel" aria-labelledby="task-title">
      <div className="panel-head">
        <button type="button" className="icon-btn back" onClick={onClose} aria-label="목록으로"><IconBack /></button>
        <div className="grow" />
        {t && <SourceLink href={t.url} />}
      </div>
      {q.error && <ErrorNote error={q.error} onRetry={q.reload} />}
      {!t ? (q.loading && <Skeleton rows={6} />) : (
        <>
          <div className="detail-title">
            <div className="card-top">
              {t.important && <><ImportantBadge /><span className="dot" aria-hidden="true">·</span></>}
              <PriorityTag p={t.priority} /><span className="dot" aria-hidden="true">·</span><StatusPill s={t.status} />
              {t.area && <span className="meta-text">· {t.area} 업무</span>}{t.ref && <span className="meta-text mono">#{t.ref}</span>}
            </div>
            <h2 id="task-title">{t.title}</h2>
            {legacyNote(t) && <p className="hint">{legacyNote(t)} (Notion 원본 값은 바꾸지 않았습니다)</p>}
          </div>

          {mode === 'view' && (
            <>
              <div className="actions">
                {isOpen(t) && <button type="button" className="btn btn-primary" disabled={busy || !ready} onClick={() => setMode('done')}><IconCheck size={18} />완료 처리</button>}
                <button type="button" className="btn" disabled={busy || !ready} onClick={() => setMode('edit')}>{isOpen(t) ? '수정' : '재개 · 수정'}</button>
                <button type="button" className="btn btn-danger" disabled={busy || !ready} onClick={remove}>{busy ? '삭제 중…' : '삭제'}</button>
              </div>
              <dl className="facts">
                <Fact k="다음 행동" v={t.nextAction} wide />
                <Fact k="마감일" v={t.due ? `${t.due}${isOpen(t) ? ' · ' + dueLabel(t.due)?.text : ''}` : ''} />
                <Fact k="확인 예정일" v={t.followUp ? `${t.followUp}${isOpen(t) ? ' · ' + followUpLabel(t.followUp)?.text : ''}` : ''} />
                <Fact k="완료 기준" v={t.doneCriteria} wide />
                <Fact k="요청자" v={t.requester} />
                <Fact k="담당자" v={t.assignee} />
                <Fact k="대기 사유" v={t.waitReason} wide />
                <Fact k="요청일" v={t.requestedOn ?? ''} />
                <Fact k="완료일" v={t.doneOn ?? ''} />
                <Fact k="캘린더" v={t.calSync && t.calSync !== '해당 없음' ? (t.calSync === '대기' ? '반영 대기 · ChatGPT에서 ‘일정 동기화’' : t.calSync) : ''} />
              </dl>
              {t.projectIds.length > 0 && (
                <div className="links">{t.projectIds.map((p) => <button key={p} type="button" className="chip" onClick={() => go(`projects/${p}`)}>프로젝트 보기</button>)}</div>
              )}
              {q.data ? <History items={q.data.history} complete={q.data.historyComplete} /> : <Skeleton rows={2} />}
            </>
          )}
          {mode === 'done' && q.data && <CompleteForm task={q.data} onDone={() => setMode('view')} onCancel={() => setMode('view')} />}
          {mode === 'edit' && q.data && <EditForm task={q.data} onDone={() => setMode('view')} onCancel={() => setMode('view')} />}
        </>
      )}
    </article>
  );
}

/**
 * 변경 이력 (DEV-08): 주요 변경(생성·삭제·상태·마감일·확인 예정일·담당자·우선순위·완료)만 기본 표시,
 * 문구 수정 등은 '상세 이력'에서. 사유가 없으면 아무것도 표시하지 않는다. 시각은 KST.
 */
function History({ items, complete }: { items: HistoryEntry[]; complete: boolean }) {
  const [all, setAll] = useState(false);
  const major = items.filter(isMajorHistory);
  const list = all ? items : major;
  const hidden = items.length - major.length;
  return (
    <section aria-labelledby="hist-h">
      <div className="section-head">
        <h3 className="sub-h" id="hist-h">변경 이력</h3>
        {hidden > 0 && <button type="button" className="link" aria-expanded={all} onClick={() => setAll((x) => !x)}>{all ? '주요 변경만' : `상세 이력 보기 (+${hidden})`}</button>}
      </div>
      {list.length ? (
        <ol className="timeline">
          {list.map((h, i) => {
            const reason = historyReason(h);
            return (
              <li key={i} className={needsReason(h) ? 'key-change' : ''}>
                <time>{formatKst(h.at)}</time>
                <div><strong>{h.field}</strong>{' '}
                  {h.field === '생성' || h.field === '삭제' ? <span>{h.to}</span>
                    : <>{<span className="from">{h.from || '없음'}</span>}{' → '}<span className="to">{h.to || '없음'}</span></>}
                </div>
                {reason && <div className="reason">{needsReason(h) ? '근거' : '사유'}: {reason}</div>}
              </li>
            );
          })}
        </ol>
      ) : <p className="empty">{items.length ? '주요 변경이 없습니다. 상세 이력에서 전체를 볼 수 있습니다.' : '웹에서 기록한 변경 이력이 없습니다. 이전 이력은 Notion 본문에서 확인하세요.'}</p>}
      {!complete && <p className="hint">본문이 길어 최근 일부 이력만 표시했습니다.</p>}
    </section>
  );
}

function Fact({ k, v, wide }: { k: string; v: string; wide?: boolean }) {
  if (!v) return null;
  return <div className={wide ? 'wide' : ''}><dt>{k}</dt><dd>{v}</dd></div>;
}

interface Conflict { latest: Task; mine: TaskInput }

function useSave(task: Task, onDone: () => void) {
  const { toast } = useApp();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  async function save(changes: TaskInput, reason: string, version = task.version) {
    if (busy) return;
    setBusy(true); setErr(null);
    try {
      const r = await api<{ task: Task; changed: string[] }>(`tasks/${task.id}`, { method: 'PATCH', body: { version, reason, changes } });
      toast(r.data.changed.length ? 'Notion에 저장했습니다.' : '바뀐 내용이 없습니다.');
      if (r.warning) toast(r.warning, 'warn');
      setConflict(null);
      taskSaved(r.data.task);
      onDone();
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && e.detail) setConflict(e.detail as Conflict);
      else setErr(e instanceof ApiError ? e.message : '저장하지 못했습니다.');
    } finally { setBusy(false); }
  }
  /** "최신 값 유지": show the value now in Notion everywhere (detail, lists, counts), then leave the form. */
  function keepLatest() {
    if (conflict) taskSaved(conflict.latest);
    setConflict(null);
    onDone();
  }
  return { busy, err, conflict, save, setConflict, keepLatest };
}

function ConflictBox({ c, onKeepLatest, onOverwrite, busy }: { c: Conflict; onKeepLatest: () => void; onOverwrite: () => void; busy: boolean }) {
  const fields = Object.keys(c.mine) as Field[];
  return (
    <div className="conflict" role="alert">
      <strong>저장 전에 다른 곳에서 이 업무가 바뀌었습니다.</strong>
      <p>Notion이나 ChatGPT에서 먼저 수정된 값이 있습니다. 어느 값을 남길지 선택하세요. 아무것도 덮어쓰지 않았습니다.</p>
      <table>
        <thead><tr><th>항목</th><th>내 입력</th><th>최신 값</th></tr></thead>
        <tbody>{fields.map((k) => (
          <tr key={k} className={show(k, c.mine[k]) !== show(k, (c.latest as any)[k]) ? 'diff' : ''}>
            <th>{LABEL[k]}</th><td>{show(k, c.mine[k])}</td><td>{show(k, (c.latest as any)[k])}</td>
          </tr>
        ))}</tbody>
      </table>
      <div className="actions">
        <button type="button" className="btn" onClick={onKeepLatest}>최신 값 유지</button>
        <button type="button" className="btn btn-primary" onClick={onOverwrite} disabled={busy}>내 입력으로 저장</button>
      </div>
    </div>
  );
}

function CompleteForm({ task, onDone, onCancel }: { task: Task; onDone: () => void; onCancel: () => void }) {
  const s = useSave(task, onDone);
  const [reason, setReason] = useState('');
  const dirty = !!reason;
  useUnsaved(dirty);
  const submit = (e: FormEvent) => { e.preventDefault(); if (reason.trim()) s.save({ status: 'DONE' }, reason.trim()); };
  return (
    <form className="stack" onSubmit={submit}>
      {task.doneCriteria && <p className="callout"><span>완료 기준</span>{task.doneCriteria}</p>}
      <label className="field"><span>완료 근거 <em>필수</em></span>
        <textarea required maxLength={500} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="예: 분석 문서를 팀 채널에 공유함" autoFocus />
      </label>
      <p className="hint">완료일은 오늘(한국 시간)로 기록되고, 근거는 Notion 변경 이력에 남습니다.</p>
      {s.err && <p className="form-error" role="alert">{s.err}</p>}
      {s.conflict && <ConflictBox c={s.conflict} busy={s.busy} onKeepLatest={s.keepLatest} onOverwrite={() => s.save({ status: 'DONE' }, reason, s.conflict!.latest.version)} />}
      <div className="panel-foot">
        <button type="button" className="btn" onClick={() => { if (!dirty || confirmLeave()) onCancel(); }}>취소</button>
        <button type="submit" className="btn btn-primary" disabled={s.busy || !reason.trim()}>{s.busy ? '저장 중…' : '완료로 저장'}</button>
      </div>
    </form>
  );
}

const TEXTS: Field[] = ['nextAction', 'doneCriteria', 'requester', 'assignee', 'waitReason'];
const DATES: Field[] = ['due', 'followUp', 'requestedOn'];

function EditForm({ task, onDone, onCancel }: { task: Task; onDone: () => void; onCancel: () => void }) {
  const s = useSave(task, onDone);
  const [v, setV] = useState<Record<Field, any>>(() => Object.fromEntries((Object.keys(LABEL) as Field[]).map((k) => [k, (task as any)[k] ?? ''])) as Record<Field, any>);
  const [reason, setReason] = useState('');
  const set = (k: Field) => (e: { target: { value: string; checked?: boolean; type?: string } }) => setV((o) => ({ ...o, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const changes = (): TaskInput => {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(LABEL) as Field[]) {
      const before = (task as any)[k] ?? '';
      const after = typeof v[k] === 'string' ? v[k].trim() : v[k];
      if (after !== before) out[k] = DATES.includes(k) && after === '' ? null : after;
    }
    return out as TaskInput;
  };
  const reopening = !isOpen(task) && v.status !== task.status;
  const completing = v.status === 'DONE' && task.status !== 'DONE';
  const reasonLabel = completing ? '완료 근거' : reopening ? '재개 사유' : '변경 사유';
  // 완료 근거만 필수. 나머지 사유는 선택이며, 비우면 이력에 사유를 남기지 않는다(‘사유 미입력’ 반복 표시 없음).
  const reasonRequired = completing;
  const submit = (e: FormEvent) => { e.preventDefault(); const c = changes(); if (Object.keys(c).length && (!reasonRequired || reason.trim())) s.save(c, reason.trim()); };
  const dirty = Object.keys(changes()).length > 0;
  useUnsaved(dirty || !!reason);

  return (
    <form className="stack" onSubmit={submit}>
      <label className="field">업무명<input value={v.title} onChange={set('title')} required maxLength={200} /></label>
      <div className="field-row">
        <label className="field">영역<select value={v.area} onChange={set('area')}>{AREAS.map((a) => <option key={a}>{a}</option>)}</select></label>
        <label className="field">상태<select value={v.status} onChange={set('status')}>{STATUSES.map((x) => <option key={x} value={x}>{STATUS_LABEL[x]}</option>)}</select></label>
        <label className="field">우선순위<select value={v.priority} onChange={set('priority')}>{PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}</select></label>
      </div>
      <div className="field-row">
        {DATES.map((k) => <label key={k} className="field">{LABEL[k]}<input type="date" value={v[k] ?? ''} onChange={set(k)} /></label>)}
      </div>
      {TEXTS.map((k) => <label key={k} className="field">{LABEL[k]}<input value={v[k]} onChange={set(k)} maxLength={500} /></label>)}
      <label className="field check"><input type="checkbox" checked={!!v.important} onChange={set('important')} />중요 표시</label>
      {v.due !== (task.due ?? '') && <p className="hint">마감일이 바뀌면 ‘캘린더 반영 대기’가 됩니다. 기존 일정은 자동으로 지우지 않습니다.</p>}
      <label className="field"><span>{reasonLabel} {reasonRequired ? <em>필수</em> : <span className="opt">(선택)</span>}</span>
        <textarea required={reasonRequired} maxLength={500} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
      </label>
      {s.err && <p className="form-error" role="alert">{s.err}</p>}
      {s.conflict && <ConflictBox c={s.conflict} busy={s.busy} onKeepLatest={s.keepLatest} onOverwrite={() => s.save(s.conflict!.mine, reason.trim(), s.conflict!.latest.version)} />}
      <div className="panel-foot">
        <button type="button" className="btn" onClick={() => { if (!(dirty || reason) || confirmLeave()) onCancel(); }}>취소</button>
        <button type="submit" className="btn btn-primary" disabled={s.busy || !dirty || (reasonRequired && !reason.trim())}>{s.busy ? '저장 중…' : '저장'}</button>
      </div>
    </form>
  );
}
