import { useEffect, useRef, useState } from 'react';
import { MOCK_AUTH, isConfigured, renderSignIn } from '../google.ts';

export function Login({ onToken, notice }: { onToken: (t: string) => void; notice?: string | null }) {
  const el = useRef<HTMLDivElement>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (MOCK_AUTH || !isConfigured() || !el.current) return;
    renderSignIn(el.current, onToken).catch((e) => setErr(e.message));
  }, [onToken]);
  return (
    <main className="login">
      <div className="login-card">
        <div className="logo" aria-hidden="true">✓</div>
        <p className="eyebrow">AI WORK MANAGER</p>
        <h1>오늘의 업무</h1>
        <p className="hero-sub">본인 Google 계정으로 로그인하면 Notion에 저장된 업무와 일정을 볼 수 있습니다.</p>
        {notice && <p className="form-error" role="alert">{notice}</p>}
        {MOCK_AUTH ? (
          <>
            <button type="button" className="btn btn-primary btn-block" onClick={() => onToken('owner')}>개발용 로그인 (가상 데이터)</button>
            <button type="button" className="btn btn-block" onClick={() => onToken('stranger')}>허용되지 않은 계정으로 시도</button>
          </>
        ) : isConfigured() ? <div ref={el} className="gsi" /> : <p className="form-error">Google 로그인 설정(VITE_GOOGLE_CLIENT_ID)이 없습니다.</p>}
        {err && <p className="form-error" role="alert">{err}</p>}
      </div>
    </main>
  );
}
