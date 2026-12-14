import { useCallback, useEffect, useRef, useState } from 'react';
import { AREAS, type Area } from '@awm/shared';
import { api, ApiError, getSession, setSession } from './api.ts';
import { silentSignIn } from './google.ts';
import { clearLogin, loadLogin, saveLogin, tokenExpiry } from './persist.ts';
import { TOKEN_REFRESHED } from './state.tsx';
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
  const [auth, setAuth] = useState<Auth>(() => (loadLogin() ? { phase: 'checking' } : { phase: 'out' }));
  const signOut = useCallback((notice?: string) => { clearLogin(); setSession(null); setAuth({ phase: 'out', notice }); }, []);
  const name = useRef('');

  /** 1시간짜리 ID 토큰을 Google 자동 로그인으로 조용히 갱신. 성공하면 화면 데이터를 다시 불러온다. */
  const refreshing = useRef<Promise<boolean> | null>(null);
  const refreshToken = useCallback(() => {
    refreshing.current ??= silentSignIn().then((t) => {
      refreshing.current = null;
      const s = getSession();
      if (!t || !s) return false;
      s.idToken = t;
      saveLogin(t, name.current);
      window.dispatchEvent(new Event(TOKEN_REFRESHED));
      return true;
    });
    return refreshing.current;
  }, []);

  const onToken = useCallback(async (idToken: string) => {
    setAuth({ phase: 'checking' });
    setSession({
      idToken, calendarToken: null,
      onUnauthorized: () => { refreshToken().then((ok) => { if (!ok) signOut('로그인이 만료되었습니다. 다시 로그인하세요.'); }); },
    });
    try {
      const me = await api<{ allowed: boolean; name: string }>('me');
      name.current = me.data.name;
      saveLogin(idToken, me.data.name);
      setAuth({ phase: 'in', name: me.data.name });
    } catch (e) {
      setSession(null);
      clearLogin();
      const msg = e instanceof ApiError && e.status === 403 ? '이 계정은 접근이 허용되지 않았습니다. 본인 계정으로 다시 로그인하세요.'
        : e instanceof ApiError ? e.message : '로그인하지 못했습니다.';
      setAuth({ phase: 'out', notice: msg });
    }
  }, [signOut, refreshToken]);

  // 창을 다시 열었을 때: 오늘 로그인한 기록이 있으면 로그인 화면 없이 이어서 들어간다.
  useEffect(() => {
    const stored = loadLogin();
    if (!stored) return;
    name.current = stored.name;
    (async () => {
      let token: string | null = stored.idToken;
      if (tokenExpiry(token) - Date.now() < 60_000) token = await silentSignIn();
      if (token) onToken(token);
      else setAuth({ phase: 'out' });
    })();
  }, [onToken]);

  // 로그인 중에는 토큰 만료 5분 전에 미리 갱신하고, 절전에서 깨어나 탭으로 돌아왔을 때도 확인한다.
  useEffect(() => {
    if (auth.phase !== 'in') return;
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      clearTimeout(timer);
      const s = getSession();
      if (!s) return;
      const wait = tokenExpiry(s.idToken) - Date.now() - 5 * 60_000;
      if (!Number.isFinite(wait)) return;
      timer = setTimeout(() => { refreshToken().then(schedule); }, Math.max(wait, 0));
    };
    const onVisible = () => {
      const s = getSession();
      if (!document.hidden && s && tokenExpiry(s.idToken) - Date.now() < 5 * 60_000) refreshToken().then(schedule);
    };
    schedule();
    window.addEventListener(TOKEN_REFRESHED, schedule);
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearTimeout(timer); window.removeEventListener(TOKEN_REFRESHED, schedule); document.removeEventListener('visibilitychange', onVisible); };
  }, [auth.phase, refreshToken]);

  if (auth.phase !== 'in') {
    return auth.phase === 'checking'
      ? <main className="login"><div className="login-card"><p className="hero-sub">본인 확인 중…</p></div></main>
      : <Login onToken={onToken} notice={auth.notice} />;
  }
  return <AppProvider name={auth.name} onLogout={() => { clearLogin(); setAuth({ phase: 'out' }); }}><Shell /></AppProvider>;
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
        <a className="brand" href="#/today" title="홈으로 (새로고침)"
          onClick={(e) => { e.preventDefault(); location.hash = '#/today'; location.reload(); }}>
          <span className="logo sm" aria-hidden="true">✓</span>Work Manager
        </a>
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
