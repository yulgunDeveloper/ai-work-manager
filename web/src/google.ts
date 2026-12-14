/** Google Identity Services: ID token for sign-in, separate read-only consent for Calendar. */
declare global { interface Window { google?: any } }

const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '';
export const MOCK_AUTH = import.meta.env.VITE_MOCK_AUTH === '1';
export const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.readonly';

let loading: Promise<void> | null = null;
export function loadGis(): Promise<void> {
  if (window.google?.accounts) return Promise.resolve();
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => { loading = null; reject(new Error('Google 로그인 스크립트를 불러오지 못했습니다.')); };
    document.head.appendChild(s);
  });
  return loading;
}

export function isConfigured() { return MOCK_AUTH || !!CLIENT_ID; }

export async function renderSignIn(el: HTMLElement, onToken: (idToken: string) => void) {
  await loadGis();
  window.google.accounts.id.initialize({
    client_id: CLIENT_ID,
    callback: (r: { credential: string }) => onToken(r.credential),
    auto_select: true,
    cancel_on_tap_outside: true,
    use_fedcm_for_prompt: true,
  });
  window.google.accounts.id.renderButton(el, { theme: 'outline', size: 'large', shape: 'pill', text: 'signin_with', locale: 'ko', width: 280 });
}

/**
 * 이미 한 번 로그인한 계정으로 새 ID 토큰을 조용히 받는다(Google 자동 로그인).
 * 받지 못하면(자동 로그인 불가·거부·시간 초과) null.
 */
export async function silentSignIn(timeoutMs = 10_000): Promise<string | null> {
  if (MOCK_AUTH || !CLIENT_ID) return null;
  try { await loadGis(); } catch { return null; }
  return new Promise((resolve) => {
    let done = false;
    const finish = (v: string | null) => { if (!done) { done = true; clearTimeout(t); resolve(v); } };
    const t = setTimeout(() => finish(null), timeoutMs);
    try {
      window.google.accounts.id.initialize({
        client_id: CLIENT_ID,
        callback: (r: { credential?: string }) => finish(r.credential ?? null),
        auto_select: true,
        cancel_on_tap_outside: true,
        use_fedcm_for_prompt: true,
      });
      window.google.accounts.id.prompt((n: any) => {
        const dismissed = n?.isDismissedMoment?.() && n?.getDismissedReason?.() !== 'credential_returned';
        if (n?.isSkippedMoment?.() || dismissed || n?.isNotDisplayed?.()) finish(null);
      });
    } catch { finish(null); }
  });
}

export function cancelSilentSignIn() {
  try { window.google?.accounts.id.cancel(); } catch { /* not loaded */ }
}

export function signOutGoogle() {
  try { window.google?.accounts.id.disableAutoSelect(); } catch { /* not loaded */ }
}

/** Asks for calendar.readonly. Resolves with an access token, or rejects if the user declines. */
export async function requestCalendar(hint?: string): Promise<{ token: string; expiresIn: number }> {
  if (MOCK_AUTH) return { token: 'mock-calendar-token', expiresIn: 3600 };
  await loadGis();
  return new Promise((resolve, reject) => {
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID,
      scope: CALENDAR_SCOPE,
      hint,
      callback: (r: { access_token?: string; expires_in?: number; error?: string }) =>
        r.access_token ? resolve({ token: r.access_token, expiresIn: Number(r.expires_in ?? 3600) }) : reject(new Error(r.error ?? 'denied')),
      error_callback: (e: { type?: string }) => reject(new Error(e?.type ?? 'denied')),
    });
    client.requestAccessToken({ prompt: '' });
  });
}

export function revokeCalendar(token: string) {
  try { window.google?.accounts.oauth2.revoke(token, () => {}); } catch { /* ignore */ }
}
