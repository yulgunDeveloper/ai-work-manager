import { AREAS, type Area } from '@awm/shared';
import { lastSuccess, requestCount } from '../api.ts';
import { go } from '../router.ts';
import { useApp } from '../state.tsx';
import { Section } from '../ui.tsx';
import { IconProjects } from '../icons.tsx';

const NAMES: Record<string, string> = { home: '오늘·업무', tasks: '업무 상세', projects: '프로젝트', records: '기록', calendar: '캘린더' };

/** 더보기 (DEV-02): 프로젝트, 설정, 계정, 캘린더, 연결 상태. */
export function More() {
  const { name, calendar, connectCalendar, disconnectCalendar, logout, defaultArea, setDefaultArea } = useApp();
  return (
    <div className="page narrow">
      <header className="page-head"><h1>더보기</h1></header>
      <Section title="바로가기">
        <div className="list">
          <button type="button" className="row menu-row" onClick={() => go('projects')}>
            <div className="row-top"><IconProjects /><span className="row-title">프로젝트</span><span aria-hidden="true">›</span></div>
            <div className="row-sub">프로젝트별 진행 업무, 결정, 지식, 일지</div>
          </button>
        </div>
      </Section>
      <Section title="설정">
        <div className="card-plain">
          <label className="field">빠른 등록 기본 영역
            <select value={defaultArea} onChange={(e) => setDefaultArea(e.target.value as Area | '')}>
              <option value="">자동 (최근 사용 영역)</option>
              {AREAS.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          </label>
          <p className="hint">업무명만 입력해 등록할 때 이 영역이 지정됩니다. 자동이면 최근에 등록한 영역(없으면 현재 영역 필터, 그다음 ‘{AREAS[0]}’)을 씁니다. 이 브라우저에만 저장됩니다.</p>
        </div>
      </Section>
      <Section title="계정">
        <div className="card-plain">
          <p>{name ? `${name}님으로 로그인됨` : '로그인됨'}</p>
          <p className="hint">로그인은 보안 쿠키로 유지되어 새로고침하거나 브라우저를 다시 열어도 이어집니다. 30일 동안 사용하지 않으면 자동으로 로그아웃됩니다. 공용 PC에서는 사용 후 로그아웃하세요.</p>
          <button type="button" className="btn" onClick={logout}>로그아웃</button>
        </div>
      </Section>
      <Section title="캘린더">
        <div className="card-plain">
          <p>Google Calendar 읽기 전용 · {calendar === 'on' ? '연결됨' : calendar === 'denied' ? '권한 거부됨' : '연결 안 됨'}</p>
          <p className="hint">웹은 일정을 조회만 합니다. 일정 등록·변경은 ChatGPT에서 ‘일정 동기화’로 처리합니다.</p>
          {calendar === 'on'
            ? <button type="button" className="btn" onClick={disconnectCalendar}>연결 해제</button>
            : <button type="button" className="btn" onClick={connectCalendar} disabled={calendar === 'connecting'}>캘린더 연결</button>}
        </div>
      </Section>
      <Section title="연결 상태">
        <table className="status-table">
          <thead><tr><th>항목</th><th>마지막 성공 조회</th></tr></thead>
          <tbody>{Object.entries(NAMES).map(([k, label]) => {
            const t = lastSuccess.get(k);
            return <tr key={k}><td>{label}</td><td>{t ? t.toLocaleTimeString('ko-KR', { timeZone: 'Asia/Seoul' }) : '이번 접속에서 조회 안 함'}</td></tr>;
          })}</tbody>
        </table>
        <p className="hint">이번 접속에서 보낸 요청 {requestCount.value}건 (같은 데이터는 다시 요청하지 않고 재사용합니다)</p>
      </Section>
    </div>
  );
}
