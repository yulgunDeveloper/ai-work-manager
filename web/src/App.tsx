import { useCallback, useEffect, useRef, useState } from 'react';
import { AREAS, type Area } from '@awm/shared';
import { api, ApiError, setUnauthorizedHandler } from './api.ts';
import { purgeLegacy } from './persist.ts';
import { clearQueries, fetchQuery } from './query.ts';
import { go, useRoute, type Route } from './router.ts';
import { AppProvider, HOME_KEY, useApp } from './state.tsx';
import { IconCalendar, IconMore, IconRecords, IconRefresh, IconTasks, IconToday } from './icons.tsx';
import { Login } from './screens/Login.tsx';
import { Today } from './screens/Today.tsx';
import { Tasks } from './screens/Tasks.tsx';
import { Projects } from './screens/Projects.tsx';
import { Records } from './screens/Records.tsx';
import { Month } from './screens/Month.tsx';
import { More } from './screens/More.tsx';

type Auth = { phase: 'out'; notice?: string } | { phase: 'checking' } | { phase: 'in'; name: string };

export function App() {
  // Until the server answers whether the session cookie is valid, show neither the login screen nor data (DEV-10).
  const [auth, setAuth] = useState<Auth>({ phase: 'checking' });
  const phase = useRef<Auth['phase']>('checking');
  phase.current = auth.phase;

  const signedOut = useCallback((notice?: string) => { clearQueries(); setAuth({ phase: 'out', notice }); }, []);

  useEffect(() => {
    purgeLegacy();
    setUnauthorizedHandler(() => {
      if (phase.current === 'in') signedOut('로그인이 만료되었습니다. 다시 로그인하세요.');
    });
    let alive = true;
    // Start loading the Today data in parallel with the session check; if the session is invalid it is discarded.
    void fetchQuery(HOME_KEY);
    api<{ name: string }>('me').then(
      (me) => { if (alive) setAuth({ phase: 'in', name: me.data.name }); },
      (e) => {
        if (!alive) return;
        clearQueries();
        if (e instanceof ApiError && (e.status === 401 || e.status === 403)) setAuth({ phase: 'out', notice: e.status === 403 ? e.message : undefined });
        else setAuth({ phase: 'out', notice: e instanceof ApiError ? `${e.message} 잠시 후 다시 시도하세요.` : undefined });
      },
    );
    return () => { alive = false; };
  }, [signedOut]);

  /** Google ID token → server session cookie (one exchange; the token is not kept). */
  const onToken = useCallback(async (credential: string) => {
    setAuth({ phase: 'checking' });
    try {
      const r = await api<{ name: string }>('auth/session', { method: 'POST', body: { credential } });
      clearQueries();
      void fetchQuery(HOME_KEY);
      setAuth({ phase: 'in', name: r.data.name });
    } catch (e) {
      const msg = e instanceof ApiError && e.status === 403 ? '이 계정은 접근이 허용되지 않았습니다. 본인 계정으로 다시 로그인하세요.'
        : e instanceof ApiError ? e.message : '로그인하지 못했습니다.';
      setAuth({ phase: 'out', notice: msg });
    }
  }, []);

  if (auth.phase !== 'in') {
    return auth.phase === 'checking'
      ? <main className="login" aria-busy="true"><div className="login-card"><div className="logo" aria-hidden="true">✓</div><p className="hero-sub">불러오는 중…</p></div></main>
      : <Login onToken={onToken} notice={auth.notice} />;
  }
  return <AppProvider name={auth.name} onLogout={() => signedOut()}><Shell /></AppProvider>;
}

const NAV = [
  { tab: 'today', label: '오늘', Icon: IconToday },
  { tab: 'tasks', label: '업무 목록', Icon: IconTasks },
  { tab: 'month', label: '월간', Icon: IconCalendar },
  { tab: 'records', label: '기록', Icon: IconRecords },
  { tab: 'more', label: '더보기', Icon: IconMore },
] as const;

function Shell() {
  const route = useRoute();
  const { area, setArea, refresh } = useApp();
  useEffect(() => { if (!location.hash) go('today', true); }, []);
  useEffect(() => { document.querySelector('main')?.scrollTo?.(0, 0); }, [route.tab]);
  // 프로젝트 moved under 더보기 (DEV-02): highlight 더보기 while on it.
  const current = route.tab === 'projects' ? 'more' : route.tab;

  return (
    <div className="shell">
      <a className="skip" href="#main">본문으로 건너뛰기</a>
      <nav className="nav" aria-label="주 메뉴">
        <a className="brand" href="#/today" title="홈으로 (새로고침)"
          onClick={(e) => { e.preventDefault(); location.hash = '#/today'; location.reload(); }}>
          <span className="logo sm" aria-hidden="true">✓</span>Work Manager
        </a>
        {NAV.map(({ tab, label, Icon }) => (
          <a key={tab} href={`#/${tab}`} className={current === tab ? 'on' : ''} aria-current={current === tab ? 'page' : undefined}>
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
    case 'month': return <Month route={route} />;
    case 'records': return <Records route={route} />;
    case 'more': return <More />;
    default: return <Today />;
  }
}
