import { expect, test, type Page } from '@playwright/test';

const MOCK = 'http://127.0.0.1:8787/__mock';
const uniq = () => Math.random().toString(36).slice(2, 8);
const kstToday = (page: Page) => page.evaluate(() => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10));

/** 로그인 전에는 예시 화면이 먼저 뜨므로, 띠의 '로그인하러 가기' → 개발용 로그인. */
async function toLoginScreen(page: Page, path = '') {
  await page.goto(path);
  await page.locator('.demo-bar').getByRole('button', { name: '로그인하러 가기' }).click();
  await expect(page.getByRole('button', { name: /개발용 로그인/ })).toBeVisible();
}
async function login(page: Page, path = '') {
  await toLoginScreen(page, path);
  await page.getByRole('button', { name: /개발용 로그인/ }).click();
  await expect(page.locator('.nav')).toBeVisible();
}
async function noHorizontalOverflow(page: Page) {
  // Page width, plus any element whose content spills past its box (that would widen a mobile layout viewport).
  const r = await page.evaluate(() => ({
    sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth,
    spill: [...document.querySelectorAll('main *')].filter((e) => getComputedStyle(e).overflowX === 'visible' && e.scrollWidth > e.clientWidth + 1).map((e) => e.className),
  }));
  expect(r.sw).toBeLessThanOrEqual(r.cw);
  expect(r.spill).toEqual([]);
}
/** 상세 등록 panel (DEV-09 상세 설정). Ends on the new task's detail. */
async function createTask(page: Page, title: string, area: string, o: { due?: string; followUp?: string } = {}) {
  await page.evaluate(() => { location.hash = '#/tasks/new'; });
  const f = page.locator('form.quick-add.panel');
  await f.getByLabel(/업무명/).fill(title);
  await f.getByLabel(/영역/).selectOption(area);
  if (o.due) await f.getByLabel(/마감일/).fill(o.due);
  if (o.followUp) await f.getByLabel('확인 예정일').fill(o.followUp);
  await f.getByRole('button', { name: '등록', exact: true }).click();
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
}
const apiCalls = (page: Page) => {
  const seen: string[] = [];
  page.on('request', (r) => { const u = new URL(r.url()); if (u.pathname.startsWith('/api/')) seen.push(r.method() + ' ' + u.pathname.slice(5) + u.search); });
  return seen;
};

