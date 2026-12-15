// A local greeting preference only. Never changes the authenticated identity.
const key = 'awm.greeting';
export function greetingName() {
  try { return localStorage.getItem(key)?.trim() || ''; }
  catch { return ''; }
}
export function saveGreeting(value: string) {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
    return greetingName() === value;
  } catch { return false; }
}
