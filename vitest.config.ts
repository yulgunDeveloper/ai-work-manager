import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { onConsoleLog: () => false, include: ['shared/test/**/*.test.ts', 'worker/test/**/*.test.ts'] } });
