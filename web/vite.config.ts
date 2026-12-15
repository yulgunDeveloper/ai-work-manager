import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Served from the Worker origin root (same-origin API). Hash routing keeps deep links refreshable.
export default defineConfig({
  base: process.env.VITE_BASE ?? '/',
  plugins: [react()],
  build: { outDir: 'dist', sourcemap: false },
  server: { proxy: { '/api': 'http://127.0.0.1:8787' } },
  preview: { proxy: { '/api': 'http://127.0.0.1:8787' } },
});