test('TC-16/17 data only after login; another account is refused; logout + back leaves nothing', async ({ page, context }) => {
  // 로그인 전: 예시 화면(가짜 데이터)과 눈에 띄는 로그인 버튼. 요청은 모두 /api/demo/ 로만 간다.
  const seen = apiCalls(page);
  await page.goto('');
  await expect(page.locator('.demo-bar')).toContainText('예시 화면입니다');
  await expect(page.locator('.tile').first()).toBeVisible();
  expect(seen.filter((u) => !/^\w+ demo\//.test(u) && !/^GET (me|home)$/.test(u))).toEqual([]); // 실제 API는 로그인 확인(me)과 미리 받기(home) 401뿐
  await page.locator('.demo-bar').getByRole('button', { name: '로그인하러 가기' }).click();
  await expect(page.getByRole('heading', { name: '오늘의 업무' })).toBeVisible();
  await expect(page.locator('.tile')).toHaveCount(0);

  await expect(page.getByRole('button', { name: /허용되지 않은 계정/ })).toHaveCount(0); // 로그인 화면에는 로그인과 '로그인 없이' 링크만
  await expect(page.getByRole('button', { name: '로그인 없이 예시 화면 둘러보기' })).toBeVisible();
  await page.getByRole('button', { name: /개발용 로그인/ }).click({ modifiers: ['Shift'] }); // 허용되지 않은 계정으로 시도
  await expect(page.getByRole('alert')).toHaveText('허용되지 않은 계정입니다. 개발자에게 문의하세요.');
  await expect(page.locator('.tile')).toHaveCount(0);

  await page.getByRole('button', { name: /개발용 로그인/ }).click();
  await expect(page.locator('.tile').first()).toBeVisible();
  await page.locator('.nav a', { hasText: '업무' }).click();
  await expect(page.locator('.row').first()).toBeVisible();
  await page.locator('.nav a', { hasText: '더보기' }).click();
  await page.getByRole('button', { name: '로그아웃' }).click();
  // 로그아웃하면 다시 예시 화면(띠가 보이고 데이터는 가짜)
  await expect(page.locator('.demo-bar')).toBeVisible();
  expect((await context.cookies()).find((c) => c.name === 'awm_sid')).toBeUndefined();
  await page.goBack();
  await page.goBack();
  await expect(page.locator('.demo-bar')).toBeVisible();
  // A reload after logout stays logged out.
  await page.reload();
  await expect(page.locator('.demo-bar')).toBeVisible();
});

test('TC-01 DEV-10 login survives reload and a new tab; cookie is HttpOnly; nothing secret in storage', async ({ page, context }) => {
  await login(page, '#/tasks');
  const cookie = (await context.cookies()).find((c) => c.name === 'awm_sid');
  expect(cookie?.httpOnly).toBe(true);
  expect(cookie?.sameSite).toBe('Strict');
  expect(cookie?.path).toBe('/api');
  expect(await page.evaluate(() => document.cookie)).not.toContain('awm_sid');
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
  expect(stored).not.toMatch(/awm\.login|credential|eyJ/);

  // Reload: straight back into the app, no login screen flash.
  let sawLogin = false;
  await page.exposeFunction('__sawLogin', () => { sawLogin = true; });
  await page.addInitScript(() => {
    new MutationObserver(() => { if (document.body?.innerText.includes('개발용 로그인')) (window as any).__sawLogin(); })
      .observe(document, { childList: true, subtree: true });
  });
  await page.reload();
  await expect(page.getByRole('heading', { name: '업무', level: 1 })).toBeVisible();
  expect(sawLogin).toBe(false);

  // Closing the tab and opening the app again (same browser profile).
  const second = await context.newPage();
  await page.close();
  await second.goto('');
  await expect(second.locator('.tile').first()).toBeVisible();
  await expect(second.getByRole('button', { name: /개발용 로그인/ })).toHaveCount(0);
});

test('TC-02 DEV-01 switching tabs reuses cached data (no repeat request inside the fresh window)', async ({ page }) => {
  const seen = apiCalls(page);
  await toLoginScreen(page);
  const atLogin = seen.length; // the logged-out prefetch (401) before this is not counted
  await page.getByRole('button', { name: /개발용 로그인/ }).click();
  await expect(page.locator('.tile-n').first()).not.toHaveText('–');
  await page.locator('.nav a', { hasText: '업무' }).click();
  await expect(page.locator('.task-card').first()).toBeVisible();
  await page.locator('.nav a', { hasText: '기록' }).click();
  await expect(page.getByRole('heading', { name: '기록', level: 1 })).toBeVisible();
  await expect(page.locator('main [aria-busy="true"]')).toHaveCount(0);
  await page.waitForLoadState('networkidle');
  const afterFirstVisit = seen.length;
  for (const tab of ['오늘', '업무', '기록', '오늘', '업무']) {
    await page.locator('.nav a', { hasText: tab }).click();
    await expect(page.locator('main [aria-busy="true"]')).toHaveCount(0);
  }
  await page.waitForTimeout(300);
  expect(seen.slice(afterFirstVisit)).toEqual([]);
  expect(seen.slice(atLogin).filter((s) => s.startsWith('GET home')).length).toBe(1);
});

test('TC-18 lost response then retry creates exactly one task', async ({ page, request }) => {
  const title = `연속 저장 테스트 ${uniq()}`;
  await login(page, '#/tasks/new');
  const f = page.locator('form.quick-add.panel');
  await f.getByLabel(/업무명/).fill(title);
  await f.getByLabel(/영역/).selectOption('회사');
  let first = true;
  await page.route('**/api/tasks', async (route) => {
    if (route.request().method() === 'POST' && first) {
      first = false;
      await route.fetch();          // the server stores the task…
      return route.abort('failed'); // …but the browser never sees the answer
    }
    return route.continue();
  });
  const save = f.getByRole('button', { name: '등록', exact: true });
  await save.click();
  await expect(page.getByRole('alert')).toContainText('네트워크');
  await save.click();
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  const { count } = await (await request.get(`${MOCK}/count?title=${encodeURIComponent(title)}`)).json();
  expect(count).toBe(1);
});

test('TC-12 DEV-09 detail registration only, waiting filter and default values', async ({ page, request }) => {
  const title = `빠른 등록 ${uniq()}`;
  await login(page);
  await expect(page.locator('.tile-l')).toHaveText(['오늘 마감', '확인 필요', '회신 대기', '중요 업무']);
  await expect(page.locator('form.quick-add')).toHaveCount(0);
  const waiting = page.locator('.tile', {hasText: '회신 대기'});
  await expect(waiting.locator('.tile-n')).not.toHaveText('–');
  const waitingCount = await waiting.locator('.tile-n').innerText();
  await waiting.click();
  await expect(page.locator('.filter.on .filter-n')).toHaveText(waitingCount);
  await expect(page.locator('form.quick-add')).toHaveCount(0);
  await page.getByRole('button', {name:'상세 등록'}).click();
  const box = page.locator('form.quick-add.panel');
  const input = box.getByLabel(/업무명/);
  await input.fill(title);
  await input.press('Enter');
  await expect(page.locator('.toast')).toContainText('등록했습니다');
  await expect(box).toHaveCount(0);
  const { count, pages } = await (await request.get(`${MOCK}/count?title=${encodeURIComponent(title)}`)).json();
  expect(count).toBe(1);
  const p = pages[0].properties;
  expect(p['상태'].status.name).toBe('TODO');
  expect(p['우선순위'].select?.name).toBe('P2'); // 보통 (stored with the existing Notion option)
  expect(p['중요 표시'].checkbox).toBe(false);
  expect(p['마감일']?.date ?? null).toBeNull();
  expect(p['업무 영역'].select?.name).toBeTruthy();

  await page.locator('.nav a', { hasText: '업무' }).click();
  const card = page.locator('.task-card', { hasText: title });
  await expect(card).toBeVisible();
  await expect(card.locator('.card-top')).toContainText('보통');
  await expect(card.locator('.card-top')).toContainText('할 일');
});

test('TC-06 DEV-06 확인 필요 counts a follow-up due today, tile = list, KST date', async ({ page }) => {
  await login(page);
  const today = await kstToday(page);
  const tile = page.locator('.tile', { hasText: '확인 필요' }).locator('.tile-n');
  await expect(tile).not.toHaveText('–');
  const before = Number(await tile.textContent());
  const title = `김준현 부장님 면담 ${uniq()}`;
  await createTask(page, title, '회사', { followUp: today });
  await page.locator('.nav a', { hasText: '오늘' }).click();
  await expect(tile).toHaveText(String(before + 1));
  await expect(page.locator('section', { has: page.locator('#s-focus') }).locator('.mini-list li', { hasText: title })).toBeVisible();
  await page.locator('.tile', { hasText: '확인 필요' }).click();
  await expect(page.locator('.chip-on')).toContainText('확인 필요');
  await expect(page.locator('.list-pane .task-card')).toHaveCount(before + 1);
  await expect(page.locator('.list-pane .task-card', { hasText: title })).toBeVisible();
});

test('TC-19 complete in one click → Notion DONE, completion date, history; home count updates', async ({ page, request }) => {
  const title = `오늘 마감 ${uniq()}`;
  await login(page);
  const today = await kstToday(page);
  await createTask(page, title, '수광선', { due: today });

  await page.locator('.nav a', { hasText: '오늘' }).click();
  await page.locator('.area-select select').selectOption('수광선');
  const dueTile = page.locator('.tile', { hasText: '오늘 마감' }).locator('.tile-n');
  await expect(dueTile).toHaveText('1');

  await page.locator('#s-focus').locator('..').locator('..').locator('.mini-list button', { hasText: title }).click();
  await page.getByRole('button', { name: '완료 처리' }).click();
  await expect(page.locator('.detail-title .pill')).toHaveText('완료');
  await expect(page.getByLabel(/완료 근거/)).toHaveCount(0);
  await page.getByRole('button', { name: '새로고침' }).click();
  await expect(page.locator('.detail-title .pill')).toHaveText('완료');

  const { pages } = await (await request.get(`${MOCK}/count?title=${encodeURIComponent(title)}`)).json();
  expect(pages[0].properties['상태'].status.name).toBe('DONE');
  expect(pages[0].properties['완료일'].date.start).toBe(today);

  await page.locator('.nav a', { hasText: '오늘' }).click();
  await expect(dueTile).toHaveText('0');
});

test('TC-13 DEV-08 history shows major changes once, no "사유 미입력" filler', async ({ page }) => {
  const title = `이력 ${uniq()}`;
  await login(page);
  await createTask(page, title, '개인');
  await page.getByRole('button', { name: '수정' }).click();
  await page.locator('.detail-pane form').getByLabel('다음 행동').fill('자료 정리');
  await page.getByRole('button', { name: '저장', exact: true }).click();
  await page.getByRole('button', { name: '수정' }).click();
  await page.locator('.detail-pane form').getByLabel('마감일').fill('2026-12-30');
  await page.getByRole('button', { name: '저장', exact: true }).click();
  const tl = page.locator('.timeline');
  await expect(tl).toContainText('마감일');
  await expect(tl).not.toContainText('다음 행동'); // minor edit hidden by default
  await expect(page.locator('main')).not.toContainText('사유 미입력');
  await page.getByRole('button', { name: /상세 이력 보기/ }).click();
  await expect(tl).toContainText('다음 행동');
});

test('업무 수정: 기존 프로젝트를 고르고, 새 이름을 쓰고 Enter로 프로젝트를 만들어 연결한다', async ({ page }) => {
  const title = `프로젝트 연결 ${uniq()}`;
  const fresh = `새 프로젝트 ${uniq()}`;
  await login(page);
  await createTask(page, title, '회사');
  await expect(page.locator('.detail-projs')).toHaveCount(0); // 아직 연결 없음
  await page.getByRole('button', { name: '수정' }).click();
  const form = page.locator('.detail-pane form');
  await form.locator('.proj-options').getByRole('button', { name: '+ API 구조 개선' }).click();
  const box = form.getByLabel('프로젝트', { exact: true });
  await box.fill(fresh);
  await expect(form).toContainText(`Enter를 누르면 ‘${fresh}’ 프로젝트를 새로 만들어 연결합니다.`);
  await box.press('Enter'); // 폼이 저장되지 않고 프로젝트만 만들어진다
  await expect(form.locator('.proj-chosen')).toHaveText([/API 구조 개선/, new RegExp(fresh)]);
  await expect(box).toHaveValue('');
  await form.getByRole('button', { name: '저장', exact: true }).click();
  const tags = page.locator('.detail-projs .proj-link');
  await expect(tags).toHaveText(['API 구조 개선', fresh]);
  await expect(page.locator('.timeline')).toContainText(`API 구조 개선, ${fresh}`);
  // 이름표를 누르면 그 프로젝트로 가고, 거기에 이 업무가 있다
  await tags.filter({ hasText: fresh }).click();
  await expect(page.locator('.detail-pane')).toContainText(fresh);
  await expect(page.locator('.detail-pane')).toContainText(title);
  // 연결 해제
  await page.goto(`#/tasks`);
  await page.locator('.list-pane .row', { hasText: title }).click();
  await page.getByRole('button', { name: '수정' }).click();
  await form.getByRole('button', { name: `${fresh} 연결 해제` }).click();
  await form.getByRole('button', { name: '저장', exact: true }).click();
  await expect(page.locator('.detail-projs .proj-link')).toHaveText(['API 구조 개선']);
  // 업무 목록 줄에도 첫 화면과 같은 프로젝트 이름표(버튼 아님)
  const listRow = page.locator('.list-pane .row', { hasText: title });
  await expect(listRow.locator('.title-line .proj-tag')).toHaveText('API 구조 개선');
  await expect(listRow.locator('button.proj-tag')).toHaveCount(0);
});

test('모든 탭의 세부화면 통일: 넓은 PC에서 목록은 왼쪽 끝, 세부화면은 오른쪽 끝까지', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'PC 화면 전용');
  await page.setViewportSize({ width: 1920, height: 1000 });
  await login(page, '#/projects');
  const box = async (sel: string) => (await page.locator(sel).boundingBox())!;
  for (const [hash, row] of [
    ['#/projects', '.list-pane .row'], ['#/tasks', '.list-pane .row'], ['#/records', '.list-pane .row'],
    ['#/month', '.tl[aria-label="월간 업무 기간"] .tl-row'],
  ]) {
    await page.goto(hash);
    await page.locator(row).first().click();
    await expect(page.locator('.detail-pane h2').first(), hash).toBeVisible();
    const [main, list, detail] = [await box('main'), await box('.list-pane'), await box('.detail-pane')];
    expect(Math.abs(list.x - main.x), hash).toBeLessThan(2);
    expect(Math.abs(detail.x + detail.width - (main.x + main.width)), hash).toBeLessThan(20); // 스크롤바 여유
    if (hash === '#/month') expect(detail.width, hash).toBeGreaterThan(560); // 예전 420px
    else expect(Math.abs(list.width - 420), hash).toBeLessThan(2); // 목록 너비는 그대로
    await noHorizontalOverflow(page);
  }
  // 월간은 세부화면을 열기 전에도 화면 전체를 쓴다
  await page.goto('#/month');
  await expect(page.locator('.detail-pane')).toHaveCount(0);
  const [main, list] = [await box('main'), await box('.list-pane')];
  expect(Math.abs(list.width - main.width)).toBeLessThan(2);
});

