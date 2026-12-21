import { openWord } from './word.ts';
import {
  AREAS, CLOSED, LEGACY_STATUS, LEGACY_VIEWS, PRIORITY_STORE, RECORD_KINDS, TASK_VIEWS, ValidationError, applyView, buildHome, byPriority, isIsoDate, isMonth, kstDate, kstRange,
  normalizeStatus, parseCreate, parsePatch, plainId, sameIds, timelineRows, STRUCTURE_HEADING, STRUCTURE_MAX, structureProgress, type Project,
  type ApiErr, type Area, type HistoryEntry, type RecordKind, type Status, type Task, type TaskInput, type TaskView,
} from '@awm/shared';
import { AuthError, type Identity, type Verifier } from './auth.ts';
import { Sessions, clearCookie, readCookie, sessionCookie } from './session.ts';
import { readCalendar } from './calendar.ts';
import {
  FIELD_LABEL, displayValue, historyBlock, parseHistory, taskProps, toBody, toProject, toRecord, toTask, blockText,
} from './mapping.ts';
import { UpstreamError, type NotionBlock, type NotionClient, type NotionPage, type QueryBody } from './notion.ts';
import { HISTORY_HEADING, PROJECT, RECORDS, TASK } from './schema.ts';

export interface DataSources { tasks: string; projects: string; journal: string; decision: string }
export interface Deps {
  notion: NotionClient;
  verify: Verifier;
  ds: DataSources;
  origins: string[];
  calendars: string[];
  now?: () => number;
  fetcher?: typeof fetch;
  /** Upper bound of Notion pages read for one aggregate; beyond it the answer is marked partial. */
  maxPages?: number;
  /** Server-side login sessions (HttpOnly cookie). Without it only Bearer ID tokens are accepted. */
  sessions?: Sessions;
  /** Accounts allowed to use an existing session. Removing a sub here locks out its sessions at once. */
  allowedSubs?: string[];
  /** Mark the session cookie Secure (default true; the local mock server runs on plain http). */
  secureCookies?: boolean;
}

class HttpError extends Error {
  constructor(public status: number, public code: string, message: string, public retryable = false, public extra?: unknown) { super(message); }
}

const norm = (id: string) => id.replace(/-/g, '').toLowerCase();
const ID_RE = /^[0-9a-f]{32}$|^[0-9a-f-]{36}$/i;

