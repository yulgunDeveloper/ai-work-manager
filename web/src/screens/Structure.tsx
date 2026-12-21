import { useEffect, useState } from 'react';
import {
  STRUCTURE_MAX, STRUCTURE_SAMPLE, STRUCTURE_STATE_LABEL, cycleState, fileNote, parseStructure,
  type StructFile,
  type StructState, type Structure, type StructureDoc,
} from '@awm/shared';
import { ApiError, api } from '../api.ts';
import { Empty, ErrorNote, Section } from '../ui.tsx';
import { useUnsaved } from './useUnsaved.ts';

/** 프로젝트 코드 구조도: Notion 프로젝트 본문의 '코드 구조' 글을 그림으로 보여 주고 고친다. */
export function StructureSection({ projectId, doc, failed, onSaved }: {
  projectId: string; doc: StructureDoc | null; failed?: boolean; onSaved: () => void;
}) {
  // 상자를 눌러 바꾼 상태는 바로 저장하므로, 화면은 마지막으로 저장된 글과 버전을 직접 들고 있는다.
  const [cur, setCur] = useState(doc);
  useEffect(() => setCur(doc), [doc?.version]); // eslint-disable-line react-hooks/exhaustive-deps
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const editing = draft !== null;
  const dirty = editing && draft !== (cur?.text ?? '');
  useUnsaved(dirty || saving);

  async function send(text: string) {
    const r = await api<{ structure: StructureDoc }>(`projects/${projectId}`, { method: 'PATCH', body: { structure: text, version: cur!.version } });
    setCur(r.data.structure);
  }
  const fail = (e: unknown) => setError(e instanceof ApiError ? e : new ApiError(0, 'UNKNOWN', '저장하지 못했습니다.', true));

  async function save() {
    if (!cur || draft === null) return;
    setSaving(true); setError(null);
    try {
      await send(draft);
      setDraft(null);
      onSaved();
    } catch (e) { fail(e); } finally { setSaving(false); }
  }

  /** 상자 클릭: 대기 → 진행 중 → 완료 → 대기. 편집 중이면 글만 바꾸고, 아니면 바로 저장한다. */
  async function cycle(f: StructFile) {
    if (editing) { setDraft(cycleState(draft, f.line)); return; }
    if (!cur || saving) return;
    const before = cur;
    setCur({ ...cur, text: cycleState(cur.text, f.line) }); // 먼저 바꿔 보여 주고, 실패하면 되돌린다
    setSaving(true); setError(null);
    try { await send(cycleState(before.text, f.line)); onSaved(); }
    catch (e) { setCur(before); fail(e); } finally { setSaving(false); }
  }

  const action = failed || !cur ? null : editing ? null : (
    <button type="button" className="btn btn-small" disabled={saving} onClick={() => { setError(null); setDraft(cur.text || STRUCTURE_SAMPLE); }}>{cur.text ? '편집' : '만들기'}</button>
  );
  const shown = parseStructure(editing ? draft : cur?.text ?? '');
  return (
    <Section title="코드 구조" action={action} id="s-structure">
      {failed ? <Empty>코드 구조를 불러오지 못했습니다.</Empty> : (
        <>
          {editing && (
            <div className="struct-edit">
              <label className="field">구조도 글
                <textarea value={draft} rows={12} maxLength={STRUCTURE_MAX} spellCheck={false} onChange={(e) => setDraft(e.target.value)} aria-describedby="struct-help" />
              </label>
              <p id="struct-help" className="hint">
                <code># 이름</code> 맨 위 상자 · <code>## 묶음</code> 열 · <code>파일 | 상태 | 설명</code> 상자.
                상태는 대기(회색)·진행중(주황)·완료(초록)로 나오며, 그 밖의 말은 설명에 붙습니다. 아래 그림의 상자를 눌러도 바뀝니다.
              </p>
              {/* 편집 중 오류는 여기, 상자 클릭 오류는 그림 위에 */}
              {error && <ErrorNote error={error} compact />}
              <div className="struct-actions">
                <button type="button" className="btn btn-primary btn-small" disabled={saving || !dirty} onClick={save}>{saving ? '저장 중…' : '저장'}</button>
                <button type="button" className="btn btn-small" disabled={saving} onClick={() => { setDraft(null); setError(null); }}>취소</button>
              </div>
            </div>
          )}
          {!editing && error && <ErrorNote error={error} compact />}
          {shown.root || shown.groups.length ? <StructureTree s={shown} onCycle={cycle} busy={saving} /> : !editing && (
            <Empty>아직 구조도가 없습니다. 만들기를 눌러 파일 구성을 적어 두세요. 내용은 Notion 프로젝트 본문의 '코드 구조' 아래에 저장됩니다.</Empty>
          )}
        </>
      )}
    </Section>
  );
}

export function StructureTree({ s, onCycle, busy }: { s: Structure; onCycle?: (f: StructFile) => void; busy?: boolean }) {
  const used = new Set(s.groups.flatMap((g) => g.files.map((f) => f.state)));
  return (
    <figure className="struct" aria-label={`${s.root || '프로젝트'} 코드 구조`}>
      {s.root && <div className="struct-root"><span className="struct-box">{s.root}</span></div>}
      <div className={`struct-groups${s.root ? ' has-root' : ''}`}>
        {s.groups.map((g, i) => (
          <div key={i} className="struct-group">
            {g.name && <div className="struct-box struct-head">{g.name}</div>}
            <ul className="struct-files">
              {g.files.map((f, j) => (
                <li key={j}>
                  <button type="button" className={`struct-box struct-file st-${f.state}`} disabled={!onCycle} aria-busy={busy || undefined}
                    title="누르면 대기 → 진행중 → 완료 순으로 바뀝니다"
                    aria-label={`${f.name}, ${STRUCTURE_STATE_LABEL[f.state]}. 눌러서 ${STRUCTURE_STATE_LABEL[f.state === 'later' ? 'now' : f.state === 'now' ? 'done' : 'later']}(으)로 바꾸기`}
                    onClick={() => !busy && onCycle?.(f)}>
                    <strong>{f.name}</strong>
                    <span>{[STRUCTURE_STATE_LABEL[f.state], fileNote(f)].filter(Boolean).join(' · ')}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      {used.size > 0 && (
        <figcaption className="struct-legend">
          {(['done', 'now', 'later'] as StructState[]).filter((k) => used.has(k)).map((k) => <span key={k}><i className={`st-${k}`} />{STRUCTURE_STATE_LABEL[k]}</span>)}
        </figcaption>
      )}
    </figure>
  );
}
