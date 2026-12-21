import { useEffect, useRef, useState } from 'react';
import { MOCK_AUTH, isConfigured, renderSignIn } from '../google.ts';

export function Login({ onToken, notice, onDemo }: { onToken: (t: string) => void; notice?: string | null; onDemo?: () => void }) {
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
          // 개발용(로컬 목 서버 전용). Shift를 누른 채 누르면 허용되지 않은 계정으로 시도한다(테스트용, 화면에는 버튼을 두지 않는다).
          <button type="button" className="btn btn-primary btn-block" onClick={(e) => onToken(e.shiftKey ? 'stranger' : 'owner')}>개발용 로그인 (가상 데이터)</button>
        ) : isConfigured() ? <div ref={el} className="gsi" /> : <p className="form-error">Google 로그인 설정(VITE_GOOGLE_CLIENT_ID)이 없습니다.</p>}
        {err && <p className="form-error" role="alert">{err}</p>}
        {onDemo && <button type="button" className="link login-demo" onClick={onDemo}>로그인 없이 예시 화면 둘러보기</button>}
      </div>
    </main>
  );
}
