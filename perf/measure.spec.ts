import { test, type Page } from '@playwright/test';
import { writeFileSync } from 'node:fs';

/**
 * Measures time-to-content and API/Notion call counts for a fixed navigation script.
 * Run: npx playwright test -c perf  (writes perf/result-<label>.json)
 */
const label = process.env.PERF_LABEL ?? 'run';
const calls = async (page: Page) => (await (await page.request.get('http://127.0.0.1:8787/__mock/calls')).json()).notionCalls as number;

async function ready(page: Page) {
  // Content is visible: no skeleton placeholders and at least one row or tile with a number.
  await page.waitForFunction(() => {
    if (document.querySelector('[aria-busy="true"]')) return false;
    // The calendar tile stays '–' while Calendar is not connected; it is not task data.
    const tiles = [...document.querySelectorAll('.tile')].filter((t) => !t.textContent?.includes('오늘 일정')).map((t) => t.querySelector('.tile-n')?.textContent);
    if (tiles.length) return tiles.every((t) => t && t !== '–');
    return !!document.querySelector('main .row, main .empty');
  }, undefined, { timeout: 60_000, polling: 10 });
}

test('navigation timings', async ({ page }) => {
  let api = 0;
  page.on('request', (r) => { if (r.url().includes('/api/')) api++; });
  await page.goto('');
  await page.getByRole('button', { name: /개발용 로그인/ }).click();
  const steps: { step: string; ms: number; api: number; notion: number }[] = [];
  const measure = async (step: string, act: () => Promise<unknown>) => {
    const a0 = api, n0 = await calls(page), t0 = Date.now();
    await act();
    await ready(page);
    const ms = Date.now() - t0;
    await page.waitForTimeout(1500); // let background revalidation finish before counting
    steps.push({ step, ms, api: api - a0, notion: (await calls(page)) - n0 });
  };
  const nav = (hash: string) => () => page.evaluate((h) => { location.hash = h; }, hash);
  await measure('1. 최초 오늘 화면', async () => {});
  await measure('2. 업무 탭', nav('#/tasks'));
  await measure('3. 프로젝트 (더보기)', nav('#/projects'));
  await measure('4. 기록 탭', nav('#/records/journal'));
  await measure('5. 오늘 재진입', nav('#/today'));
  await measure('6. 업무 재진입', nav('#/tasks'));
  await measure('7. 프로젝트 재진입', nav('#/projects'));
  await measure('8. 새로고침 (로그인 유지)', async () => { await page.reload(); });
  const total = steps.reduce((s, x) => ({ api: s.api + x.api, notion: s.notion + x.notion }), { api: 0, notion: 0 });
  console.table(steps);
  console.log('TOTAL', total);
  writeFileSync(`perf/result-${label}.json`, JSON.stringify({ label, steps, total }, null, 2));
});
