import { createApp } from './app.ts';
import { googleVerifier } from './auth.ts';
import { HttpNotion } from './notion.ts';

export interface Env {
  NOTION_TOKEN: string;
  GOOGLE_CLIENT_ID: string;
  ALLOWED_SUBS: string;
  ALLOWED_ORIGINS: string;
  CALENDAR_IDS?: string;
  DS_TASKS: string; DS_PROJECTS: string; DS_JOURNALS: string; DS_KNOWLEDGE: string; DS_DECISIONS: string;
}

const list = (s: string | undefined) => (s ?? '').split(',').map((x) => x.trim()).filter(Boolean);
let cached: { key: string; app: (r: Request) => Promise<Response> } | null = null;

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const key = [env.GOOGLE_CLIENT_ID, env.ALLOWED_SUBS, env.ALLOWED_ORIGINS, env.CALENDAR_IDS].join('|');
    if (!cached || cached.key !== key) {
      if (!env.NOTION_TOKEN || !env.GOOGLE_CLIENT_ID || !env.ALLOWED_SUBS)
        return new Response(JSON.stringify({ code: 'NOT_CONFIGURED', message: '서버 설정이 완료되지 않았습니다.', requestId: '', retryable: false }), { status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
      cached = {
        key,
        app: createApp({
          notion: new HttpNotion(env.NOTION_TOKEN),
          verify: googleVerifier({ clientId: env.GOOGLE_CLIENT_ID, allowedSubs: list(env.ALLOWED_SUBS) }),
          ds: { tasks: env.DS_TASKS, projects: env.DS_PROJECTS, journal: env.DS_JOURNALS, knowledge: env.DS_KNOWLEDGE, decision: env.DS_DECISIONS },
          origins: list(env.ALLOWED_ORIGINS),
          calendars: list(env.CALENDAR_IDS || 'primary'),
        }),
      };
    }
    return cached.app(req);
  },
};
