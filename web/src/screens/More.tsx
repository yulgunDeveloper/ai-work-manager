import { useState, type FormEvent } from 'react';
import { AREAS, type Area } from '@awm/shared';
import { lastSuccess, requestCount } from '../api.ts';
import { go } from '../router.ts';
import { useApp } from '../state.tsx';
import { IconCalendar, IconProjects } from '../icons.tsx';
import { greetingName, saveGreeting } from './displayName.ts';
import { useUnsaved } from './useUnsaved.ts';
import './More.css';

const NAMES: Record<string, string> = { home: '오늘·업무', tasks: '업무 상세', projects: '프로젝트', records: '기록', calendar: '캘린더' };

export function More() {
  const { name, calendar, connectCalendar, disconnectCalendar, logout, defaultArea, setDefaultArea, toast } = useApp();
  const [saved, setSaved] = useState(greetingName);
  const [draft, setDraft] = useState(saved);
  const [error, setError] = useState(false);
  const value = draft.trim();
  const dirty = value !== saved;
  useUnsaved(dirty);
  const preview = value || name;
  const connected = calendar === 'on';

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!dirty) return;
    if (!saveGreeting(value)) { setError(true); return; }
    setSaved(value);
    setDraft(value);
    setError(false);
    toast(value ? '표시 이름을 저장했습니다.' : '계정 이름으로 되돌렸습니다.', 'ok');
  }

  return (
    <div className="page narrow more-page">
      <header><h1>더보기</h1></header>
      <section className="more-box" aria-label="개인 설정">
        <div className="more-line">
          <span className="more-avatar" aria-hidden="true">{Array.from(saved || name || '나')[0]}</span>
          <div className="more-grow"><strong>{name || 'Google 계정'}</strong><small>Google 계정으로 로그인 중</small></div>
          <button type="button" className="btn btn-small" onClick={logout}>로그아웃</button>
        </div>
        <form onSubmit={submit} className="more-settings">
          <div>
            <label htmlFor="greeting-name">오늘 화면 표시 이름</label>
            <div className="more-line">
              <input id="greeting-name" value={draft} maxLength={30} autoComplete="off" placeholder={name || '표시 이름 입력'}
                onChange={e => { setDraft(e.target.value); setError(false); }} aria-describedby="greeting-hint" />
              <button className="btn btn-primary btn-small" type="submit" disabled={!dirty}>저장</button>
            </div>
            <small id="greeting-hint">미리보기　<span>{preview ? preview + '님, ' : ''}오늘 할 일</span></small>
            {error && <p role="alert" className="form-error">저장하지 못했습니다. 브라우저 저장 권한을 확인하세요.</p>}
          </div>
          <label>업무 등록 기본 영역
            <select value={defaultArea} onChange={e => setDefaultArea(e.target.value as Area | '')}>
              <option value="">자동 (최근 사용 영역)</option>
              {AREAS.map(a => <option key={a} value={a}>{a}</option>)}
            </select>
          </label>
          <small>설정은 이 브라우저에 저장됩니다. 이름을 비우고 저장하면 계정 이름을 사용합니다.</small>
        </form>
      </section>
      <section className="more-box" aria-label="바로가기 및 연결">
        <button type="button" className="more-line more-project" onClick={() => go('projects')}>
          <IconProjects size={19} /><strong className="more-grow">프로젝트</strong>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="m6 3 5 5-5 5" stroke="currentColor" strokeWidth="1.5"/></svg>
        </button>
        <div className="more-line">
          <IconCalendar size={19} />
          <div className="more-grow"><strong>Google Calendar</strong>
            <small>{connected ? '연결됨 · 조회 전용' : calendar === 'denied' ? '권한 거부됨' : calendar === 'connecting' ? '연결 중…' : '연결 안 됨'}</small>
          </div>
          <button type="button" className="btn btn-small" disabled={calendar === 'connecting'} onClick={connected ? disconnectCalendar : connectCalendar}>
            {connected ? '연결 해제' : '캘린더 연결'}
          </button>
        </div>
        <details>
          <summary>연결 상태</summary>
          <table className="status-table">
            <thead><tr><th>항목</th><th>마지막 성공 조회</th></tr></thead>
            <tbody>{Object.entries(NAMES).map(([k, label]) => {
              const t = lastSuccess.get(k);
              return <tr key={k}><td>{label}</td><td>{t ? t.toLocaleTimeString('ko-KR', { timeZone: 'Asia/Seoul' }) : '조회 전'}</td></tr>;
            })}</tbody>
          </table>
          <small>이번 접속에서 보낸 요청 {requestCount.value}건</small>
        </details>
      </section>
      <small>공용 컴퓨터에서는 사용 후 로그아웃하세요.</small>
    </div>
  );
}
