import { isDemo } from '../api.ts';

// A local greeting preference only. Never changes the authenticated identity.
// 예시 화면(로그인 전)에서는 이 브라우저에 저장된 내 표시 이름을 읽지도 쓰지도 않는다(항상 '체험').
const key = 'awm.greeting';
let demoName = '';
export function greetingName() {
  if (isDemo()) return demoName;
  try { return localStorage.getItem(key)?.trim() || ''; }
  catch { return ''; }
}
export function saveGreeting(value: string) {
  if (isDemo()) { demoName = value; return true; }
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
    return greetingName() === value;
  } catch { return false; }
}
