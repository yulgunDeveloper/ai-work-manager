import { defineConfig, devices } from '@playwright/test';

/** Performance measurement (not part of CI): mock API with simulated Notion latency. */
export default defineConfig({
  testDir: '.',
  workers: 1,
  reporter: [['list']],
  timeout: 120_000,
  use: { baseURL: 'http://localhost:5174/', locale: 'ko-KR', timezoneId: 'Asia/Seoul', ...devices['Desktop Chrome'], viewport: { width: 1366, height: 860 } },
  webServer: [
    { command: 'npx tsx dev/mock-server.ts', cwd: '..', url: 'http://127.0.0.1:8787/__mock/count', reuseExistingServer: false, env: { NOTION_LATENCY_MS: '400' } },
    { command: 'npm -w web run dev -- --port 5174 --strictPort', cwd: '..', url: 'http://localhost:5174/', reuseExistingServer: false, env: { VITE_MOCK_AUTH: '1', VITE_BASE: process.env.PERF_BASE ?? '/' } },
  ],
});
