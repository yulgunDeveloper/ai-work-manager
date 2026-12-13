import { useRef, useState, type FormEvent } from 'react';
import { AREAS, PRIORITIES, STATUSES, STATUS_LABEL, type Area, type Task } from '@awm/shared';
import { api, ApiError } from '../api.ts';
import { go } from '../router.ts';
import { newKey, useApp } from '../state.tsx';
import { IconClose } from '../icons.tsx';

export function TaskForm({ onClose }: { onClose: () => void }) {
  const { area, refresh, toast } = useApp();
  const key = useRef(newKey()); // one key per form: retries after a lost response never create a second task
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const f = new FormData(e.currentTarget);
    const s = (k: string) => String(f.get(k) ?? '').trim();
    const body: Record<string, unknown> = {
      key: key.current, title: s('title'), area: s('area') as Area, priority: s('priority'), status: s('status'), important: f.get('important') === 'on',
    };
    for (const k of ['nextAction', 'doneCriteria', 'requester', 'assignee']) if (s(k)) body[k] = s(k);
    if (s('due')) body.due = s('due');
    setBusy(true); setErr(null);
    try {
      const r = await api<{ task: Task; existing: boolean }>('tasks', { method: 'POST', body });
      toast(r.data.existing ? '이미 저장된 업무입니다. 중복 없이 기존 업무를 열었습니다.' : 'Notion에 저장했습니다.');
      if (r.warning) toast(r.warning, 'warn');
      refresh();
      go(`tasks/${r.data.task.id}`, true);
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : '저장하지 못했습니다.');
    } finally { setBusy(false); }
  }

  return (
    <form className="panel" onSubmit={submit} aria-labelledby="new-title">
      <div className="panel-head">
        <h2 id="new-title">새 업무</h2>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="닫기"><IconClose /></button>
      </div>
      <label className="field">업무명 <em>필수</em><input name="title" required maxLength={200} autoFocus placeholder="무엇을 해야 하나요?" /></label>
      <div className="field-row">
        <label className="field">영역 <em>필수</em>
          <select name="area" required defaultValue={area}>
            <option value="" disabled>선택</option>
            {AREAS.map((a) => <option key={a}>{a}</option>)}
          </select>
        </label>
        <label className="field">우선순위<select name="priority" defaultValue="P2">{PRIORITIES.map((p) => <option key={p}>{p}</option>)}</select></label>
        <label className="field">상태<select name="status" defaultValue="TODO">{STATUSES.filter((s) => s !== 'DONE' && s !== 'CANCELLED').map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</select></label>
      </div>
      <div className="field-row">
        <label className="field">마감일<input type="date" name="due" /></label>
        <label className="field check"><input type="checkbox" name="important" />중요 표시</label>
      </div>
      <label className="field">다음 행동<input name="nextAction" maxLength={500} /></label>
      <label className="field">완료 기준<input name="doneCriteria" maxLength={500} /></label>
      <div className="field-row">
        <label className="field">요청자<input name="requester" maxLength={500} /></label>
        <label className="field">담당자<input name="assignee" maxLength={500} /></label>
      </div>
      <p className="hint">마감일을 넣으면 ‘캘린더 반영 대기’로 저장됩니다. 캘린더 등록은 ChatGPT에서 ‘일정 동기화’로 진행합니다.</p>
      {err && <p className="form-error" role="alert">{err} 같은 내용으로 다시 저장해도 중복되지 않습니다.</p>}
      <div className="panel-foot">
        <button type="button" className="btn" onClick={onClose}>취소</button>
        <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? '저장 중…' : '저장'}</button>
      </div>
    </form>
  );
}