test('TC-15 edit conflict shows my value and the latest value, overwrites nothing', async ({ page, request }) => {
  const title = `충돌 ${uniq()}`;
  await login(page);
  await createTask(page, title, '개인', { due: '2026-12-18' });
  const id = page.url().split('#/tasks/')[1];
  await page.getByRole('button', { name: '수정' }).click();
  await page.locator('.detail-pane form').getByLabel('마감일').fill('2026-12-21');
  await page.getByLabel(/변경 사유/).fill('웹에서 연장');
  // Meanwhile the user changes the due date directly in Notion.
  await request.post(`${MOCK}/edit`, { data: { id, props: { '마감일': { date: { start: '2026-12-19' } } } } });
  await page.getByRole('button', { name: '저장', exact: true }).click();
  const box = page.locator('.conflict');
  await expect(box).toContainText('2026-12-21');
  await expect(box).toContainText('2026-12-19');
  const { pages } = await (await request.get(`${MOCK}/count?title=${encodeURIComponent(title)}`)).json();
  expect(pages[0].properties['마감일'].date.start).toBe('2026-12-19');
  await box.getByRole('button', { name: '최신 값 유지' }).click();
  await expect(page.locator('.facts')).toContainText('2026-12-19');
});

test('TC-03/04 DEV-02/03 four-item menu, old links redirect, status filters wrap with counts', async ({ page }) => {
  await login(page);
  await expect(page.locator('.nav a:not(.brand)')).toHaveText(['오늘', '프로젝트', '업무 목록', '월간', '기록', '더보기']);
  await page.goto('#/meetings');
  await expect(page).toHaveURL(/#\/records\/meetings$/);
  await expect(page.getByRole('tab', { name: '회의록' })).toHaveAttribute('aria-selected', 'true');
  // 프로젝트는 오늘 바로 아래 메뉴(더보기에서는 뺐다)
  await page.locator('.nav a', { hasText: '프로젝트' }).click();
  await expect(page.getByRole('heading', { name: '프로젝트', level: 1 })).toBeVisible();
  await expect(page.locator('.nav a.on')).toHaveText('프로젝트');
  await page.locator('.nav a', { hasText: '더보기' }).click();
  await expect(page.getByRole('button', { name: /프로젝트/ })).toHaveCount(0);

  await page.locator('.nav a', { hasText: '업무' }).click();
  const filters = page.locator('.filters[aria-label="상태 필터"] .filter');
  await expect(page.locator('.filters[aria-label="상태 필터"] .filter-n')).toHaveCount(7);
  const labels = await filters.allTextContents();
  expect(labels.map((s) => s.replace(/^✓\s*/, '').replace(/\d+$/, ''))).toEqual(['미완료', '전체', '할 일', '진행 중', '대기', '완료', '취소']);
  const box = await page.locator('.filters').evaluate((e) => ({ sw: e.scrollWidth, cw: e.clientWidth }));
  expect(box.sw).toBeLessThanOrEqual(box.cw);
  await page.locator('.filter', { hasText: '대기' }).click();
  await expect(page.locator('.filter.on')).toContainText('대기');
  const n = Number(await page.locator('.filter.on .filter-n').textContent());
  await expect(page.locator('.list-pane .task-card')).toHaveCount(n);
});

test('TC-21 no horizontal overflow and deep links survive a reload', async ({ page }) => {
  await login(page);
  for (const tab of ['오늘', '프로젝트', '업무', '월간', '기록', '더보기']) {
    await page.locator('.nav a', { hasText: tab }).click();
    await page.waitForLoadState('networkidle');
    await noHorizontalOverflow(page);
  }
  await page.goto('#/projects');
  await page.waitForLoadState('networkidle');
  await noHorizontalOverflow(page);
  await page.locator('.nav a', { hasText: '업무' }).click();
  await page.locator('.task-card', { hasText: '서버 장애 원인 보고' }).click();
  await expect(page.getByRole('heading', { name: '서버 장애 원인 보고' })).toBeVisible();
  await noHorizontalOverflow(page);
  const url = page.url();
  await page.reload();
  expect(page.url()).toBe(url);
  await expect(page.getByRole('heading', { name: '서버 장애 원인 보고' })).toBeVisible(); // session cookie: no second login
  expect(url).not.toContain(encodeURIComponent('서버'));
});

test('TC-11 DEV-11 text is at least 13px, body 14px+, touch targets 44px on touch screens', async ({ page, isMobile }) => {
  await login(page);
  for (const hash of ['#/today', '#/tasks', '#/records/meetings', '#/more']) {
    await page.goto(hash);
    await page.waitForLoadState('networkidle');
    const r = await page.evaluate((mobile) => {
      const visible = (e: Element) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
      const small = [...document.querySelectorAll('main *, .nav *')].filter((e) => visible(e) && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim()))
        .filter((e) => parseFloat(getComputedStyle(e).fontSize) < 13 && !e.closest('.sr-only')).map((e) => `${e.tagName}.${e.className}:${getComputedStyle(e).fontSize}`);
      const tiny = mobile ? [...document.querySelectorAll('main button, main a, main select, main input:not([type=checkbox]), .nav a')].filter(visible)
        .filter((e) => { const b = e.getBoundingClientRect(); return b.height < 44 && !e.closest('.row-meta, .ev-title, .doc'); })
        .map((e) => `${e.tagName}.${e.className}:${Math.round(e.getBoundingClientRect().height)}`) : [];
      return { small, tiny, body: parseFloat(getComputedStyle(document.body).fontSize) };
    }, !!isMobile);
    expect(r.body).toBeGreaterThanOrEqual(14);
    expect(r.small, hash).toEqual([]);
    expect(r.tiny, hash).toEqual([]);
  }
});

