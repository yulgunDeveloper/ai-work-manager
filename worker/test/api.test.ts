import { describe, expect, it } from 'vitest';
import { setup, ORIGIN } from './helpers.ts';
import { DS, d, r, sel, st, t } from '../src/testing/seed.ts';
import { TASK } from '../src/schema.ts';

const A = { title: 'API 구조 분석 결과 공유', area: '회사', due: '2026-12-18', doneCriteria: '분석 결과 공유', requester: '팀장', assignee: '본인' };
const key = (n = 1) => `key-${n}-abcdefgh`;

describe('TC-16 authentication', () => {
  it('returns 401 without login and 403 for another account, with no data', async () => {
    const { call } = setup();
    const anon = await call('GET', '/api/home', undefined, {}, null);
    expect(anon.status).toBe(401);
    expect(anon.json).not.toHaveProperty('data');
    const other = await call('GET', '/api/tasks', undefined, {}, 'stranger');
    expect(other.status).toBe(403);
    expect(other.json).not.toHaveProperty('data');
    expect(Object.keys(other.json).sort()).toEqual(['code', 'message', 'requestId', 'retryable']);
  });
  it('refuses unknown browser origins even with a valid token, and never caches', async () => {
    const { call } = setup();
    const res = await call('GET', '/api/me', undefined, { Origin: 'https://evil.example' });
    expect(res.status).toBe(403);
    const ok = await call('GET', '/api/me');
    expect(ok.status).toBe(200);
    expect(ok.headers.get('Cache-Control')).toBe('no-store');
    expect(ok.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
  });
});

describe('TC-18 idempotent create', () => {
  it('stores one task for repeated and concurrent submissions with the same key', async () => {
    const { call, notion } = setup();
    const [a, b] = await Promise.all([call('POST', '/api/tasks', { ...A, key: key() }), call('POST', '/api/tasks', { ...A, key: key() })]);
    expect([a.status, b.status]).toContain(201);
    const retry = await call('POST', '/api/tasks', { ...A, key: key() }); // response was "lost", client retries
    expect(retry.status).toBe(200);
    expect(retry.json.data.existing).toBe(true);
    expect(notion.allPages(DS.tasks)).toHaveLength(1);
    expect(retry.json.data.task).toMatchObject({ status: 'TODO', priority: 'NORMAL', important: false, due: '2026-12-18', calSync: '대기' });
  });
  it('validates required fields server-side', async () => {
    const { call, notion } = setup();
    const res = await call('POST', '/api/tasks', { key: key(), title: '', area: '회사' });
    expect(res.status).toBe(400);
    expect(notion.writes).toHaveLength(0);
  });
});

describe('TC-19 completion with evidence', () => {
  it('saves DONE, completion date and evidence, re-reads, and home counts change', async () => {
    const { call } = setup();
    const created = (await call('POST', '/api/tasks', { ...A, key: key(), due: '2026-12-14' })).json.data.task;
    let home = (await call('GET', '/api/home')).json.data;
    expect(home.counts.dueToday).toBe(1);
    const res = await call('PATCH', `/api/tasks/${created.id}`, { version: created.version, reason: '팀 채널에 분석 문서 공유', changes: { status: 'DONE' } });
    expect(res.status).toBe(200);
    expect(res.json.data.task).toMatchObject({ status: 'DONE', doneOn: '2026-12-14' });
    const detail = (await call('GET', `/api/tasks/${created.id}`)).json.data;
    expect(detail.status).toBe('DONE');
    expect(detail.history.find((h: any) => h.field === '상태')).toMatchObject({ from: '할 일', to: '완료', reason: '팀 채널에 분석 문서 공유' });
    expect(detail.history.find((h: any) => h.field === '완료일')).toMatchObject({ to: '2026-12-14' });
    home = (await call('GET', '/api/home')).json.data;
    expect(home.counts.dueToday).toBe(0);
  });
  it('reopening clears the completion date and records the reason', async () => {
    const { call } = setup();
    let task = (await call('POST', '/api/tasks', { ...A, key: key(), status: 'DONE' })).json.data.task;
    expect(task.doneOn).toBe('2026-12-14');
    task = (await call('PATCH', `/api/tasks/${task.id}`, { version: task.version, reason: '재작업 요청', changes: { status: 'IN_PROGRESS' } })).json.data.task;
    expect(task.doneOn).toBeNull();
  });
});

describe('TC-15 conflicts', () => {
  it('returns 409 with both values when the task changed after it was read, and does not overwrite', async () => {
    const { call, notion } = setup();
    const task = (await call('POST', '/api/tasks', { ...A, key: key() })).json.data.task;
    // The user edits the due date directly in Notion within the same minute (last_edited_time unchanged).
    await notion.updatePage(task.id, { [TASK.due]: d('2026-12-19') });
    const res = await call('PATCH', `/api/tasks/${task.id}`, { version: task.version, reason: '웹 수정', changes: { due: '2026-12-21' } });
    expect(res.status).toBe(409);
    expect(res.json.detail.latest.due).toBe('2026-12-19');
    expect(res.json.detail.mine.due).toBe('2026-12-21');
    expect((await call('GET', `/api/tasks/${task.id}`)).json.data.due).toBe('2026-12-19');
  });
});

describe('TC-24 / TC-03 due change on the web', () => {
  it('marks calendar sync as pending, keeps the same task and records 12/18 → 12/21', async () => {
    const { call, notion } = setup();
    const task = (await call('POST', '/api/tasks', { ...A, key: key() })).json.data.task;
    await notion.updatePage(task.id, { [TASK.calSync]: sel('확인됨'), [TASK.calendarId]: r('evt_1') });
    const fresh = (await call('GET', `/api/tasks/${task.id}`)).json.data;
    const res = await call('PATCH', `/api/tasks/${task.id}`, { version: fresh.version, reason: '팀장 기한 연장 확정', changes: { due: '2026-12-21' } });
    expect(res.json.data.task).toMatchObject({ id: task.id, due: '2026-12-21', calSync: '대기', calendarId: 'evt_1' });
    const h = (await call('GET', `/api/tasks/${task.id}`)).json.data.history.find((x: any) => x.field === '마감일');
    expect(h).toMatchObject({ from: '2026-12-18', to: '2026-12-21' });
    // Clearing a linked due date never deletes the event: it is flagged for review instead.
    const v = (await call('GET', `/api/tasks/${task.id}`)).json.data.version;
    const cleared = await call('PATCH', `/api/tasks/${task.id}`, { version: v, reason: '기한 미정', changes: { due: null } });
    expect(cleared.json.data.task).toMatchObject({ due: null, calSync: '대기', calendarId: 'evt_1' });
    expect(notion.allPages(DS.tasks)).toHaveLength(1);
  });
});

describe('TC-20 tasks written elsewhere', () => {
  it('a task added by ChatGPT appears once after refresh, in its area only', async () => {
    const { call, notion } = setup();
    await notion.createPage(DS.tasks, { [TASK.title]: t('GPT가 등록한 업무'), [TASK.area]: sel('입대의'), [TASK.status]: st('TODO'), [TASK.priority]: sel('P2') });
    const mine = (await call('GET', '/api/tasks?area=' + encodeURIComponent('입대의'))).json.data;
    expect(mine.filter((x: any) => x.title === 'GPT가 등록한 업무')).toHaveLength(1);
    const other = (await call('GET', '/api/tasks?area=' + encodeURIComponent('회사'))).json.data;
    expect(other.filter((x: any) => x.title === 'GPT가 등록한 업무')).toHaveLength(0);
  });
});

describe('TC-22 partial failure', () => {
  it('Notion 429 surfaces as a retryable error, never as zero tasks', async () => {
    const { call, notion } = setup();
    notion.failNext('query', 429, 'rate_limited', 2); // our one quiet retry lives in HttpNotion; the fake fails both
    const res = await call('GET', '/api/home');
    expect(res.status).toBe(429);
    expect(res.json).toMatchObject({ code: 'RATE_LIMITED', retryable: true });
    expect(res.json).not.toHaveProperty('data');
  });
  it('a failing secondary section is flagged partial while tasks still load', async () => {
    const { call, notion } = setup();
    await call('POST', '/api/tasks', { ...A, key: key() });
    const failJournal = notion.query.bind(notion);
    notion.query = async (ds, body) => { if (ds === DS.journal) throw new (await import('../src/notion.ts')).UpstreamError(502, 'x'); return failJournal(ds, body); };
    const res = await call('GET', '/api/home');
    expect(res.status).toBe(200);
    expect(res.json.partial).toBe(true);
    expect(res.json.data.failed).toEqual(['journals']);
    expect(res.json.data.tasks).toHaveLength(1);
  });
  it('missing calendar consent is reported separately (424) and does not affect other data', async () => {
    const { call } = setup();
    const cal = await call('GET', '/api/calendar');
    expect(cal.status).toBe(424);
    expect(cal.json.code).toBe('CALENDAR_NOT_CONNECTED');
    expect((await call('GET', '/api/home')).status).toBe(200);
  });
  it('does not leak upstream error bodies or tokens', async () => {
    const { call, notion } = setup();
    notion.failNext('query', 401, 'unauthorized');
    const res = await call('GET', '/api/tasks');
    expect(res.status).toBe(502);
    expect(JSON.stringify(res.json)).not.toMatch(/unauthorized|Bearer|secret/);
  });
});

describe('TC-25 search across areas and pages', () => {
  it('returns only the selected area, and pages through all results with a cursor', async () => {
    const { call, notion } = setup();
    for (let i = 0; i < 25; i++)
      await notion.createPage(DS.journal, { '일지명': t(`2026-12-${String(i + 1).padStart(2, '0')}_회사_업무일지`), '업무 영역': sel('회사'), '업무일': d(`2026-12-${String(i + 1).padStart(2, '0')}`), '핵심 요약': r('주간 점검') });
    await notion.createPage(DS.journal, { '일지명': t('2026-12-05_입대의_업무일지'), '업무 영역': sel('입대의'), '업무일': d('2026-12-05'), '핵심 요약': r('주간 점검') });
    const seen: any[] = [];
    let cursor: string | null = null;
    do {
      const res: any = await call('POST', '/api/records/search', { kind: 'journal', area: '회사', q: '주간 점검', cursor });
      seen.push(...res.json.data);
      cursor = res.json.nextCursor;
    } while (cursor);
    expect(seen).toHaveLength(25);
    expect(seen.every((x) => x.area === '회사')).toBe(true);
    expect(new Set(seen.map((x) => x.id)).size).toBe(25);
  });
  it('home aggregates over more than one Notion page, and marks partial when capped', async () => {
    const { call, notion } = setup({ maxPages: 2 });
    for (let i = 0; i < 230; i++) await notion.createPage(DS.tasks, { [TASK.title]: t('업무 ' + i), [TASK.area]: sel('회사'), [TASK.status]: st('WAITING'), [TASK.priority]: sel('P2') });
    const res = await call('GET', '/api/home?area=' + encodeURIComponent('회사'));
    expect(res.json.partial).toBe(true);
    expect(res.json.data.tasks).toHaveLength(200);
    const { call: call2, notion: n2 } = setup({ maxPages: 3 });
    for (let i = 0; i < 230; i++) await n2.createPage(DS.tasks, { [TASK.title]: t('업무 ' + i), [TASK.area]: sel('회사'), [TASK.status]: st('WAITING'), [TASK.priority]: sel('P2') });
    const full = await call2('GET', '/api/home');
    expect(full.json.partial).toBe(false);
    expect(full.json.data.tasks).toHaveLength(230);
  });
});

describe('access restriction', () => {
  it('cannot read pages outside the configured data sources through task or record routes', async () => {
    const { call, notion } = setup();
    notion.addDataSource('99999999-0000-4000-9000-000000000009', { '이름': { type: 'title' } });
    const foreign = await notion.createPage('99999999-0000-4000-9000-000000000009', { '이름': t('비공개') });
    expect((await call('GET', `/api/tasks/${foreign.id}`)).status).toBe(404);
    expect((await call('GET', `/api/records/${foreign.id}`)).status).toBe(404);
    const task = (await call('POST', '/api/tasks', { ...A, key: key() })).json.data.task;
    expect((await call('GET', `/api/records/${task.id}`)).status).toBe(404); // tasks are not "records"
    expect((await call('GET', '/api/tasks/not-an-id')).status).toBe(404);
  });
  it('project detail lists related tasks, journals and decisions', async () => {
    const { call, notion } = setup();
    const { seedDemo } = await import('../src/testing/seed.ts');
    const { p1 } = await seedDemo(notion, '2026-12-14');
    const res = (await call('GET', `/api/projects/${p1.id}`)).json.data;
    expect(res.title).toBe('API 구조 개선');
    // 코드 구조가 있으면 완료율은 파일 기준(13개 중 완료 6개), 없으면 Notion 완료율 수식
    expect(res.completion).toBe('46%');
    expect(res.code).toEqual({ done: 6, total: 13 });
    expect(res.tasks.length).toBe(2);
    expect(res.journals.length).toBe(6);
    expect(res.knowledge).toBeUndefined();
    expect((await call('POST', '/api/records/search', { kind: 'knowledge' })).status).toBe(400);
    expect(res.decisions.length).toBe(1);
  });
});

describe('업무의 프로젝트 연결', () => {
  it('creates a project by name (reusing an existing one with the same name) and links, relinks and unlinks tasks with readable history', async () => {
    const { call, notion } = setup();
    const { seedDemo } = await import('../src/testing/seed.ts');
    const { p1 } = await seedDemo(notion, '2026-12-14');
    const task = (await call('POST', '/api/tasks', { key: 'link-test-0001', title: '연결 시험 업무', area: '회사' })).json.data.task;
    expect(task.projectIds).toEqual([]);

    const made = await call('POST', '/api/projects', { title: '  새 프로젝트  ', area: '회사' });
    expect(made.status).toBe(201);
    expect(made.json.data).toMatchObject({ existing: false, project: { title: '새 프로젝트', status: '진행', area: '회사' } });
    const again = await call('POST', '/api/projects', { title: '새 프로젝트' });
    expect(again.status).toBe(200);
    expect(again.json.data).toMatchObject({ existing: true, project: { id: made.json.data.project.id } });
    const same = await call('POST', '/api/projects', { title: 'api 구조 개선' }); // 대소문자만 다른 기존 이름
    expect(same.json.data).toMatchObject({ existing: true, project: { id: p1.id } });
    expect((await call('POST', '/api/projects', { title: '   ' })).status).toBe(400);

    const newId = made.json.data.project.id;
    const linked = await call('PATCH', `/api/tasks/${task.id}`, { version: task.version, reason: '', changes: { projectIds: [p1.id, newId, newId.replace(/-/g, '')] } });
    expect(linked.status).toBe(200);
    expect(linked.json.data.changed).toEqual(['projectIds']);
    expect(linked.json.data.task.projectIds).toHaveLength(2);
    expect(linked.json.warning).toBeUndefined();
    // 같은 연결을 순서만 바꿔 보내면 바뀐 것이 없다
    const noop = await call('PATCH', `/api/tasks/${task.id}`, { version: linked.json.data.task.version, reason: '', changes: { projectIds: [newId, p1.id] } });
    expect(noop.json.data.changed).toEqual([]);
    // 프로젝트 상세에 이 업무가 나온다
    expect((await call('GET', `/api/projects/${newId}`)).json.data.tasks.map((x: any) => x.id)).toContain(task.id);

    const cut = await call('PATCH', `/api/tasks/${task.id}`, { version: linked.json.data.task.version, reason: '', changes: { projectIds: [] } });
    expect(cut.json.data.task.projectIds).toEqual([]);
    const history = (await call('GET', `/api/tasks/${task.id}`)).json.data.history;
    const rows = history.filter((h: any) => h.field === '프로젝트');
    expect(rows.map((h: any) => [h.from, h.to])).toEqual(expect.arrayContaining([['(없음)', 'API 구조 개선, 새 프로젝트'], ['API 구조 개선, 새 프로젝트', '(없음)']]));

    expect((await call('PATCH', `/api/tasks/${task.id}`, { version: cut.json.data.task.version, reason: '', changes: { projectIds: ['not-an-id'] } })).status).toBe(400);
  });
});

describe('프로젝트 코드 구조도', () => {
  it('reads the text under the 코드 구조 heading, creates it when missing, edits it in place, and refuses stale saves', async () => {
    const { call, notion } = setup();
    const { seedDemo } = await import('../src/testing/seed.ts');
    const { p1, p2 } = await seedDemo(notion, '2026-12-14');
    const one = (await call('GET', `/api/projects/${p1.id}`)).json.data.structure;
    expect(one.text).toContain('retriever.py | 지금 | 저장과 검색');

    const empty = (await call('GET', `/api/projects/${p2.id}`)).json.data.structure;
    expect(empty.text).toBe('');
    const made = await call('PATCH', `/api/projects/${p2.id}`, { structure: '# app\r\n## 화면\r\nmain.ts | 완료 | 시작\n\n', version: empty.version });
    expect(made.status).toBe(200);
    expect(made.json.data.structure.text).toBe('# app\n## 화면\nmain.ts | 완료 | 시작');
    expect(made.json.data.title).toBe('관리비 집행 점검');
    expect(made.json.data).toMatchObject({ completion: '100%', code: { done: 1, total: 1 } });
    const fromNotion = (await call('GET', `/api/projects/${p1.id}`)).json.data;
    expect(fromNotion.completion).toBe('46%');

    const blocksBefore = (await notion.listBlocks(p2.id)).results.length;
    const edited = await call('PATCH', `/api/projects/${p2.id}`, { structure: '# app\nmain.ts | 지금', version: made.json.data.structure.version });
    expect(edited.status).toBe(200);
    expect(edited.json.data.completion).toBe('0%');
    // 첫 화면과 프로젝트 목록도 같은 완료율, 구조도가 없던 프로젝트는 Notion 수식 그대로
    const homeProj = (await call('GET', '/api/home')).json.data.projects;
    expect(homeProj.find((p: any) => p.id === p2.id)).toMatchObject({ completion: '0%', code: { done: 0, total: 1 } });
    expect(homeProj.find((p: any) => p.id === p1.id)).toMatchObject({ completion: '46%' });
    const list = (await call('GET', '/api/projects')).json.data;
    expect(list.find((p: any) => p.id === p1.id).completion).toBe('46%');
    expect((await notion.listBlocks(p2.id)).results.length).toBe(blocksBefore);

    const stale = await call('PATCH', `/api/projects/${p2.id}`, { structure: 'x', version: made.json.data.structure.version });
    expect(stale.status).toBe(409);
    expect((await call('GET', `/api/projects/${p2.id}`)).json.data.structure.text).toBe('# app\nmain.ts | 지금');

    expect((await call('PATCH', `/api/projects/${p2.id}`, { structure: 'x'.repeat(8001), version: edited.json.data.structure.version })).status).toBe(400);
    const task = (await call('POST', '/api/tasks', { ...A, key: key() })).json.data.task;
    expect((await call('PATCH', `/api/projects/${task.id}`, { structure: 'x', version: '' })).status).toBe(404);
  });
});

it('rejects stale deletion and removes confirmed task from home and detail', async () => {
  const { call } = setup();
  const task = (await call('POST', '/api/tasks', { ...A, key: key(), due: '2026-12-14' })).json.data.task;
  const path = '/api/tasks/' + task.id;
  expect((await call('DELETE', path, { version: 'old' })).status).toBe(409);
  expect((await call('DELETE', path, { version: task.version })).status).toBe(200);
  expect((await call('GET', path)).status).toBe(404);
  expect((await call('GET', '/api/home')).json.data.counts.dueToday).toBe(0);
});

describe('DEV-06 today aggregation through the API', () => {
  it('counts a task whose follow-up date is today (KST) under 확인 필요, and the view lists it', async () => {
    // 2026-12-15 09:00 KST
    const { call, notion } = setup({ now: Date.parse('2026-12-15T00:00:00Z') });
    await notion.createPage(DS.tasks, {
      [TASK.title]: t('복귀 개인 면담 — 김준현 부장님'), [TASK.area]: sel('회사'), [TASK.status]: st('TODO'), [TASK.priority]: sel('P2'),
      [TASK.followUp]: d('2026-12-15'),
    });
    const home = (await call('GET', '/api/home')).json.data;
    expect(home.today).toBe('2026-12-15');
    expect(home.counts).toMatchObject({ followUp: 1, attention: 1, dueToday: 0 });
    const list = (await call('GET', '/api/tasks?view=followUp')).json.data;
    expect(list.map((x: any) => x.title)).toEqual(['복귀 개인 면담 — 김준현 부장님']);
  });
  it('just after midnight KST the previous day is already "yesterday"', async () => {
    const { call, notion } = setup({ now: Date.parse('2026-12-14T15:00:30Z') }); // 2026-12-15 00:00:30 KST
    await notion.createPage(DS.tasks, { [TASK.title]: t('마감'), [TASK.area]: sel('회사'), [TASK.status]: st('TODO'), [TASK.due]: d('2026-12-14') });
    expect((await call('GET', '/api/home')).json.data.counts).toMatchObject({ overdue: 1, dueToday: 0 });
  });
});

describe('DEV-04 legacy values', () => {
  it('reads INBOX/HOLD and P0~P4 in the new scheme, keeps the originals, and filters by new status', async () => {
    const { call, notion } = setup();
    await notion.createPage(DS.tasks, { [TASK.title]: t('보류 업무'), [TASK.area]: sel('회사'), [TASK.status]: st('HOLD'), [TASK.priority]: sel('P0'), [TASK.waitReason]: r('예산 확정 대기') });
    await notion.createPage(DS.tasks, { [TASK.title]: t('확인함 업무'), [TASK.area]: sel('회사'), [TASK.status]: st('INBOX'), [TASK.priority]: sel('P4') });
    const tasks = (await call('GET', '/api/tasks')).json.data; // (home via Bearer is the old-client layout)
    expect(tasks.find((x: any) => x.title === '보류 업무')).toMatchObject({ status: 'WAITING', priority: 'HIGH', rawStatus: 'HOLD', rawPriority: 'P0', waitReason: '예산 확정 대기' });
    expect(tasks.find((x: any) => x.title === '확인함 업무')).toMatchObject({ status: 'TODO', priority: 'LOW', rawStatus: 'INBOX' });
    const waiting = (await call('GET', '/api/tasks?status=WAITING')).json.data;
    expect(waiting.map((x: any) => x.title)).toEqual(['보류 업무']);
    // Old bookmark #/tasks?view=waiting still works.
    expect((await call('GET', '/api/tasks?view=waiting')).json.data.map((x: any) => x.title)).toEqual(['보류 업무']);
  });
  it('editing another field never rewrites the stored legacy status/priority; changing it writes an existing option and logs the original', async () => {
    const { call, notion } = setup();
    const p = await notion.createPage(DS.tasks, { [TASK.title]: t('보류 업무'), [TASK.area]: sel('회사'), [TASK.status]: st('HOLD'), [TASK.priority]: sel('P0') });
    let task = (await call('GET', `/api/tasks/${p.id}`)).json.data;
    task = (await call('PATCH', `/api/tasks/${p.id}`, { version: task.version, changes: { nextAction: '예산 문의' } })).json.data.task;
    expect(task).toMatchObject({ rawStatus: 'HOLD', rawPriority: 'P0', nextAction: '예산 문의' });
    task = (await call('PATCH', `/api/tasks/${p.id}`, { version: task.version, changes: { status: 'IN_PROGRESS', priority: 'NORMAL' } })).json.data.task;
    expect(task).toMatchObject({ status: 'IN_PROGRESS', rawStatus: 'IN_PROGRESS', priority: 'NORMAL', rawPriority: 'P2' });
    const hist = (await call('GET', `/api/tasks/${p.id}`)).json.data.history;
    expect(hist.find((h: any) => h.field === '상태')).toMatchObject({ from: '보류', to: '진행 중', reason: '' });
    expect(hist.find((h: any) => h.field === '우선순위')).toMatchObject({ from: '높음', to: '보통' });
  });
  it('returns closed counts per status for the status filter', async () => {
    const { call, notion } = setup();
    for (const s of ['DONE', 'DONE', 'CANCELLED', 'TODO']) await notion.createPage(DS.tasks, { [TASK.title]: t(s), [TASK.area]: sel('회사'), [TASK.status]: st(s) });
    expect((await call('GET', '/api/tasks/counts')).json.data.counts).toEqual({ DONE: 2, CANCELLED: 1 });
    const closed = (await call('GET', '/api/tasks?status=closed')).json.data;
    expect(closed).toHaveLength(3);
  });
});

describe('DEV-10 session cookie', () => {
  const login = async (raw: ReturnType<typeof setup>['raw'], origin = ORIGIN) => raw('POST', '/api/auth/session', { body: { credential: 'owner' }, headers: { Origin: origin } });
  const sid = (res: Response) => /awm_sid=([^;]+)/.exec(res.headers.get('Set-Cookie') ?? '')?.[1] ?? '';

  it('issues an HttpOnly Secure SameSite=Strict cookie and stores only a hash of it', async () => {
    const { raw, store } = setup();
    const res = await login(raw);
    expect(res.status).toBe(200);
    const c = res.headers.get('Set-Cookie')!;
    expect(c).toMatch(/HttpOnly/); expect(c).toMatch(/Secure/); expect(c).toMatch(/SameSite=Strict/); expect(c).toMatch(/Path=\/api/);
    const id = sid(res);
    expect(id.length).toBeGreaterThan(30);
    expect(JSON.stringify([...store.map.entries()])).not.toContain(id);
    const me = await raw('GET', '/api/me', { headers: { Cookie: 'awm_sid=' + id } });
    expect(me.status).toBe(200);
    expect(((await me.json()) as any).data.session).toBe(true);
  });
  it('old Bearer clients (previous GitHub Pages build) still get the old home layout; cookie clients get the new one', async () => {
    const { call, raw } = setup();
    const old = (await call('GET', '/api/home')).json.data;
    expect(Array.isArray(old.focus) && Array.isArray(old.inProgress) && Array.isArray(old.waiting) && Array.isArray(old.important)).toBe(true);
    expect(typeof old.counts.urgent).toBe('number');
    expect(old.tasks.every((t: any) => /^P[0-4]$/.test(t.priority))).toBe(true);
    const id = sid(await login(raw));
    const cur = ((await (await raw('GET', '/api/home', { headers: { Cookie: 'awm_sid=' + id } })).json()) as any).data;
    expect(cur.focus).toBeUndefined();
    expect(cur.tasks.every((t: any) => ['HIGH', 'NORMAL', 'LOW'].includes(t.priority))).toBe(true);
  });
  it('survives a "reload" (new request with the same cookie) for 30 idle days, then expires', async () => {
    const { raw, advance } = setup();
    const id = sid(await login(raw));
    advance(29 * 86_400_000);
    const r1 = await raw('GET', '/api/home', { headers: { Cookie: 'awm_sid=' + id } });
    expect(r1.status).toBe(200);
    expect(r1.headers.get('Set-Cookie')).toMatch(/Max-Age=2592000/); // rolled forward
    advance(29 * 86_400_000);
    expect((await raw('GET', '/api/home', { headers: { Cookie: 'awm_sid=' + id } })).status).toBe(200);
    advance(31 * 86_400_000);
    const gone = await raw('GET', '/api/home', { headers: { Cookie: 'awm_sid=' + id } });
    expect(gone.status).toBe(401);
    expect(gone.headers.get('Set-Cookie')).toMatch(/Max-Age=0/);
  });
  it('logout deletes the session server-side; the old cookie no longer works', async () => {
    const { raw } = setup();
    const id = sid(await login(raw));
    const out = await raw('POST', '/api/auth/logout', { headers: { Cookie: 'awm_sid=' + id, Origin: ORIGIN } });
    expect(out.headers.get('Set-Cookie')).toMatch(/Max-Age=0/);
    expect((await raw('GET', '/api/home', { headers: { Cookie: 'awm_sid=' + id } })).status).toBe(401);
  });
  it('refuses other accounts, forged cookies, cross-site writes and removed accounts', async () => {
    const s = setup();
    expect((await s.raw('POST', '/api/auth/session', { body: { credential: 'stranger' }, headers: { Origin: ORIGIN } })).status).toBe(403);
    expect((await s.raw('POST', '/api/auth/session', { body: { credential: 'owner' } })).status).toBe(403); // no Origin: login CSRF guard
    expect((await s.raw('GET', '/api/home', { headers: { Cookie: 'awm_sid=' + 'x'.repeat(43) } })).status).toBe(401);
    const id = sid(await login(s.raw));
    // A cookie-authenticated write without our Origin is refused (CSRF).
    expect((await s.raw('POST', '/api/tasks', { body: { ...A, key: key() }, headers: { Cookie: 'awm_sid=' + id } })).status).toBe(403);
    expect((await s.raw('POST', '/api/tasks', { body: { ...A, key: key() }, headers: { Cookie: 'awm_sid=' + id, Origin: ORIGIN } })).status).toBe(201);
    // Same-origin hosting: the Worker's own origin is accepted without listing it.
    expect((await s.raw('POST', '/api/tasks', { body: { ...A, key: key(2) }, headers: { Cookie: 'awm_sid=' + id, Origin: 'https://api.test' } })).status).toBe(201);
    const locked = setup({ allowedSubs: [] });
    locked.store.map = s.store.map;
    expect((await locked.raw('GET', '/api/home', { headers: { Cookie: 'awm_sid=' + id } })).status).toBe(403);
  });
});

describe('DEV-08 history', () => {
  it('records deletion in the page body before moving it to trash, without placeholder reasons', async () => {
    const { call, notion } = setup();
    const task = (await call('POST', '/api/tasks', { ...A, key: key() })).json.data.task;
    const v = (await call('PATCH', `/api/tasks/${task.id}`, { version: task.version, reason: '사유 미입력', changes: { assignee: '김대리' } })).json.data.task.version;
    expect((await call('DELETE', `/api/tasks/${task.id}`, { version: v })).status).toBe(200);
    const blocks = (await notion.listBlocks(task.id)).results.map((b: any) => b.bulleted_list_item?.rich_text?.[0]?.text?.content ?? '').filter(Boolean);
    expect(blocks.some((b: string) => b.includes('· 삭제 ·'))).toBe(true);
    expect(blocks.some((b: string) => b.includes('사유 미입력'))).toBe(false);
  });
});

describe('월간 타임라인', () => {
  const add = (n: ReturnType<typeof setup>['notion'], title: string, status: string, from?: string, done?: string) =>
    n.createPage(DS.tasks, { [TASK.title]: t(title), [TASK.area]: sel('회사'), [TASK.status]: st(status),
      ...(from ? { [TASK.requestedOn]: d(from) } : {}), ...(done ? { [TASK.doneOn]: d(done) } : {}) });
  it('returns finished tasks that touch the month, and only those', async () => {
    const { call, notion } = setup();
    await add(notion, '지난달 안에 끝남', 'DONE', '2026-11-02', '2026-11-20');
    await add(notion, '달을 걸침', 'DONE', '2026-11-28', '2026-12-03');
    await add(notion, '이번 달', 'DONE', '2026-12-10', '2026-12-12');
    await add(notion, '완료일 없음', 'DONE', '2026-12-05');
    await add(notion, '취소', 'CANCELLED', '2026-12-01');
    await add(notion, '진행 중', 'IN_PROGRESS', '2026-12-01');
    const titles = async (m: string) => (await call('GET', `/api/tasks/timeline?month=${m}`)).json.data.map((x: any) => x.title);
    expect(await titles('2026-12')).toEqual(['달을 걸침', '완료일 없음', '이번 달']);
    expect(await titles('2026-11')).toEqual(['지난달 안에 끝남', '달을 걸침']);
  });
  it('refuses a bad month and needs login', async () => {
    const { call } = setup();
    expect((await call('GET', '/api/tasks/timeline?month=2026-13')).status).toBe(400);
    expect((await call('GET', '/api/tasks/timeline')).status).toBe(400);
    expect((await call('GET', '/api/tasks/timeline?month=2026-12', undefined, {}, null)).status).toBe(401);
  });
});
