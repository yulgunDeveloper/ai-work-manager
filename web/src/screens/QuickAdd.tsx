import { useRef, useState, type FormEvent } from 'react';
import { flushSync } from 'react-dom';
import { PRIORITIES, PRIORITY_LABEL, STATUS_LABEL, type Area, type Task } from '@awm/shared';
import { api, ApiError } from '../api.ts';
import { quickAddArea, savePrefs } from '../persist.ts';
import { newKey, taskSaved, useApp } from '../state.tsx';
import { IconClose, IconPlus } from '../icons.tsx';
import { useUnsaved } from './useUnsaved.ts';

const DETAIL_TEXT = [
  ['nextAction', '다음 행동'], ['doneCriteria', '완료 기준'], ['requester', '요청자'], ['assignee', '담당자'], ['waitReason', '대기 사유'],
] as const;

/**
 * 빠른 등록 / 상세 등록 (DEV-09).
 * 업무명만 입력해도 등록된다. 기본값: 영역 = 설정한 기본 영역 → 최근 사용 → 현재 필터 → 첫 영역, 상태 할 일, 우선순위 보통, 중요 아님, 마감일 없음.
 * One idempotency key per attempt: a retry after a lost response never creates a second task; the button is locked while saving.
 */
export function QuickAdd({ variant = 'inline', onCreated, onClose, startDetailed = false }: {
  variant?: 'inline' | 'panel'; onCreated?: (t: Task) => void; onClose?: () => void; startDetailed?: boolean;
}) {
  const { area: filter, defaultArea, toast, demo, areas } = useApp();
  const key = useRef(newKey());
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [detailed, setDetailed] = useState(startDetailed);
  const initialArea = (): Area => (demo ? filter || '회사' : defaultArea || quickAddArea(filter));
  const [v, setV] = useState({ title: '', area: initialArea() as Area, due: '', important: false, priority: 'NORMAL', status: 'TODO', followUp: '', requestedOn: '',
    nextAction: '', doneCriteria: '', requester: '', assignee: '', waitReason: '' });
  const set = (k: keyof typeof v) => (e: { target: { value: string; checked?: boolean; type?: string } }) => {
    setV((o) => ({ ...o, [k]: e.target.type === 'checkbox' ? !!e.target.checked : e.target.value }));
  };
  const dirty = !!(v.title.trim() || v.due || v.followUp || DETAIL_TEXT.some(([k]) => v[k].trim()));
  useUnsaved(variant === 'panel' && dirty);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busyRef.current) return; // double click / double Enter
    const title = v.title.trim();
    if (!title) return; // empty Enter (e.g. a second Enter right after saving) does nothing; the button is disabled too
    const body: Record<string, unknown> = { key: key.current, title, area: v.area };
    if (v.due) body.due = v.due;
    if (v.important) body.important = true;
    if (detailed) {
      body.priority = v.priority; body.status = v.status;
      if (v.followUp) body.followUp = v.followUp;
      if (v.requestedOn) body.requestedOn = v.requestedOn;
      for (const [k] of DETAIL_TEXT) if (v[k].trim()) body[k] = v[k].trim();
    }
    busyRef.current = true; setBusy(true); setErr(null);
    try {
      const r = await api<{ task: Task; existing: boolean }>('tasks', { method: 'POST', body });
      taskSaved(r.data.task);
      if (!demo) savePrefs({ lastArea: v.area });
      toast(r.data.existing ? '이미 저장된 업무입니다. 중복 없이 기존 업무를 유지했습니다.' : `‘${r.data.task.title}’ 업무를 등록했습니다.`);
      if (r.warning) toast(r.warning, 'warn');
      key.current = newKey();
      // Commit the cleared form first so the unsaved-changes guard is off before onCreated navigates.
      flushSync(() => setV((o) => ({ ...o, title: '', due: '', important: false, followUp: '', requestedOn: '', nextAction: '', doneCriteria: '', requester: '', assignee: '', waitReason: '' })));
      onCreated?.(r.data.task);
    } catch (e) {
      setErr(`${e instanceof ApiError ? e.message : '저장하지 못했습니다.'} 같은 내용으로 다시 저장해도 중복되지 않습니다.`);
    } finally { busyRef.current = false; setBusy(false); }
  }

  return (
    <form className={`quick-add ${variant === 'panel' ? 'panel' : 'card-plain'}`} onSubmit={submit} aria-label="업무 등록">
      {variant === 'panel' && (
        <div className="panel-head">
          <h2>새 업무</h2>
          {onClose && <button type="button" className="icon-btn" onClick={onClose} aria-label="닫기"><IconClose /></button>}
        </div>
      )}
      <div className="qa-main">
        <label className="field qa-title"><span className="sr-only">업무명</span>
          <input name="title" value={v.title} onChange={set('title')} maxLength={200} placeholder="새 업무 입력 후 Enter" autoFocus={variant === 'panel'} enterKeyHint="done" />
        </label>
        <button type="submit" className="btn btn-primary qa-submit" disabled={busy || !v.title.trim()}><IconPlus size={18} />{busy ? '등록 중…' : '등록'}</button>
      </div>
      <div className="qa-options">
        <label className="field compact">영역
          <select name="area" value={v.area} onChange={set('area')}>{areas.map((a) => <option key={a}>{a}</option>)}</select>
        </label>
        <label className="field compact"><span>마감일 <span className="opt">(선택)</span></span>
          <input type="date" name="due" value={v.due} onChange={set('due')} />
        </label>
        <label className="field check compact"><input type="checkbox" checked={v.important} onChange={set('important')} />중요</label>
        <button type="button" className="link qa-more" aria-expanded={detailed} onClick={() => setDetailed((d) => !d)}>{detailed ? '상세 설정 닫기' : '상세 설정'}</button>
      </div>
      {detailed && (
        <div className="qa-detail">
          <div className="field-row">
            <label className="field">우선순위<select value={v.priority} onChange={set('priority')}>{PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}</select></label>
            <label className="field">상태<select value={v.status} onChange={set('status')}>{(['TODO', 'IN_PROGRESS', 'WAITING'] as const).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</select></label>
            <label className="field">확인 예정일<input type="date" value={v.followUp} onChange={set('followUp')} /></label>
            <label className="field">요청일<input type="date" value={v.requestedOn} onChange={set('requestedOn')} /></label>
          </div>
          {DETAIL_TEXT.map(([k, label]) => <label key={k} className="field">{label}<input value={v[k]} onChange={set(k)} maxLength={500} /></label>)}
        </div>
      )}
      {v.due && <p className="hint">마감일이 있는 업무는 ‘캘린더 반영 대기’로 저장됩니다.</p>}
      {err && <p className="form-error" role="alert">{err}</p>}
    </form>
  );
}