test('TC-22 Notion 429 keeps the last data with an error + retry, never zero; calendar consent is separate', async ({ page, request }) => {
  await login(page);
  const first = page.locator('.tile-n').first();
  await expect(first).not.toHaveText('–');
  const shown = await first.textContent();
  await request.get(`${MOCK}/fail?method=query&status=429&times=1`);
  await page.getByRole('button', { name: '새로고침' }).click();
  await expect(page.getByRole('alert')).toContainText('최신 정보를 불러오지 못했습니다');
  await expect(page.getByRole('alert')).toContainText('요청 한도');
  await expect(first).toHaveText(shown!);
  await page.getByRole('button', { name: '다시 시도' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);

  await expect(page.getByRole('button', { name: '캘린더 연결' })).toBeVisible();
  await page.getByRole('button', { name: '캘린더 연결' }).click();
  await expect(page.locator('.events li')).toHaveCount(3);
  await expect(page.locator('.tile', { hasText: '오늘 일정' })).toHaveCount(0);
});

test('TC-25 records search keeps to the selected area', async ({ page }) => {
  await login(page, '#/records/journal');
  await page.locator('.area-select select').selectOption('입대의');
  await page.getByPlaceholder('제목·요약에서 검색').fill('업무일지');
  await page.getByRole('button', { name: '검색' }).click();
  await expect(page.locator('.list-pane .row')).toHaveCount(1);
  await expect(page.locator('.list-pane .row')).toContainText('입대의');
  expect(page.url()).not.toContain(encodeURIComponent('업무일지'));
});

test('월간 업무 기록: stats, project deadlines, task bars, month moves, detail opens, no overflow', async ({ page }) => {
  await login(page, '#/today');
  await expect(page.locator('.tl')).toHaveCount(0); // 첫 화면에는 월간 표가 없다
  await expect(page.locator('#s-next')).toBeVisible();
  await page.locator('.nav a', { hasText: '월간' }).click();
  await expect(page.getByRole('heading', { name: '월간 업무 기록', level: 1 })).toBeVisible();
  await expect(page.locator('.month-stats .tile-l')).toHaveText(['완료한 업무', '진행·남은 업무', '완료율', '평균 걸린 날']);
  await expect(page.locator('.month-stats .tile', { hasText: '완료한 업무' }).locator('.tile-n')).toHaveText(/^[1-9]\d*$/);
  const proj = page.locator('.tl[aria-label="프로젝트 기한"] .tl-row', { hasText: 'API 구조 개선' });
  await expect(proj).toContainText(/완료 \d+%\(코드 기준\)/); // 코드 구조가 있는 프로젝트는 파일 기준
  await expect(proj.locator('.tl-solid')).toBeVisible();
  await expect(page.getByText(/^기간이 없는 프로젝트: .*관리비 집행 점검/)).toBeVisible();
  const today = await kstToday(page);
  await expect(page.locator('.tl-nav h2')).toHaveText(`${Number(today.slice(0, 4))}년 ${Number(today.slice(5, 7))}월`);
  const row = page.locator('.tl[aria-label="월간 업무 기간"] .tl-row', { hasText: '서버 장애 원인 보고' });
  await expect(row).toContainText('7일째');
  const todayCol = page.locator('.tl[aria-label="월간 업무 기간"] .tl-day.today');
  await expect(todayCol.locator('b')).toHaveText(String(Number(today.slice(8))));
  await expect(todayCol).toBeInViewport();
  // The bar ends exactly at today's column (due today).
  const right = (l: ReturnType<Page['locator']>) => l.evaluate((e) => e.getBoundingClientRect().right);
  expect(Math.abs((await right(row.locator('.tl-bar'))) - (await right(todayCol)))).toBeLessThan(4);
  await noHorizontalOverflow(page);

  await page.getByRole('button', { name: '이전 달' }).click();
  await expect(page).toHaveURL(/month=\d{4}-\d{2}/);
  await page.reload();
  await expect(page.getByRole('button', { name: '이번 달' })).toBeVisible();
  await page.getByRole('button', { name: '이번 달' }).click();
  await row.click();
  await expect(page.getByRole('heading', { name: '서버 장애 원인 보고' })).toBeVisible();
  await expect(page).toHaveURL(/#\/month\/[0-9a-f-]+$/);
  await noHorizontalOverflow(page);
  // 예전 주소(업무 탭 안의 월간 보기)는 새 탭으로 이어진다.
  await page.goto('#/tasks?layout=month&month=2026-11');
  await expect(page).toHaveURL(/#\/month\?month=2026-11$/);
});

test('첫 화면에는 최근 기록이 없고, 기록 페이지 맨 앞 탭이 최근 기록', async ({ page }) => {
  await login(page, '#/today');
  await expect(page.locator('#s-proj')).toBeVisible();
  await expect(page.getByRole('heading', { name: '최근 기록' })).toHaveCount(0);
  // 업무 줄 맨 앞에 프로젝트 이름표(버튼 아님)
  await expect(page.locator('#s-focus, #s-next').locator('xpath=ancestor::section').locator('.proj-tag', { hasText: 'API 구조 개선' }).first()).toBeVisible();
  await expect(page.locator('.mini-list .proj-tag button, button.proj-tag')).toHaveCount(0);
  // 진행 중인 프로젝트는 오늘 일정 바로 아래(같은 칸)
  const below = await page.evaluate(() => {
    const next = document.querySelector('#s-cal')!.closest('section')!.getBoundingClientRect();
    const proj = document.querySelector('#s-proj')!.closest('section')!.getBoundingClientRect();
    return proj.top >= next.bottom && Math.abs(proj.left - next.left) < 2;
  });
  expect(below).toBe(true);
  await page.locator('.nav a', { hasText: '기록' }).click();
  await expect(page).toHaveURL(/#\/records$/);
  await expect(page.getByRole('tab')).toHaveText(['최근 기록', '회의록', '녹취록', '업무일지', '결정']);
  await expect(page.getByRole('tab', { name: '최근 기록' })).toHaveAttribute('aria-selected', 'true');
  await page.locator('.list-pane .row').first().click();
  await expect(page).toHaveURL(/#\/records\/recent\/[0-9a-f-]+$/);
  await expect(page.locator('.detail-pane h2, .detail-pane .paperEditor').first()).toBeVisible();
  await noHorizontalOverflow(page);
});

test('프로젝트 코드 구조도: 보기, 편집 미리보기, 저장', async ({ page }, info) => {
  await login(page, '#/projects');
  await page.locator('.list-pane .row', { hasText: 'API 구조 개선' }).click();
  const tree = page.locator('figure.struct');
  await expect(tree.locator('.struct-root')).toHaveText('ai-agent-lab');
  await expect(tree.locator('.struct-head')).toHaveText(['공통 기반', '문서 준비', '답변 기능']);
  await expect(tree.locator('.struct-file.st-now')).toContainText('retriever.py');
  await expect(tree.locator('.struct-legend')).toHaveText('완료진행중대기');
  // 상자 글자는 색과 같은 세 단어 중 하나로 시작한다
  for (const [cls, word] of [['st-done', '완료'], ['st-now', '진행중'], ['st-later', '대기']])
    for (const t of await tree.locator(`.struct-file.${cls} span`).allTextContents()) expect(t.startsWith(word)).toBe(true);
  await expect(tree.getByRole('button', { name: /^rag\.py/ })).toHaveText('rag.py대기 · 7단계 · 답변 생성');
  await noHorizontalOverflow(page);

  // 상자를 누르면 대기 → 진행 중 → 완료 → 대기, 누를 때마다 저장된다.
  const agent = tree.getByRole('button', { name: /^agent\.py/ });
  await expect(agent).toHaveClass(/st-later/);
  await agent.click();
  await expect(agent).toHaveClass(/st-now/);
  await expect(agent).toHaveText('agent.py진행중 · 11단계 · 전체 지휘');
  await expect(agent).not.toHaveAttribute('aria-busy');
  await agent.click();
  await expect(agent).toHaveClass(/st-done/);
  await expect(agent).not.toHaveAttribute('aria-busy');
  await page.reload();
  await expect(page.locator('figure.struct').getByRole('button', { name: /^agent\.py/ })).toHaveClass(/st-done/);
  await page.locator('figure.struct').getByRole('button', { name: /^agent\.py/ }).click();
  await expect(page.locator('figure.struct').getByRole('button', { name: /^agent\.py/ })).toHaveClass(/st-later/);
  await expect(page.locator('figure.struct').getByRole('button', { name: /^agent\.py/ })).not.toHaveAttribute('aria-busy');

  await page.locator('#s-structure').locator('..').getByRole('button', { name: '편집' }).click();
  const name = `e2e-${info.project.name}.py`;
  const box = page.getByLabel('구조도 글');
  await box.fill((await box.inputValue()) + `\n${name} | 완료 | 확인용`);
  await expect(tree.locator('.struct-file', { hasText: name })).toHaveClass(/st-done/);
  await page.getByRole('button', { name: '저장', exact: true }).click();
  await expect(box).toHaveCount(0);
  await page.reload();
  await expect(page.locator('figure.struct .struct-file', { hasText: name })).toBeVisible();
});

test('로그인 전 예시 화면: 모든 탭에 진한 예시 띠, 실제 데이터와 섞이지 않고, 로그인하면 내 화면', async ({ page, request }) => {
  // 실제(로그인) 쪽에만 있는 업무를 하나 만든다.
  const only = `실제에만 있는 업무 ${uniq()}`;
  await login(page, '#/today');
  const res = await page.evaluate(async (title) => (await fetch('/api/tasks', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: 'k-' + Math.random().toString(36).slice(2, 12), title, area: '회사' }) })).status, only);
  expect(res).toBe(201);
  await page.evaluate(() => localStorage.setItem('awm.greeting', '내이름'));
  await page.reload();
  await expect(page.getByRole('heading', { name: '내이름님, 오늘 할 일' })).toBeVisible();
  await page.locator('.nav a', { hasText: '더보기' }).click();
  await page.getByRole('button', { name: '로그아웃' }).click();

  const bar = page.locator('.demo-bar');
  // 로그인했을 때 정한 표시 이름은 예시 화면에 나오지 않는다(항상 '체험님').
  await page.locator('.nav a', { hasText: '오늘' }).click();
  await expect(page.getByRole('heading', { name: '체험님, 오늘 할 일' })).toBeVisible();
  for (const tab of ['오늘', '프로젝트', '업무 목록', '월간', '기록', '더보기']) {
    await page.locator('.nav a', { hasText: tab }).click();
    await expect(bar).toBeVisible();
    await expect(bar.locator('.demo-tag')).toHaveText('예시');
    await expect(bar).toBeInViewport();
  }
  // 진한 배경 + 흰 글자
  const look = await page.locator('.topbar.is-demo').evaluate((e) => [getComputedStyle(e).backgroundColor, getComputedStyle(e.querySelector('.demo-text strong')!).color]);
  expect(look).toEqual(['rgb(179, 71, 0)', 'rgb(255, 255, 255)']);
  // 예시 화면: 영역은 회사·개인만, 일반 개발 업무만
  await expect(page.locator('.area-select option')).toHaveText(['전체 영역', '회사', '개인']);
  await page.locator('.nav a', { hasText: '오늘' }).click();
  await expect(page.getByText('운영 서버 응답 지연 원인 분석').first()).toBeVisible();
  expect(await page.locator('main').innerText()).not.toMatch(/수광선|입대의|관리비|엘리베이터/);
  await page.locator('.nav a', { hasText: '프로젝트' }).click();
  await page.locator('.list-pane .row').first().click();
  await expect(page.locator('.detail-pane figure.struct, .detail-pane .detail-title').first()).toBeVisible();
  await expect(page.getByText('Notion에서 열기')).toHaveCount(0); // 가짜 데이터라 열 Notion 페이지가 없다
  await page.locator('.nav a', { hasText: '업무 목록' }).click();
  await expect(page.locator('.task-card').first()).toBeVisible();
  await expect(page.getByText(only)).toHaveCount(0);
  // 스크롤해도 띠는 위에 남는다
  await page.mouse.wheel(0, 2000);
  await expect(bar).toBeInViewport();
  await noHorizontalOverflow(page);

  // 로그인하러 가기 → 로그인하면 실제 데이터
  await bar.getByRole('button', { name: /로그인하러 가기/ }).click();
  await page.getByRole('button', { name: /개발용 로그인/ }).click();
  await expect(page.locator('.demo-bar')).toHaveCount(0);
  await page.locator('.nav a', { hasText: '업무 목록' }).click();
  await expect(page.getByText(only)).toBeVisible();
});
