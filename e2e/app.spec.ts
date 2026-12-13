import { expect, test, type Page } from '@playwright/test';

const MOCK = 'http://127.0.0.1:8787/__mock';
const uniq = () => Math.random().toString(36).slice(2, 8);

async function login(page: Page, path = '') {
  await page.goto(path);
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

test('TC-16/17 data only after login; another account is refused; logout + back leaves nothing', async ({ page }) => {
  await page.goto('');
  await expect(page.getByRole('heading', { name: '오늘의 업무' })).toBeVisible();
  await expect(page.locator('.tile')).toHaveCount(0);

  await page.getByRole('button', { name: '허용되지 않은 계정으로 시도' }).click();
  await expect(page.getByRole('alert')).toContainText('허용되지 않았습니다');
  await expect(page.locator('.tile')).toHaveCount(0);

  await page.getByRole('button', { name: /개발용 로그인/ }).click();
  await expect(page.locator('.tile').first()).toBeVisible();
  await page.locator('.nav a', { hasText: '업무' }).click();
  await expect(page.locator('.row').first()).toBeVisible();
  await page.locator('.nav a', { hasText: '더보기' }).click();
  await page.getByRole('button', { name: '로그아웃' }).click();
  await expect(page.getByRole('heading', { name: '오늘의 업무' })).toBeVisible();
  await page.goBack();
  await page.goBack();
  await expect(page.locator('.row')).toHaveCount(0);
  await expect(page.locator('.tile')).toHaveCount(0);
  expect(await page.content()).not.toContain('서버 장애 원인 보고');
});

test('TC-18 lost response then retry creates exactly one task', async ({ page, request }) => {
  const title = `연속 저장 테스트 ${uniq()}`;
  await login(page, '#/tasks/new');
  await page.getByLabel(/업무명/).fill(title);
  await page.locator('form').getByLabel(/영역/).selectOption('회사');
  let first = true;
  await page.route('**/api/tasks', async (route) => {
    if (route.request().method() === 'POST' && first) {
      first = false;
      await route.fetch();          // the server stores the task…
      return route.abort('failed'); // …but the browser never sees the answer
    }
    return route.continue();
  });
  const save = page.getByRole('button', { name: '저장', exact: true });
  await save.click();
  await expect(page.getByRole('alert')).toContainText('네트워크');
  await save.click();
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  const { count } = await (await request.get(`${MOCK}/count?title=${encodeURIComponent(title)}`)).json();
  expect(count).toBe(1);
});

test('TC-19 complete with evidence → Notion DONE, completion date, history; home count updates', async ({ page, request }) => {
  const title = `오늘 마감 ${uniq()}`;
  await login(page, '#/tasks/new');
  const today = await page.evaluate(() => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10));
  await page.getByLabel(/업무명/).fill(title);
  await page.locator('form').getByLabel(/영역/).selectOption('수광선');
  await page.getByLabel('마감일').fill(today);
  await page.getByRole('button', { name: '저장', exact: true }).click();
  await expect(page.getByRole('heading', { name: title })).toBeVisible();

  await page.locator('.nav a', { hasText: '오늘' }).click();
  await page.locator('.area-select select').selectOption('수광선');
  const dueTile = page.locator('.tile', { hasText: '오늘 마감' }).locator('.tile-n');
  await expect(dueTile).toHaveText('1');

  await page.locator('.row', { hasText: title }).first().click();
  await page.getByRole('button', { name: '완료 처리' }).click();
  await page.getByLabel(/완료 근거/).fill('모임 장소 예약 확인 메일 수신');
  await page.getByRole('button', { name: '완료로 저장' }).click();
  await expect(page.locator('.timeline')).toContainText('모임 장소 예약 확인 메일 수신');
  await page.getByRole('button', { name: '새로고침' }).click();
  await expect(page.locator('.detail-title .pill')).toHaveText('완료');

  const { pages } = await (await request.get(`${MOCK}/count?title=${encodeURIComponent(title)}`)).json();
  expect(pages[0].properties['상태'].status.name).toBe('DONE');
  expect(pages[0].properties['완료일'].date.start).toBe(today);

  await page.locator('.nav a', { hasText: '오늘' }).click();
  await expect(dueTile).toHaveText('0');
});

test('TC-15 edit conflict shows my value and the latest value, overwrites nothing', async ({ page, request }) => {
  const title = `충돌 ${uniq()}`;
  await login(page, '#/tasks/new');
  await page.getByLabel(/업무명/).fill(title);
  await page.locator('form').getByLabel(/영역/).selectOption('개인');
  await page.getByLabel('마감일').fill('2026-12-18');
  await page.getByRole('button', { name: '저장', exact: true }).click();
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  const id = page.url().split('#/tasks/')[1];
  await page.getByRole('button', { name: '수정' }).click();
  await page.getByLabel('마감일').fill('2026-12-21');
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

test('TC-21 no horizontal overflow and deep links survive a reload', async ({ page }) => {
  await login(page);
  for (const tab of ['오늘', '업무', '프로젝트', '기록', '더보기']) {
    await page.locator('.nav a', { hasText: tab }).click();
    await page.waitForLoadState('networkidle');
    await noHorizontalOverflow(page);
  }
  await page.locator('.nav a', { hasText: '업무' }).click();
  await page.locator('.row', { hasText: '서버 장애 원인 보고' }).click();
  await expect(page.getByRole('heading', { name: '서버 장애 원인 보고' })).toBeVisible();
  await noHorizontalOverflow(page);
  const url = page.url();
  await page.reload();
  expect(page.url()).toBe(url);
  await page.getByRole('button', { name: /개발용 로그인/ }).click(); // token lives only in memory
  await expect(page.getByRole('heading', { name: '서버 장애 원인 보고' })).toBeVisible();
  expect(url).not.toContain(encodeURIComponent('서버'));
});

test('TC-22 Notion 429 shows error + retry, never zero; calendar consent is separate', async ({ page, request }) => {
  await login(page);
  await expect(page.locator('.tile-n').first()).not.toHaveText('–');
  const listed = page.waitForResponse((r) => r.url().includes('/api/tasks?'));
  await page.locator('.nav a', { hasText: '업무' }).click();
  await listed;
  await expect(page.getByRole('heading', { name: '업무', level: 1 })).toBeVisible();
  await request.get(`${MOCK}/fail?method=query&status=429&times=1`);
  await page.locator('.nav a', { hasText: '오늘' }).click();
  await expect(page.getByRole('alert')).toContainText('요청 한도');
  await expect(page.locator('.tile-n').first()).toHaveText('–');
  await page.getByRole('button', { name: '다시 시도' }).click();
  await expect(page.locator('.tile-n').first()).not.toHaveText('–');
  await expect(page.getByRole('alert')).toHaveCount(0);

  await expect(page.getByRole('button', { name: '캘린더 연결' })).toBeVisible();
  await page.getByRole('button', { name: '캘린더 연결' }).click();
  await expect(page.locator('.events li')).toHaveCount(3);
});

test('TC-25 records search keeps to the selected area', async ({ page }) => {
  await login(page, '#/records/journal');
  await page.locator('.area-select select').selectOption('입대의');
  await page.getByPlaceholder('제목·요약에서 검색').fill('업무일지');
  await page.getByRole('button', { name: '검색' }).click();
  await expect(page.locator('.row')).toHaveCount(1);
  await expect(page.locator('.row')).toContainText('입대의');
  expect(page.url()).not.toContain(encodeURIComponent('업무일지'));
});
