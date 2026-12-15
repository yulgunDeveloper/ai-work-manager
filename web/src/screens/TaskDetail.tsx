import { confirmLeave, useUnsaved } from './useUnsaved.ts';
import { useState, type FormEvent } from 'react';
import { AREAS, PRIORITIES, STATUSES, STATUS_LABEL, type Task, type TaskDetail as TD, type TaskInput } from '@awm/shared';
import { api, ApiError } from '../api.ts';
import { go } from '../router.ts';
import { useApi, useApp } from '../state.tsx';
import { ErrorNote, PriorityTag, Skeleton, SourceLink, StatusPill, dueLabel } from '../ui.tsx';
import { IconBack, IconCheck } from '../icons.tsx';

type Field = keyof TaskInput;
const LABEL: Record<Field, string> = {
  title: '업무명', area: '영역', status: '상태', priority: '우선순위', important: '중요 표시', due: '마감일', followUp: '확인 예정일',
  requestedOn: '요청일', nextAction: '다음 행동', doneCriteria: '완료 기준', requester: '요청자', assignee: '담당자', waitReason: '대기 사유',
};
const show = (k: Field, v: unknown) => (v === null || v === undefined || v === '' ? '(없음)' : k === 'important' ? (v ? '중요' : '일반') : k === 'status' ? STATUS_LABEL[v as Task['status']] : String(v));

export function TaskDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const q = useApi<TD>(`tasks/${id}`);
  const [mode, setMode] = useState<'view' | 'edit' | 'done'>('view');
  const t = q.data;
  const { refresh, toast } = useApp();
  const [busy, setBusy] = useState(false);
  async function remove() {
    if (!t || busy || !confirm('“' + t.title + '” 업무를 삭제할까요?\nNotion 휴지통으로 이동합니다. 기존 캘린더 일정은 유지됩니다.')) return;
    const hash = location.hash;
    setBusy(true);
    try {
      await api('tasks/' + t.id, { method: 'DELETE', body: { version: t.version } });
      refresh();
      toast('업무를 Notion 휴지통으로 옮겼습니다.');
      if (location.hash === hash) onClose();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : '삭제 결과를 확인할 수 없습니다.', 'warn');
      q.reload();
    } finally { setBusy(false); }
  }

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
            <div className="row-meta"><PriorityTag p={t.priority} /><StatusPill s={t.status} />{t.area && <span className="meta">{t.area}</span>}{t.ref && <span className="meta mono">#{t.ref}</span>}</div>
            <h2 id="task-title">{t.title}</h2>
          </div>

          {mode === 'view' && (
            <>
              <div className="actions">
                {t.status !== 'DONE' && t.status !== 'CANCELLED' && <button type="button" className="btn btn-primary" disabled={busy} onClick={() => setMode('done')}><IconCheck size={18} />완료 처리</button>}
                <button type="button" className="btn" disabled={busy} onClick={() => setMode('edit')}>{t.status === 'DONE' || t.status === 'CANCELLED' ? '재개 · 수정' : '수정'}</button>
                <button type="button" className="btn" style={{ color: '#b42318', borderColor: '#efb4af' }} disabled={busy} onClick={remove}>{busy ? '삭제 중…' : '삭제'}</button>
              </div>
              <dl className="facts">
                <Fact k="다음 행동" v={t.nextAction} wide />
                <Fact k="마감일" v={t.due ? `${t.due} · ${dueLabel(t.due)?.text}` : ''} />
                <Fact k="확인 예정일" v={t.followUp ?? ''} />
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
              <h3 className="sub-h">변경 이력 · 근거</h3>
              {t.history.length ? (
                <ol className="timeline">
                  {t.history.map((h, i) => (
                    <li key={i}>
                      <time>{h.at.replace('T', ' ').slice(0, 16)}</time>
                      <div><strong>{h.field}</strong> {h.from && <span className="from">{h.from}</span>}{h.from && ' → '}<span>{h.to}</span></div>
                      <div className="reason">{h.reason}</div>
                    </li>
                  ))}
                </ol>
              ) : <p className="empty">웹에서 기록한 변경 이력이 없습니다. 이전 이력은 Notion 본문에서 확인하세요.</p>}
              {!t.historyComplete && <p className="hint">본문이 길어 최근 일부 이력만 표시했습니다.</p>}
            </>
          )}
          {mode === 'done' && <CompleteForm task={t} onDone={() => { setMode('view'); q.reload(); }} onCancel={() => setMode('view')} />}
          {mode === 'edit' && <EditForm task={t} onDone={() => { setMode('view'); q.reload(); }} onCancel={() => setMode('view')} />}
        </>
      )}
    </article>
  );
}

function Fact({ k, v, wide }: { k: string; v: string; wide?: boolean }) {
  if (!v) return null;
  return <div className={wide ? 'wide' : ''}><dt>{k}</dt><dd>{v}</dd></div>;
}