export function createApp(deps: Deps) {
  const now = () => deps.now?.() ?? Date.now();
  const maxPages = deps.maxPages ?? 10;
  // Read long meeting/transcript records consistently across preview, download and edit.
  const recordBlockPages = 10;
  type Out = { data: unknown; partial?: boolean; nextCursor?: string | null; warning?: string };
  const inflight = new Map<string, Promise<Out>>();

  // ---------- helpers ----------
  async function queryAll(ds: string, body: QueryBody): Promise<{ pages: NotionPage[]; complete: boolean }> {
    const pages: NotionPage[] = [];
    let cursor: string | undefined;
    for (let i = 0; i < maxPages; i++) {
      const r = await deps.notion.query(ds, { ...body, page_size: 100, start_cursor: cursor });
      pages.push(...r.results);
      if (!r.has_more || !r.next_cursor) return { pages, complete: true };
      cursor = r.next_cursor;
    }
    return { pages, complete: false };
  }

  async function allBlocks(id: string, limitPages = 3): Promise<{ blocks: NotionBlock[]; complete: boolean }> {
    const blocks: NotionBlock[] = [];
    let cursor: string | undefined;
    for (let i = 0; i < limitPages; i++) {
      const r = await deps.notion.listBlocks(id, cursor);
      blocks.push(...r.results);
      if (!r.has_more || !r.next_cursor) return { blocks, complete: true };
      cursor = r.next_cursor;
    }
    return { blocks, complete: false };
  }

  async function pageIn(id: string, ...allowed: string[]): Promise<NotionPage> {
    if (!ID_RE.test(id)) throw new HttpError(404, 'NOT_FOUND', '항목을 찾을 수 없습니다.');
    let page: NotionPage;
    try { page = await deps.notion.getPage(id); } catch (e) {
      if (e instanceof UpstreamError && (e.status === 404 || e.status === 400)) throw new HttpError(404, 'NOT_FOUND', '항목을 찾을 수 없습니다.');
      throw e;
    }
    // Server-side access control: only the configured data sources are reachable through this API.
    const parent = page.parent?.data_source_id ? norm(page.parent.data_source_id) : '';
    if (!allowed.map(norm).includes(parent) || page.in_trash || page.archived)
      throw new HttpError(404, 'NOT_FOUND', '항목을 찾을 수 없습니다.');
    return page;
  }

  const areaFilter = (prop: string, area: Area | null) => (area ? [{ property: prop, select: { equals: area } }] : []);
  const and = (filters: any[]) => (filters.length === 0 ? undefined : filters.length === 1 ? filters[0] : { and: filters });
  const openFilter = (area: Area | null) =>
    and([...CLOSED.map((s) => ({ property: TASK.status, status: { does_not_equal: s } })), ...areaFilter(TASK.area, area)]);

  function parseArea(v: string | null | undefined): Area | null {
    if (!v) return null;
    if (!AREAS.includes(v as Area)) throw new HttpError(400, 'BAD_REQUEST', '영역 값이 올바르지 않습니다.');
    return v as Area;
  }

  async function openTasks(area: Area | null, today: string) {
    const r = await queryAll(deps.ds.tasks, { filter: openFilter(area) });
    return { tasks: r.pages.map((p) => toTask(p, today)), complete: r.complete };
  }

  // ---------- handlers ----------
  /**
   * One aggregate for the Today and Tasks screens (DEV-01): every open task of every area, active projects and recent journals.
   * The browser caches it and derives counts, views and area filters locally, so switching tabs or filters costs no request.
   * The three Notion queries run in parallel.
   */
  async function home(url: URL) {
    const area = parseArea(url.searchParams.get('area'));
    const today = kstDate(now());
    const [tasks, projects, journals] = await Promise.allSettled([
      openTasks(area, today),
      queryAll(deps.ds.projects, { filter: and(areaFilter(PROJECT.area, area)) }),
      deps.notion.query(deps.ds.journal, {
        filter: and(areaFilter(RECORDS.journal.area, area)), sorts: [{ property: RECORDS.journal.date, direction: 'descending' }], page_size: 10,
      }),
    ]);
    if (tasks.status === 'rejected') throw tasks.reason; // core data: fail loudly, never show zeros
    const data = buildHome(
      tasks.value.tasks,
      projects.status === 'fulfilled' ? await withCode(projects.value.pages.map(toProject).filter((p) => p.status !== '종료')) : [],
      journals.status === 'fulfilled' ? journals.value.results.map((p) => toRecord(p, 'journal')) : [],
      today,
    );
    if (projects.status === 'rejected') data.failed.push('projects');
    if (journals.status === 'rejected') data.failed.push('journals');
    const partial = !tasks.value.complete || data.failed.length > 0 || (projects.status === 'fulfilled' && !projects.value.complete);
    return { data, partial };
  }

  /**
   * Old GitHub Pages build (Bearer token) still expects the previous home layout. Kept only so that
   * page keeps working until it is replaced by the redirect; cookie (new app) clients never get this.
   */
  function legacyHome(h: ReturnType<typeof buildHome>) {
    const old = (t: Task) => ({ ...t, priority: t.rawPriority || PRIORITY_STORE[t.priority] });
    const open = h.tasks;
    const focus = applyView(open, 'attention', h.today).slice(0, 5);
    const shown = new Set(focus.map((t) => t.id));
    const pick = (f: (t: Task) => boolean) => open.filter((t) => !shown.has(t.id) && f(t));
    return {
      ...h,
      counts: { ...h.counts, urgent: open.filter((t) => t.priority === 'HIGH').length, waiting: open.filter((t) => t.status === 'WAITING').length },
      focus: focus.map(old), important: pick((t) => t.important).map(old), inProgress: pick((t) => t.status === 'IN_PROGRESS').map(old),
      waiting: pick((t) => t.status === 'WAITING').map(old), tasks: open.map(old),
    };
  }

  async function listTasks(url: URL) {
    const q = url.searchParams;
    const area = parseArea(q.get('area'));
    const today = kstDate(now());
    let view = q.get('view') as string | null;
    let statusParam = q.get('status');
    // Old bookmarks: #/tasks?view=urgent|waiting keep working.
    const legacy = view ? LEGACY_VIEWS[view] : undefined;
    if (legacy) { if (typeof legacy === 'string') view = legacy; else { view = null; statusParam = legacy.status; } }
    if (view) {
      if (!(view in TASK_VIEWS)) throw new HttpError(400, 'BAD_REQUEST', '보기 값이 올바르지 않습니다.');
      const r = await openTasks(area, today);
      return { data: applyView(r.tasks, view as TaskView, today), partial: !r.complete };
    }
    // status: one of the 5 statuses, a legacy code (INBOX, HOLD), or 'closed' (완료 + 취소).
    const closed = statusParam === 'closed';
    const status = closed ? null : statusParam ? normalizeStatus(statusParam) : null;
    if (statusParam && !closed && !status) throw new HttpError(400, 'BAD_REQUEST', '상태 값이 올바르지 않습니다.');
    const project = q.get('project');
    if (project && !ID_RE.test(project)) throw new HttpError(400, 'BAD_REQUEST', '프로젝트 값이 올바르지 않습니다.');
    const filters: any[] = [...areaFilter(TASK.area, area)];
    if (closed) filters.push({ or: CLOSED.map((s) => ({ property: TASK.status, status: { equals: s } })) });
    else if (status) filters.push(statusMatch(status));
    else if (!project) filters.push(...CLOSED.map((s) => ({ property: TASK.status, status: { does_not_equal: s } })));
    if (project) filters.push({ property: TASK.project, relation: { contains: project } });
    const isClosed = closed || (status && CLOSED.includes(status));
    const sorts: QueryBody['sorts'] = isClosed
      ? [{ property: TASK.edited, direction: 'descending' }]
      : [{ property: TASK.due, direction: 'ascending' }];
    const r = await deps.notion.query(deps.ds.tasks, {
      filter: and(filters), sorts, page_size: 50, start_cursor: q.get('cursor') || undefined,
    });
    const data = r.results.map((p) => toTask(p, today));
    return { data: isClosed ? data : data.sort(byPriority), nextCursor: r.has_more ? r.next_cursor : null };
  }

  /** A new status also matches the legacy codes that map onto it (WAITING ⇐ HOLD, TODO ⇐ INBOX). */
  function statusMatch(status: Status) {
    const codes = [status, ...Object.entries(LEGACY_STATUS).filter(([, v]) => v === status).map(([k]) => k)];
    return codes.length === 1 ? { property: TASK.status, status: { equals: status } } : { or: codes.map((c) => ({ property: TASK.status, status: { equals: c } })) };
  }

  /** 완료·취소 건수(DEV-03 상태 필터). 미완료 건수는 브라우저가 home 데이터로 센다. */
  async function closedCounts(url: URL) {
    const area = parseArea(url.searchParams.get('area'));
    const r = await queryAll(deps.ds.tasks, { filter: and([{ or: CLOSED.map((s) => ({ property: TASK.status, status: { equals: s } })) }, ...areaFilter(TASK.area, area)]) });
    const counts: Record<string, number> = { DONE: 0, CANCELLED: 0 };
    const byArea: Record<string, Record<string, number>> = {};
    for (const p of r.pages) {
      const t = toTask(p);
      counts[t.status] = (counts[t.status] ?? 0) + 1;
      const a = t.area ?? '';
      (byArea[a] ??= { DONE: 0, CANCELLED: 0 })[t.status] = (byArea[a][t.status] ?? 0) + 1;
    }
    return { data: { counts, byArea }, partial: !r.complete };
  }

  /** 월간 타임라인용 완료 업무: 그 달 1일 이후에 끝난 것(완료일이 비어 있으면 함께). 미완료 업무는 브라우저의 home 데이터를 쓴다. */
  async function timelineDone(url: URL) {
    const month = url.searchParams.get('month');
    if (!isMonth(month)) throw new HttpError(400, 'BAD_REQUEST', '월 값이 올바르지 않습니다.');
    const r = await queryAll(deps.ds.tasks, { filter: and([
      { property: TASK.status, status: { equals: 'DONE' } },
      { or: [{ property: TASK.doneOn, date: { on_or_after: `${month}-01` } }, { property: TASK.doneOn, date: { is_empty: true } }] },
    ]) });
    const today = kstDate(now());
    return { data: timelineRows(r.pages.map((p) => toTask(p, today)), month, today).map((x) => x.task), partial: !r.complete };
  }

  async function taskDetail(id: string) {
    const page = await pageIn(id, deps.ds.tasks);
    const { blocks, complete } = await allBlocks(page.id);
    return { data: { ...toTask(page, kstDate(now())), history: parseHistory(blocks), historyComplete: complete } };
  }

  async function findByKey(key: string): Promise<NotionPage[]> {
    const r = await deps.notion.query(deps.ds.tasks, {
      filter: { property: TASK.webKey, rich_text: { equals: key } }, sorts: [{ timestamp: 'created_time', direction: 'ascending' } as any], page_size: 10,
    });
    return r.results;
  }

  async function createTask(body: unknown) {
    const input = parseCreate(body);
    // Coalesce identical in-flight submissions inside this isolate, then rely on the stored key across isolates.
    const running = inflight.get(input.key);
    if (running) return running;
    const job = (async (): Promise<Out> => {
      const today = kstDate(now());
      const existing = await findByKey(input.key);
      if (existing.length) return { data: { task: toTask(existing[0], today), existing: true } };
      const { key, ...fields } = input;
      const created = await deps.notion.createPage(
        deps.ds.tasks,
        taskProps({ ...fields, webKey: key, calSync: fields.due ? '대기' : '해당 없음', doneOn: fields.status === 'DONE' ? today : undefined }),
        taskBodyTemplate({ at: new Date(now()).toISOString(), field: '생성', from: '', to: displayValue('status', fields.status ?? 'TODO'), reason: '웹에서 등록' }),
      );
      // The create response already carries the stored properties: no extra read.
      const after = await findByKey(input.key);
      return {
        data: { task: toTask(created, today), existing: false },
        ...(after.length > 1 ? { warning: `같은 요청 키의 업무가 ${after.length}건 확인되었습니다. Notion에서 중복을 확인하세요.` } : {}),
      };
    })();
    inflight.set(input.key, job);
    try { return await job; } finally { inflight.delete(input.key); }
  }

  async function patchTask(id: string, body: unknown) {
    const { version, reason, changes } = parsePatch(body);
    const today = kstDate(now());
    const page = await pageIn(id, deps.ds.tasks);
    const current = toTask(page, today);
    if (current.version !== version) {
      throw new HttpError(409, 'CONFLICT', '다른 곳에서 먼저 수정되었습니다. 최신 값과 비교해 다시 저장하세요.', false, { latest: current, mine: changes });
    }
    const diff: TaskInput = {};
    for (const [k, v] of Object.entries(changes) as [keyof TaskInput, unknown][]) {
      const cur = (current as unknown as Record<string, unknown>)[k];
      const differs = k === 'projectIds' ? !sameIds(cur as string[], v as string[]) : (cur ?? '') !== (v ?? '');
      if (differs) (diff as Record<string, unknown>)[k] = v;
    }
    if (!Object.keys(diff).length) return { data: { task: current, changed: [] } };

    const extra: { doneOn?: string | null; calSync?: string } = {};
    const history: HistoryEntry[] = [];
    const at = new Date(now()).toISOString();
    // For status/priority the "from" value is the stored original (e.g. 보류, P0), so the legacy value stays recoverable from history.
    const before = (k: keyof TaskInput) => (k === 'status' ? current.rawStatus : k === 'priority' ? current.rawPriority : (current as any)[k]);
    // 프로젝트 연결은 이력에 ID가 아니라 프로젝트 이름으로 남긴다.
    const names = diff.projectIds ? await projectNames([...current.projectIds, ...diff.projectIds]) : null;
    const shown = (k: keyof TaskInput, v: unknown) => (k === 'projectIds' && names ? (v as string[]).map((id) => names.get(plainId(id)) ?? '(이름 없음)').join(', ') : displayValue(k, v));
    for (const [k, v] of Object.entries(diff) as [keyof TaskInput, unknown][])
      history.push({ at, field: FIELD_LABEL[k], from: shown(k, before(k)), to: shown(k, v), reason });
    if (diff.status === 'DONE' && !current.doneOn) extra.doneOn = today;
    if (diff.status && diff.status !== 'DONE' && current.status === 'DONE') extra.doneOn = null; // 재개
    if (extra.doneOn !== undefined) history.push({ at, field: TASK.doneOn, from: current.doneOn ?? '', to: extra.doneOn ?? '', reason });
    if ('due' in diff) {
      // Web never writes Google Calendar; it flags the task for the ChatGPT "일정 동기화" pass. Deleting events is never automatic.
      extra.calSync = diff.due || current.calendarId ? '대기' : '해당 없음';
    }

    // Property update and history append are independent: run them together. The update response is the saved state.
    const [updated] = await Promise.all([deps.notion.updatePage(page.id, taskProps({ ...diff, ...extra })), appendHistory(page.id, history)]);
    const fresh = toTask(updated, today);
    const mismatched = (Object.keys(diff) as (keyof TaskInput)[]).filter((k) => k === 'projectIds' ? !sameIds(fresh.projectIds, diff.projectIds) : ((fresh as any)[k] ?? '') !== ((diff as any)[k] ?? ''));
    return {
      data: { task: fresh, changed: Object.keys(diff) },
      ...(mismatched.length ? { warning: `저장 후 확인 결과 일치하지 않는 항목: ${mismatched.map((k) => FIELD_LABEL[k]).join(', ')}. 동시에 다른 곳에서 수정됐을 수 있습니다. 새로고침 후 확인하세요.` } : {}),
    };
  }

  async function appendHistory(pageId: string, entries: HistoryEntry[]) {
    const { blocks } = await allBlocks(pageId, 1);
    const heading = blocks.find((b) => b.type.startsWith('heading_') && blockText(b).includes(HISTORY_HEADING));
    const children = entries.map(historyBlock);
    if (heading) await deps.notion.appendBlocks(pageId, children, heading.id);
    else await deps.notion.appendBlocks(pageId, [{ object: 'block', type: 'heading_3', heading_3: { rich_text: [{ type: 'text', text: { content: HISTORY_HEADING } }] } }, ...children]);
  }

  async function projectNames(ids: string[]) {
    const unique = [...new Map(ids.map((id) => [plainId(id), id])).values()];
    const pages = await Promise.all(unique.map((id) => pageIn(id, deps.ds.projects).catch(() => null)));
    return new Map(pages.filter((p): p is NotionPage => !!p).map((p) => [plainId(p.id), toProject(p).title]));
  }

  /** 이름으로 프로젝트를 만든다. 같은 이름(앞뒤 공백·대소문자 무시)이 이미 있으면 그 프로젝트를 돌려준다. */
  async function createProject(raw: unknown) {
    const r = (raw ?? {}) as Record<string, unknown>;
    const title = typeof r.title === 'string' ? r.title.trim() : '';
    if (!title || title.length > 100) throw new ValidationError('프로젝트 이름은 1~100자로 입력하세요.');
    const area = r.area == null || r.area === '' ? null : parseArea(String(r.area));
    const { pages } = await queryAll(deps.ds.projects, {});
    const same = pages.map(toProject).find((p) => p.title.trim().toLowerCase() === title.toLowerCase());
    if (same) return { data: { project: same, existing: true } };
    const created = await deps.notion.createPage(deps.ds.projects, {
      [PROJECT.title]: { title: [{ type: 'text', text: { content: title } }] },
      [PROJECT.status]: { status: { name: '진행' } },
      ...(area ? { [PROJECT.area]: { select: { name: area } } } : {}),
    });
    return { data: { project: toProject(created), existing: false } };
  }

  async function listProjects(url: URL) {
    const area = parseArea(url.searchParams.get('area'));
    const r = await deps.notion.query(deps.ds.projects, {
      filter: and(areaFilter(PROJECT.area, area)), page_size: 50, start_cursor: url.searchParams.get('cursor') || undefined,
    });
    return { data: await withCode(r.results.map(toProject)), nextCursor: r.has_more ? r.next_cursor : null };
  }

  async function projectDetail(id: string) {
    const page = await pageIn(id, deps.ds.projects);
    const today = kstDate(now());
    const rel = (prop: string) => ({ filter: { property: prop, relation: { contains: page.id } } });
    const [tasks, journals, decisions, body] = await Promise.allSettled([
      queryAll(deps.ds.tasks, rel(TASK.project)),
      queryAll(deps.ds.journal, rel(RECORDS.journal.project)),
      queryAll(deps.ds.decision, rel(RECORDS.decision.project)),
      allBlocks(page.id, 1),
    ]);
    const failed: string[] = [];
    const pick = <T,>(r: PromiseSettledResult<{ pages: NotionPage[]; complete: boolean }>, name: string, map: (p: NotionPage) => T): T[] => {
      if (r.status === 'rejected') { failed.push(name); return []; }
      if (!r.value.complete) failed.push(name + ':partial');
      return r.value.pages.map(map);
    };
    return {
      data: {
        ...(body.status === 'fulfilled' ? codeCompletion(toProject(page), findStructure(body.value.blocks).text) : toProject(page)),
        tasks: pick(tasks, 'tasks', (p) => toTask(p, today)),
        journals: pick(journals, 'journals', (p) => toRecord(p, 'journal')),
        decisions: pick(decisions, 'decisions', (p) => toRecord(p, 'decision')),
        structure: body.status === 'fulfilled' ? await structureDoc(findStructure(body.value.blocks).text) : (failed.push('structure'), null),
        failed,
      },
      partial: failed.length > 0,
    };
  }

  /** 코드 구조가 있으면 완료율을 완료 파일 ÷ 전체 파일로 바꾼다. */
  function codeCompletion(p: Project, text: string): Project {
    const code = structureProgress(text);
    return code ? { ...p, code, completion: `${Math.round((code.done / code.total) * 100)}%` } : p;
  }
  /** 목록용: 프로젝트마다 본문 첫 100블록을 함께 읽는다. 본문을 못 읽으면 Notion 완료율을 그대로 쓴다. */
  async function withCode(projects: Project[]): Promise<Project[]> {
    return Promise.all(projects.map(async (p) => {
      try { return codeCompletion(p, findStructure((await allBlocks(p.id, 1)).blocks).text); } catch { return p; }
    }));
  }
  /** 프로젝트 본문의 '코드 구조' 제목 바로 아래 코드 블록에 구조도 글을 둔다. */
  function findStructure(blocks: NotionBlock[]) {
    const at = blocks.findIndex((b) => b.type.startsWith('heading_') && blockText(b).trim() === STRUCTURE_HEADING);
    const heading = at >= 0 ? blocks[at] : null;
    const code = heading && blocks[at + 1]?.type === 'code' ? blocks[at + 1] : null;
    return { heading, code, text: code ? blockText(code) : '' };
  }
  async function structureDoc(text: string) {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return { text, version: Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, '0')).join('').slice(0, 32) };
  }
  async function saveStructure(id: string, input: unknown) {
    const a = input as Record<string, unknown> | null;
    if (!a || typeof a.structure !== 'string' || typeof a.version !== 'string') throw new HttpError(400, 'INVALID', '구조도 내용을 확인하세요.');
    const text = a.structure.replace(/\r\n/g, '\n').trimEnd();
    if (text.length > STRUCTURE_MAX) throw new HttpError(400, 'INVALID', `구조도는 ${STRUCTURE_MAX}자까지 저장할 수 있습니다.`);
    const page = await pageIn(id, deps.ds.projects);
    const { blocks } = await allBlocks(page.id, 3);
    const found = findStructure(blocks);
    if (a.version !== (await structureDoc(found.text)).version) throw new HttpError(409, 'CONFLICT', '다른 곳에서 구조도가 바뀌었습니다. 입력을 복사한 뒤 다시 열어 주세요.');
    const runs = (text.match(/[\s\S]{1,1900}/gu) ?? []).map((content) => ({ type: 'text', text: { content } }));
    const code = { object: 'block', type: 'code', code: { language: 'plain text', rich_text: runs } };
    if (found.code) {
      if (!deps.notion.editText) throw new HttpError(502, 'UPSTREAM', '구조도를 저장하지 못했습니다.');
      await deps.notion.editText(found.code.id, 'code', runs);
    } else if (found.heading) await deps.notion.appendBlocks(page.id, [code], found.heading.id);
    else await deps.notion.appendBlocks(page.id, [{ object: 'block', type: 'heading_3', heading_3: { rich_text: [{ type: 'text', text: { content: STRUCTURE_HEADING } }] } }, code]);
    const out = await projectDetail(id);
    if (out.data.structure?.text !== text) throw new HttpError(502, 'UPSTREAM', '구조도 저장 결과를 확인하지 못했습니다.');
    return out;
  }

  async function searchRecords(body: any) {
    const kind = body?.kind as RecordKind;
    if (!RECORD_KINDS.includes(kind)) throw new HttpError(400, 'BAD_REQUEST', '기록 종류가 올바르지 않습니다.');
    const area = parseArea(body.area);
    const q = typeof body.q === 'string' ? body.q.trim().slice(0, 100) : '';
    for (const d of [body.from, body.to]) if (d && !isIsoDate(d)) throw new HttpError(400, 'BAD_REQUEST', '기간 형식이 올바르지 않습니다.');
    const s = RECORDS[kind];
    const filters: any[] = [...areaFilter(s.area, area)];
    if (q) filters.push({ or: [{ property: s.title, title: { contains: q } }, { property: s.summary, rich_text: { contains: q } }] });
    if (body.from) filters.push({ property: s.date, date: { on_or_after: body.from } });
    if (body.to) filters.push({ property: s.date, date: { on_or_before: body.to } });
    const r = await deps.notion.query(deps.ds[kind], {
      filter: and(filters), sorts: [{ property: s.date, direction: 'descending' }], page_size: 20,
      start_cursor: typeof body.cursor === 'string' && body.cursor ? body.cursor : undefined,
    });
    return { data: r.results.map((p) => toRecord(p, kind)), nextCursor: r.has_more ? r.next_cursor : null };
  }

  const isWord=(b:NotionBlock)=>b.type==='file'&&b.file?.type==='file'&&/\.docx$/i.test(b.file.name);
  const isMeeting=(title:string)=>/회의록|녹취|녹음/.test(title);
  async function digest(bytes:Uint8Array){
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new Uint8Array(bytes))),x=>x.toString(16).padStart(2,'0')).join('');
  }
  async function wordFile(pageId:string,id:string,input?:unknown){
    const n=deps.notion;
    const page=await pageIn(pageId,deps.ds.journal);
    if(!isMeeting(toRecord(page,'journal',true).title))throw new HttpError(403,'DENIED','회의 기록을 확인하세요.');
    const {blocks}=await allBlocks(page.id,recordBlockPages);
    const file=blocks.find(b=>b.id===id&&isWord(b));
    if(!file||!n.readWord)throw new HttpError(404,'NOT_FOUND','첨부된 Word 파일을 찾지 못했습니다.');
    let bytes=await n.readWord(file);
    let version=await digest(bytes);
    let doc;
    try{doc=openWord(bytes)}catch{throw new HttpError(422,'INVALID','파일 구조를 안전하게 읽을 수 없습니다. 원본은 그대로 유지됩니다.')}
    if(input!==undefined){
      const a=input as {version:string;changes:[number,string][]};
      const conflict=()=>new HttpError(409,'CONFLICT','파일이 변경됐습니다. 입력을 복사하고 다시 열어 주세요.');
      if(!a||a.version!==version)throw conflict();
      const invalid=()=>new HttpError(400,'INVALID','파일 수정 내용을 확인해 주세요.');
      if(!n.readBlock||!n.uploadWord||!n.replaceWord||!Array.isArray(a.changes)||!a.changes.length)throw invalid();
      const changes=new Map<number,string>();
      for(const pair of a.changes){
        if(!Array.isArray(pair)||pair.length!==2)throw invalid();
        const [i,value]=pair;
        if(!Number.isInteger(i)||i<0||i>=doc.cells.length||changes.has(i)||typeof value!=='string'||!value.length||/[\u0000-\u0008\u000B-\u001F\uFFFE\uFFFF]/.test(value))throw invalid();
        changes.set(i,value);
      }
      let updated;
      try{updated=doc.patch(changes)}catch{throw new HttpError(422,'INVALID','Word 서식을 검증하지 못해 저장하지 않았습니다.')}
      if(updated.length>5_000_000)throw invalid();
      const upload=await n.uploadWord(file.file.name,updated);
      const latest=await n.readBlock(file.id);
      if(!isWord(latest)||latest.archived||latest.in_trash||latest.parent?.page_id!==page.id||latest.last_edited_time!==file.last_edited_time||await digest(await n.readWord(latest))!==version)throw conflict();
      await n.replaceWord(latest,upload);
      try{
        bytes=await n.readWord(await n.readBlock(file.id));
        version=await digest(bytes);
        if(version!==await digest(updated))throw Error();
        doc=openWord(bytes);
      }catch{throw new HttpError(502,'UPSTREAM','파일 교체 후 검증하지 못했습니다. 다시 열어 저장 결과를 확인하세요.')}
    }
    let binary='';
    for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
    return {data:{version,cells:doc.cells,separators:doc.separators,content:btoa(binary)}};
  }

  const canEdit=(b:NotionBlock)=>b.type!=='divider'&&Array.isArray(b[b.type]?.rich_text)&&toBody([b]).length>0;
  async function revision(page:NotionPage, blocks:NotionBlock[]) {
    const bytes=new TextEncoder().encode(JSON.stringify([page.last_edited_time,toRecord(page,'journal',true),blocks.map(b=>[b.id,b.last_edited_time,blockText(b),b[b.type]?.rich_text?.map((r:any)=>r.annotations)])]));
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
  }
  async function editMeeting(id:string, input:unknown, deleting:boolean){
    const a=input as Record<string,unknown>;
    if(!a || typeof a.version!=='string')throw new HttpError(400,'INVALID','회의록을 다시 열어 주세요.');
    const page=await pageIn(id,deps.ds.journal);
    const original=toRecord(page,'journal',true);
    if(!isMeeting(original.title))throw new HttpError(403,'DENIED','회의록만 변경할 수 있습니다.');
    const {blocks}=await allBlocks(page.id,recordBlockPages);
    if(a.version!==await revision(page,blocks))throw new HttpError(409,'CONFLICT','다른 곳에서 변경됐습니다. 입력을 복사한 뒤 취소하고 최신 내용을 확인하세요.');
    if(deleting){
      if(a.confirm!==true)throw new HttpError(400,'INVALID','삭제 확인이 필요합니다.');
      const result=await deps.notion.trashPage(page.id);
      if(!result.in_trash&&!result.archived)throw new HttpError(502,'UPSTREAM','휴지통 이동을 확인하지 못했습니다.');
      return {data:{id:page.id}};
    }
    const rich=(content:string)=>content?[{type:'text',text:{content}}]:[];
    const invalid=()=>new HttpError(400,'INVALID','입력값과 글자 수를 확인하세요.');
    if(typeof a.block==='string' && Array.isArray(a.runs)){
      const b=blocks.find(x=>x.id===a.block);
      if(a.block!==''&&(!b||!canEdit(b)||!deps.notion.editText))throw invalid();
      const runs=[];
      let value='';
      for(const r of a.runs){
        if(typeof r?.text!=='string'||typeof r.bold!=='boolean'||!['default','gray','brown','orange','yellow','green','blue','purple','pink','red'].includes(r.color))throw invalid();
        value+=r.text;
        for(const part of r.text.match(/[\s\S]{1,1900}/gu)??[]){
          runs.push({type:'text',text:{content:part},annotations:{color:r.color,bold:r.bold}});
        }
      }
      if(runs.length>100||value.length>50000||(!b&&!value))throw new HttpError(400,'INVALID','문단이 너무 길거나 색상 구간이 많습니다. 문단을 나누어 주세요.');
      const after=typeof a.after==='string'?a.after:undefined;
      if(after&&!blocks.some(x=>x.id===after))throw invalid();
      if(b)await deps.notion.editText!(b.id,b.type,runs);
      else await deps.notion.appendBlocks(page.id,[{object:'block',type:'paragraph',paragraph:{rich_text:runs}}],after);
      const out=await recordDetail(id);
      const saved=b?out.data.blocks.find(x=>x.id===b.id):out.data.blocks.find(x=>!blocks.some(old=>old.id===x.id)&&x.text===value);
      if((saved?.text??'')!==value)throw new HttpError(502,'UPSTREAM','본문 저장 결과를 확인하지 못했습니다.');
      return out;
    }
    if(typeof a.block==='string'){
      const b=blocks.find(x=>x.id===a.block);
      if(!b||!canEdit(b)||typeof a.text!=='string'||!a.text.trim()||a.text.length>19000||!deps.notion.editText)throw invalid();
      const old=blockText(b),next=a.text;
      let left=0,right=0;
      while(left<Math.min(old.length,next.length)&&old[left]===next[left])left++;
      if(left&&/[\uD800-\uDBFF]/.test(old[left-1]))left--;
      while(right<Math.min(old.length,next.length)-left&&old[old.length-1-right]===next[next.length-1-right])right++;
      if(right&&/[\uDC00-\uDFFF]/.test(old[old.length-right]))right--;
      const runs:unknown[]=[];
      function add(content:string,r:any){
        while(content){
          let size=Math.min(2000,content.length);
          if(/[\uD800-\uDBFF]/.test(content[size-1]))size--;
          if(!size)throw invalid();
          runs.push({type:'text',text:{content:content.slice(0,size),link:r.text?.link??null},annotations:r.annotations});
          content=content.slice(size);
        }
      }
      let pos=0,inserted=false;
      for(const run of b[b.type].rich_text){
        const t:string=run.plain_text??run.text?.content??'';
        const end=pos+t.length;
        if(run.type!=='text'&&(end<=left||pos>=old.length-right)){
          if(!inserted&&pos>=left){add(next.slice(left,next.length-right),{});inserted=true}
          runs.push({type:run.type,[run.type]:run[run.type],annotations:run.annotations});
        }else{
          add(t.slice(0,Math.max(0,left-pos)),run);
          if(!inserted&&(end>left||end===old.length)){add(next.slice(left,next.length-right),run);inserted=true}
          add(t.slice(Math.max(0,old.length-right-pos)),run);
        }
        pos=end;
      }
      if(!inserted)add(next.slice(left,next.length-right),{});
      if(runs.length>100)throw invalid();
      await deps.notion.editText(b.id,b.type,runs);
    }else{
      const props:Record<string,unknown>={};
      for(const [key,value] of Object.entries(a)){
        if(key==='version')continue;
        if(typeof value!=='string'||value.length>2000)throw invalid();
        if(key==='title'&&value.trim()&&value.length<=300&&isMeeting(value))props['일지명']={title:rich(value.trim())};
        else if(key==='date'&&isIsoDate(value))props['업무일']={date:{start:value}};
        else if(key==='summary'||key==='important')props[key==='summary'?'핵심 요약':'중요사항']={rich_text:rich(value)};
        else throw invalid();
      }
      if(!Object.keys(props).length)throw invalid();
      await deps.notion.updatePage(page.id,props);
    }
    const out=await recordDetail(id), d=out.data;
    const values:Record<string,unknown>={title:d.title,date:d.date,summary:d.summary,important:d.fields?.['중요사항']??''};
    if(a.block ? !d.blocks.some(b=>b.id===a.block&&b.text===a.text) : Object.entries(values).some(([k,v])=>k in a&&v!==a[k]))
      throw new HttpError(502,'UPSTREAM','저장 결과를 확인할 수 없습니다. 다시 조회하세요.');
    return out;
  }
  async function recordDetail(id: string) {
    const page = await pageIn(id, deps.ds.journal, deps.ds.decision);
    const parent = norm(page.parent.data_source_id!);
    const kind = RECORD_KINDS.find((k) => norm(deps.ds[k]) === parent)!;
    const { blocks, complete } = await allBlocks(page.id, recordBlockPages);
    return { data: { ...toRecord(page, kind, true), files:kind==='journal'?blocks.filter(isWord).map(b=>({id:b.id,name:b.file.name})):[], version: await revision(page,blocks), blocks: blocks.flatMap(b=>toBody([b]).map(x=>({...x,id:b.id,editable:canEdit(b),runs:b[b.type]?.rich_text?.map((r:any)=>({
      text:r.plain_text??r.text?.content??'',color:r.annotations?.color??'default',bold:!!r.annotations?.bold
    }))}))), bodyComplete: complete } };
  }

  async function calendar(url: URL, req: Request, who: Identity) {
    const token = req.headers.get('X-Calendar-Token');
    if (!token) throw new HttpError(424, 'CALENDAR_NOT_CONNECTED', '캘린더 읽기 권한이 연결되지 않았습니다.');
    const from = url.searchParams.get('from') || kstDate(now());
    const to = url.searchParams.get('to') || from;
    if (!isIsoDate(from) || !isIsoDate(to) || to < from) throw new HttpError(400, 'BAD_REQUEST', '기간 형식이 올바르지 않습니다.');
    try {
      const events = await readCalendar({
        accessToken: token, sub: who.sub, calendars: deps.calendars,
        from: kstRange(from).from, to: kstRange(to).to, fetcher: deps.fetcher,
      });
      return { data: events };
    } catch (e) {
      if (e instanceof UpstreamError && (e.status === 401 || e.status === 403))
        throw new HttpError(424, 'CALENDAR_AUTH', '캘린더 권한이 만료되었거나 거부되었습니다. 다시 연결하세요.');
      if (e instanceof UpstreamError) throw new HttpError(502, 'CALENDAR_UNAVAILABLE', '캘린더를 불러오지 못했습니다.', true);
      throw e;
    }
  }

  // ---------- transport ----------
  function cors(req: Request): Record<string, string> {
    const origin = req.headers.get('Origin');
    if (!origin || !deps.origins.includes(origin)) return {};
    return {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Calendar-Token',
      'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
      'Access-Control-Max-Age': '600',
      Vary: 'Origin',
    };
  }
  const baseHeaders = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  };

  const secure = deps.secureCookies ?? true;
  const allowedSubs = deps.allowedSubs ? new Set(deps.allowedSubs) : null;

  /** Who is calling: the session cookie first, then a Bearer Google ID token (older clients, tests). */
  async function identify(req: Request): Promise<{ who: Identity; viaCookie: boolean; setCookie?: string }> {
    const sid = deps.sessions ? readCookie(req) : null;
    if (sid && deps.sessions) {
      const s = await deps.sessions.resolve(sid);
      if (s) {
        if (allowedSubs && !allowedSubs.has(s.who.sub)) throw new AuthError(403, '허용되지 않은 계정입니다. 개발자에게 문의하세요.');
        return { who: s.who, viaCookie: true, setCookie: s.renewMaxAge ? sessionCookie(sid, s.renewMaxAge, secure) : undefined };
      }
    }
    const auth = req.headers.get('Authorization') ?? '';
    if (!auth.startsWith('Bearer ')) throw new AuthError(401, '로그인이 필요합니다.');
    return { who: await deps.verify(auth.slice(7)), viaCookie: false };
  }

  async function login(body: unknown): Promise<{ out: Out; cookie: string }> {
    if (!deps.sessions) throw new HttpError(404, 'NOT_FOUND', '경로를 찾을 수 없습니다.');
    const credential = (body as { credential?: unknown } | null)?.credential;
    if (typeof credential !== 'string' || credential.length > 4096) throw new AuthError(401, '로그인이 필요합니다.');
    const who = await deps.verify(credential);
    const { id, maxAge } = await deps.sessions.create(who);
    return { out: { data: { allowed: true, name: who.name } }, cookie: sessionCookie(id, maxAge, secure) };
  }

  return async function handle(req: Request): Promise<Response> {
    const requestId = crypto.randomUUID();
    const url = new URL(req.url);
    const headers: Record<string, string> = { ...baseHeaders, ...cors(req) };
    const send = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers });
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });

    try {
      // Requests from a browser origin we don't know are refused outright (CORS is not the only guard).
      // The app's own origin (same-origin hosting) is always allowed.
      const origin = req.headers.get('Origin');
      const knownOrigin = !!origin && (origin === url.origin || deps.origins.includes(origin));
      if (origin && !knownOrigin) throw new HttpError(403, 'FORBIDDEN_ORIGIN', '허용되지 않은 출처입니다.');
      if (!url.pathname.startsWith('/api/')) throw new HttpError(404, 'NOT_FOUND', '경로를 찾을 수 없습니다.');
      const writing = req.method !== 'GET' && req.method !== 'HEAD';

      // Login / logout do not need an existing identity. Both require a known Origin (login CSRF).
      if (url.pathname === '/api/auth/session' || url.pathname === '/api/auth/logout') {
        if (req.method !== 'POST') throw new HttpError(405, 'METHOD', '허용되지 않은 방식입니다.');
        if (!knownOrigin) throw new HttpError(403, 'FORBIDDEN_ORIGIN', '허용되지 않은 출처입니다.');
        if (url.pathname === '/api/auth/logout') {
          const sid = readCookie(req);
          if (sid && deps.sessions) await deps.sessions.destroy(sid);
          headers['Set-Cookie'] = clearCookie(secure);
          return send(200, { data: { ok: true }, fetchedAt: new Date(now()).toISOString(), nextCursor: null, partial: false });
        }
        const raw = await req.text();
        if (raw.length > 8_000) throw new HttpError(413, 'TOO_LARGE', '요청이 너무 큽니다.');
        let parsed: unknown;
        try { parsed = JSON.parse(raw || '{}'); } catch { throw new HttpError(400, 'BAD_REQUEST', 'JSON 형식이 아닙니다.'); }
        const r = await login(parsed);
        headers['Set-Cookie'] = r.cookie;
        return send(200, { data: r.out.data, fetchedAt: new Date(now()).toISOString(), nextCursor: null, partial: false });
      }

      const ident = await identify(req);
      const who = ident.who;
      // Cookie-authenticated writes must come from our own pages (CSRF guard on top of SameSite=Strict).
      if (ident.viaCookie && writing && !knownOrigin) throw new HttpError(403, 'FORBIDDEN_ORIGIN', '허용되지 않은 출처입니다.');
      if (ident.setCookie) headers['Set-Cookie'] = ident.setCookie;

      const filePath=url.pathname.match(/^\/api\/records\/([a-fA-F0-9-]+)\/files\/([a-fA-F0-9-]+)$/);
      let body: unknown;
      if (req.method === 'POST' || req.method === 'PATCH' || req.method === 'DELETE') {
        const raw = await req.text();
        if (raw.length > (filePath||req.method==="PATCH"&&url.pathname.startsWith("/api/records/")?250_000:20_000)) throw new HttpError(413, 'TOO_LARGE', '요청이 너무 큽니다.');
        try { body = raw ? JSON.parse(raw) : {}; } catch { throw new HttpError(400, 'BAD_REQUEST', 'JSON 형식이 아닙니다.'); }
      }

      const path = url.pathname.slice(5).split('/').filter(Boolean);
      const route = `${req.method} ${path[0] ?? ''}${path.length > 1 ? '/:id' : ''}`;
      let out: Out;
      if(filePath&&(req.method==='GET'||req.method==='PATCH')){
        out=await wordFile(filePath[1],filePath[2],req.method==='GET'?undefined:body);
      }else switch (route) {
        case 'GET me': out = { data: { allowed: true, name: who.name, areas: AREAS, calendarIds: deps.calendars.length, session: ident.viaCookie } }; break;
        case 'GET home': { const r = await home(url); out = ident.viaCookie ? r : { ...r, data: legacyHome(r.data) }; break; }
        case 'GET tasks': out = await listTasks(url); break;
        case 'GET tasks/:id': out = path[1] === 'counts' && path.length === 2 ? await closedCounts(url)
          : path[1] === 'timeline' && path.length === 2 ? await timelineDone(url) : await taskDetail(path[1]); break;
        case 'POST tasks': out = await createTask(body); break;
        case 'DELETE tasks/:id': {
          if (path.length !== 2 || !body || typeof body !== 'object' || !('version' in body) || typeof body.version !== 'string')
            throw new HttpError(400, 'BAD_REQUEST', '업무 정보를 다시 확인하세요.');
          const page = await pageIn(path[1], deps.ds.tasks);
          if (toTask(page, kstDate(now())).version !== body.version)
            throw new HttpError(409, 'CONFLICT', '업무가 변경되어 삭제하지 않았습니다. 최신 내용을 확인하세요.');
          // Leave a deletion entry in the page body first, so the Notion trash copy shows when and why it was removed.
          const reason = typeof (body as any).reason === 'string' ? String((body as any).reason).trim().slice(0, 500) : '';
          try { await appendHistory(page.id, [{ at: new Date(now()).toISOString(), field: '삭제', from: '', to: '웹에서 삭제', reason }]); } catch { /* best effort */ }
          const result = await deps.notion.trashPage(page.id);
          if (!result.in_trash && !result.archived)
            throw new HttpError(502, 'UPSTREAM', '휴지통 이동을 확인하지 못했습니다.');
          out = { data: { id: page.id } };
          break;
        }
        case 'PATCH tasks/:id': out = await patchTask(path[1], body); break;
        case 'GET projects': out = await listProjects(url); break;
        case 'POST projects': out = await createProject(body); break;
        case 'GET projects/:id': out = await projectDetail(path[1]); break;
        case 'PATCH projects/:id': out = await saveStructure(path[1], body); break;
        case 'POST records/:id': if (path[1] !== 'search' || path.length > 2) throw new HttpError(404, 'NOT_FOUND', '경로를 찾을 수 없습니다.');
          out = await searchRecords(body); break;
        case 'DELETE records/:id':
        case 'PATCH records/:id':
          if(path.length!==2)throw new HttpError(404,'NOT_FOUND','잘못된 경로입니다.');
          out=await editMeeting(path[1],body,req.method==='DELETE');break;
        case 'GET records/:id': out = await recordDetail(path[1]); break;
        case 'GET calendar': out = await calendar(url, req, who); break;
        default: throw new HttpError(404, 'NOT_FOUND', '경로를 찾을 수 없습니다.');
      }
      return send((route === 'POST tasks' || route === 'POST projects') && !(out.data as any).existing ? 201 : 200, {
        data: out.data, fetchedAt: new Date(now()).toISOString(), nextCursor: out.nextCursor ?? null, partial: !!out.partial,
        ...(out.warning ? { warning: out.warning } : {}),
      });
    } catch (e) {
      const err = toHttp(e);
      // Log only metadata: never request bodies, tokens or upstream payloads.
      console.log(JSON.stringify({ requestId, status: err.status, code: err.code, path: url.pathname }));
      const payload: ApiErr & { detail?: unknown } = { code: err.code, message: err.message, requestId, retryable: err.retryable };
      if (err.extra) payload.detail = err.extra;
      if (err.status === 401 && readCookie(req)) headers['Set-Cookie'] = clearCookie(secure); // stale session cookie
      const h = err.status === 429 ? { ...headers, 'Retry-After': String((e as UpstreamError).retryAfter ?? 5) } : headers;
      return new Response(JSON.stringify(payload), { status: err.status, headers: h });
    }
  };
}

