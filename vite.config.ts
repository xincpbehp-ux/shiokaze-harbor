import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    watch: {
      // Artifacts (screenshots, docs, capture scripts) must never trigger a dev reload.
      ignored: ['**/docs/**', '**/scripts/**', '**/dist/**', '**/*.md'],
    },
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1600,
  },
});