interface Conflict { latest: Task; mine: TaskInput }

function useSave(task: Task, onDone: () => void) {
  const { refresh, toast } = useApp();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  async function save(changes: TaskInput, reason: string, version = task.version) {
    if (busy) return;
    setBusy(true); setErr(null);
    try {
      const r = await api<{ task: Task; changed: string[] }>(`tasks/${task.id}`, { method: 'PATCH', body: { version, reason, changes } });
      toast(r.data.changed.length ? 'Notion에 저장하고 다시 확인했습니다.' : '바뀐 내용이 없습니다.');
      if (r.warning) toast(r.warning, 'warn');
      setConflict(null);
      refresh();
      onDone();
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && e.detail) setConflict(e.detail as Conflict);
      else setErr(e instanceof ApiError ? e.message : '저장하지 못했습니다.');
    } finally { setBusy(false); }
  }
  return { busy, err, conflict, save, setConflict };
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
      <label className="field">완료 근거 <em>필수</em>
        <textarea required maxLength={500} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="예: 분석 문서를 팀 채널에 공유함" autoFocus />
      </label>
      <p className="hint">완료일은 오늘(한국 시간)로 기록되고, 근거는 Notion 변경 이력에 남습니다.</p>
      {s.err && <p className="form-error" role="alert">{s.err}</p>}
      {s.conflict && <ConflictBox c={s.conflict} busy={s.busy} onKeepLatest={() => { s.setConflict(null); onDone(); }} onOverwrite={() => s.save({ status: 'DONE' }, reason, s.conflict!.latest.version)} />}
      <div className="panel-foot">
        <button type="button" className="btn" onClick={() => { if (!(dirty || reason) || confirmLeave()) onCancel(); }}>취소</button>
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
  const reopening = (task.status === 'DONE' || task.status === 'CANCELLED') && v.status !== task.status;
  const completing = v.status === 'DONE' && task.status !== 'DONE';
  const reasonLabel = completing ? '완료 근거' : reopening ? '재개 사유' : '변경 사유';
  // 변경·재개 사유는 선택 입력: 비우면 이력에 '사유 미입력'으로 남긴다. 완료 근거만 필수.
  const reasonRequired = completing;
  const finalReason = () => reason.trim() || '사유 미입력';
  const submit = (e: FormEvent) => { e.preventDefault(); const c = changes(); if (Object.keys(c).length && (!reasonRequired || reason.trim())) s.save(c, finalReason()); };
  const dirty = Object.keys(changes()).length > 0;
  useUnsaved(dirty || !!reason);

  return (
    <form className="stack" onSubmit={submit}>
      <label className="field">업무명<input value={v.title} onChange={set('title')} required maxLength={200} /></label>
      <div className="field-row">
        <label className="field">영역<select value={v.area} onChange={set('area')}>{AREAS.map((a) => <option key={a}>{a}</option>)}</select></label>
        <label className="field">상태<select value={v.status} onChange={set('status')}>{STATUSES.map((x) => <option key={x} value={x}>{STATUS_LABEL[x]}</option>)}</select></label>
        <label className="field">우선순위<select value={v.priority} onChange={set('priority')}>{PRIORITIES.map((p) => <option key={p}>{p}</option>)}</select></label>
      </div>
      <div className="field-row">
        {DATES.map((k) => <label key={k} className="field">{LABEL[k]}<input type="date" value={v[k] ?? ''} onChange={set(k)} /></label>)}
      </div>
      {TEXTS.map((k) => <label key={k} className="field">{LABEL[k]}<input value={v[k]} onChange={set(k)} maxLength={500} /></label>)}
      <label className="field check"><input type="checkbox" checked={!!v.important} onChange={set('important')} />중요 표시</label>
      {v.due !== (task.due ?? '') && <p className="hint">마감일이 바뀌면 ‘캘린더 반영 대기’가 됩니다. 기존 일정은 자동으로 지우지 않습니다.</p>}
      <label className="field">{reasonLabel} {reasonRequired ? <em>필수</em> : <span className="hint">(선택)</span>}
        <textarea required={reasonRequired} maxLength={500} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
      </label>
      {s.err && <p className="form-error" role="alert">{s.err}</p>}
      {s.conflict && <ConflictBox c={s.conflict} busy={s.busy} onKeepLatest={() => { s.setConflict(null); onDone(); }} onOverwrite={() => s.save(s.conflict!.mine, finalReason(), s.conflict!.latest.version)} />}
      <div className="panel-foot">
        <button type="button" className="btn" onClick={() => { if (!(dirty || reason) || confirmLeave()) onCancel(); }}>취소</button>
        <button type="submit" className="btn btn-primary" disabled={s.busy || !dirty || (reasonRequired && !reason.trim())}>{s.busy ? '저장 중…' : '저장'}</button>
      </div>
    </form>
  );
}
