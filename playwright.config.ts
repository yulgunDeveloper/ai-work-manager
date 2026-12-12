import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:5173/ai-work-manager/', locale: 'ko-KR', timezoneId: 'Asia/Seoul' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 860 } } },
    { name: 'mobile-360', use: { ...devices['Desktop Chrome'], viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true } },
  ],
  webServer: [
    { command: 'npx tsx dev/mock-server.ts', url: 'http://127.0.0.1:8787/__mock/count', reuseExistingServer: true },
    { command: 'npm -w web run dev -- --port 5173 --strictPort', url: 'http://localhost:5173/ai-work-manager/', reuseExistingServer: true, env: { VITE_MOCK_AUTH: '1' } },
  ],
});
