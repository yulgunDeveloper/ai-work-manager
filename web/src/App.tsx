import { useCallback, useEffect, useState } from 'react';
import { AREAS, type Area } from '@awm/shared';
import { api, ApiError, setSession } from './api.ts';
import { go, useRoute, type Route } from './router.ts';
import { AppProvider, useApp } from './state.tsx';
import { IconMeetings, IconMore, IconProjects, IconRecords, IconRefresh, IconTasks, IconToday } from './icons.tsx';
import { Login } from './screens/Login.tsx';
import { Today } from './screens/Today.tsx';
import { Tasks } from './screens/Tasks.tsx';
import { Projects } from './screens/Projects.tsx';
import { Records } from './screens/Records.tsx';
import { More } from './screens/More.tsx';

type Auth = { phase: 'out'; notice?: string } | { phase: 'checking' } | { phase: 'in'; name: string };

export function App() {
  const [auth, setAuth] = useState<Auth>({ phase: 'out' });
  const signOut = useCallback((notice?: string) => { setSession(null); setAuth({ phase: 'out', notice }); }, []);

  const onToken = useCallback(async (idToken: string) => {
    setAuth({ phase: 'checking' });
    setSession({ idToken, calendarToken: null, onUnauthorized: () => signOut('로그인이 만료되었습니다. 다시 로그인하세요.') });
    try {
      const me = await api<{ allowed: boolean; name: string }>('me');
      setAuth({ phase: 'in', name: me.data.name });
    } catch (e) {
      setSession(null);
      const msg = e instanceof ApiError && e.status === 403 ? '이 계정은 접근이 허용되지 않았습니다. 본인 계정으로 다시 로그인하세요.'
        : e instanceof ApiError ? e.message : '로그인하지 못했습니다.';
      setAuth({ phase: 'out', notice: msg });
    }
  }, [signOut]);

  if (auth.phase !== 'in') {
    return auth.phase === 'checking'
      ? <main className="login"><div className="login-card"><p className="hero-sub">본인 확인 중…</p></div></main>
      : <Login onToken={onToken} notice={auth.notice} />;
  }
  return <AppProvider name={auth.name} onLogout={() => setAuth({ phase: 'out' })}><Shell /></AppProvider>;
}

const NAV = [
  { tab: 'today', label: '오늘', Icon: IconToday },
  { tab: 'tasks', label: '업무', Icon: IconTasks },
  { tab: 'projects', label: '프로젝트', Icon: IconProjects },
  { tab: 'records', label: '기록', Icon: IconRecords },
  { tab: 'meetings', label: '회의록', Icon: IconMeetings },
  { tab: 'more', label: '더보기', Icon: IconMore },
] as const;

function Shell() {
  const route = useRoute();
  const { area, setArea, refresh } = useApp();
  useEffect(() => { if (!location.hash) go('today', true); }, []);
  useEffect(() => { document.querySelector('main')?.scrollTo?.(0, 0); }, [route.tab]);

  return (
    <div className="shell">
      <a className="skip" href="#main">본문으로 건너뛰기</a>
      <nav className="nav" aria-label="주 메뉴">
        <div className="brand"><span className="logo sm" aria-hidden="true">✓</span>Work Manager</div>
        {NAV.map(({ tab, label, Icon }) => (
          <a key={tab} href={`#/${tab}`} className={route.tab === tab ? 'on' : ''} aria-current={route.tab === tab ? 'page' : undefined}>
            <Icon size={22} /><span>{label}</span>
          </a>
        ))}
      </nav>
      <div className="body">
        <div className="topbar">
          <label className="area-select">
            <span className="sr-only">영역</span>
            <select value={area} onChange={(e) => setArea(e.target.value as Area | '')}>
              <option value="">전체 영역</option>
              {AREAS.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          </label>
          <button type="button" className="icon-btn" onClick={refresh} aria-label="새로고침" title="새로고침"><IconRefresh /></button>
        </div>
        <main id="main" tabIndex={-1}><Screen route={route} /></main>
      </div>
    </div>
  );
}

function Screen({ route }: { route: Route }) {
  switch (route.tab) {
    case 'tasks': return <Tasks route={route} />;
    case 'projects': return <Projects route={route} />;
    case 'meetings':
    case 'records': return <Records key={route.tab} route={route} />;
    case 'more': return <More />;
    default: return <Today />;
  }
}