function toHttp(e: unknown): HttpError {
  if (e instanceof HttpError) return e;
  if (e instanceof AuthError) return new HttpError(e.status, e.status === 401 ? 'UNAUTHENTICATED' : 'FORBIDDEN', e.message);
  if (e instanceof ValidationError) return new HttpError(400, 'BAD_REQUEST', e.message);
  if (e instanceof UpstreamError) {
    if (e.status === 429) return new HttpError(429, 'RATE_LIMITED', 'Notion 요청 한도에 도달했습니다. 잠시 후 다시 시도하세요.', true);
    if (e.status === 401 || e.status === 403) return new HttpError(502, 'NOTION_ACCESS', 'Notion 연결 권한을 확인하세요.', false);
    if (e.status === 404) return new HttpError(404, 'NOT_FOUND', '항목을 찾을 수 없습니다.');
    if (e.status === 409) return new HttpError(503, 'NOTION_CONFLICT', 'Notion에서 동시 저장 충돌이 났습니다. 다시 시도하세요.', true);
    return new HttpError(502, 'UPSTREAM', 'Notion 응답을 받지 못했습니다.', true);
  }
  return new HttpError(500, 'INTERNAL', '처리 중 오류가 발생했습니다.', true);
}

/** Body for a task created from the web, in the order the spec defines for task pages. */
function taskBodyTemplate(first: HistoryEntry) {
  const h = (t: string) => ({ object: 'block', type: 'heading_3', heading_3: { rich_text: [{ type: 'text', text: { content: t } }] } });
  const sections = ['목적', '요청 내용', '완료 기준', '세부 체크리스트', '진행 상황', '관련 자료', '문제점·대기 사유'];
  return [...sections.map(h), h(HISTORY_HEADING), historyBlock(first), h('최종 결과'), h('근거')];
}
