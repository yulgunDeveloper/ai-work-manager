import { lastSuccess } from '../api.ts';
import { useApp } from '../state.tsx';
import { Section } from '../ui.tsx';

const NAMES: Record<string, string> = { home: '오늘', tasks: '업무', projects: '프로젝트', records: '기록', calendar: '캘린더' };

export function More() {
  const { name, calendar, connectCalendar, disconnectCalendar, logout } = useApp();
  return (
    <div className="page narrow">
      <header className="page-head"><h1>더보기</h1></header>
      <Section title="계정">
        <div className="card-plain">
          <p>{name ? `${name}님으로 로그인됨` : '로그인됨'}</p>
          <p className="hint">로그인 정보와 불러온 데이터는 이 탭의 메모리에만 있습니다. 로그아웃하거나 탭을 닫으면 사라집니다.</p>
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
      </Section>
    </div>
  );
}
