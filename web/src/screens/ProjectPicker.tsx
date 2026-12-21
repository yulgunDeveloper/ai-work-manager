import { useState, type KeyboardEvent } from 'react';
import { plainId, type Project } from '@awm/shared';
import { api, ApiError } from '../api.ts';
import { invalidatePrefix } from '../query.ts';
import { go } from '../router.ts';
import { useApi, useApp } from '../state.tsx';
import { tagColor } from './Today.tsx';

/** 프로젝트 ID → 이름. 프로젝트 목록을 한 번 읽어 쓴다. */
export function useProjectNames(extra: Project[] = []) {
  const q = useApi<Project[]>('projects');
  const all = [...(q.data ?? []), ...extra.filter((p) => !(q.data ?? []).some((x) => plainId(x.id) === plainId(p.id)))];
  const byId = new Map(all.map((p) => [plainId(p.id), p]));
  return { all, name: (id: string) => byId.get(plainId(id))?.title ?? null, loading: q.loading, reload: q.reload };
}

/** 업무 상세: 연결된 프로젝트를 이름표로 보여 주고, 누르면 그 프로젝트로 간다. */
export function TaskProjects({ ids }: { ids: string[] }) {
  const { name } = useProjectNames();
  if (!ids.length) return <span className="muted">(없음)</span>;
  return (
    <span className="proj-tags">
      {ids.map((id) => (
        <button key={id} type="button" className={`proj-tag proj-link pt-${tagColor(id)}`} onClick={() => go(`projects/${id}`)} title="프로젝트 보기">
          {name(id) ?? '프로젝트'}
        </button>
      ))}
    </span>
  );
}

/** 수정 화면: 기존 프로젝트를 고르거나, 새 이름을 쓰고 Enter를 누르면 바로 만들어 연결한다. */
export function ProjectPicker({ value, onChange, area }: { value: string[]; onChange: (ids: string[]) => void; area: string }) {
  const { toast } = useApp();
  const [made, setMade] = useState<Project[]>([]);
  const { all, name } = useProjectNames(made);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const chosen = new Set(value.map(plainId));
  const q = text.trim().toLowerCase();
  const open = all.filter((p) => !chosen.has(plainId(p.id)) && p.status !== '종료');
  const options = (q ? open.filter((p) => p.title.toLowerCase().includes(q)) : open).slice(0, 8);
  const exact = all.find((p) => p.title.trim().toLowerCase() === q);

  const add = (id: string) => { if (!chosen.has(plainId(id))) onChange([...value, id]); setText(''); setErr(null); };
  async function enter() {
    const title = text.trim();
    if (!title || busy) return;
    if (exact) { add(exact.id); return; }
    setBusy(true); setErr(null);
    try {
      const r = await api<{ project: Project; existing: boolean }>('projects', { method: 'POST', body: { title, area } });
      setMade((m) => [...m, r.data.project]);
      invalidatePrefix('projects', 'home');
      add(r.data.project.id);
      toast(r.data.existing ? `‘${r.data.project.title}’ 프로젝트를 연결했습니다.` : `‘${r.data.project.title}’ 프로젝트를 만들었습니다.`, 'ok');
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : '프로젝트를 만들지 못했습니다.');
    } finally { setBusy(false); }
  }
  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter') return;
    e.preventDefault(); // 업무 저장(폼 제출)으로 넘어가지 않게
    if (e.nativeEvent.isComposing) return; // 한글 입력 중 Enter는 글자 확정용
    void enter();
  }

  return (
    <div className="field proj-pick">
      <span id="proj-pick-label">프로젝트</span>
      {value.length > 0 && (
        <div className="proj-tags" aria-label="연결된 프로젝트">
          {value.map((id) => {
            const n = name(id) ?? '프로젝트';
            return (
              <span key={id} className={`proj-tag proj-chosen pt-${tagColor(id)}`}>
                {n}
                <button type="button" className="proj-x" aria-label={`${n} 연결 해제`} onClick={() => onChange(value.filter((x) => x !== id))}>×</button>
              </span>
            );
          })}
        </div>
      )}
      <input
        aria-labelledby="proj-pick-label" value={text} maxLength={100} disabled={busy}
        placeholder="프로젝트 이름을 쓰고 Enter" onChange={(e) => { setText(e.target.value); setErr(null); }} onKeyDown={onKey}
      />
      {options.length > 0 && (
        <div className="proj-options" aria-label="기존 프로젝트에서 선택">
          {options.map((p) => <button key={p.id} type="button" className={`proj-tag proj-option pt-${tagColor(p.id)}`} onClick={() => add(p.id)}>+ {p.title}</button>)}
        </div>
      )}
      <p className="hint">
        {busy ? '프로젝트를 만드는 중…'
          : q && !exact ? `Enter를 누르면 ‘${text.trim()}’ 프로젝트를 새로 만들어 연결합니다.`
          : '아래 목록에서 고르거나, 새 이름을 쓰고 Enter를 누르면 프로젝트가 만들어집니다.'}
      </p>
      {err && <p className="form-error" role="alert">{err}</p>}
    </div>
  );
}
