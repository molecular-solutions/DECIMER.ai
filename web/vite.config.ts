/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
import { defineConfig, loadEnv } from 'vite';

// The CSP the production nginx will send. Preview serves it too, so the
// e2e tests run under the real policy. matomo.nfdi4chem.de is the visit counter (src/analytics/matomo.ts): its script,
// its tracking image and its beacon. Error reports (src/observability/sentry.ts) use the page's own origin, through the
// edge's /glitchtip/ location, so `connect-src 'self'` needs no entry for them.
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval' https://matomo.nfdi4chem.de",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://matomo.nfdi4chem.de",
  "font-src 'self' data:",
  "worker-src 'self' blob:",
  "connect-src 'self' https://matomo.nfdi4chem.de",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
].join('; ');

/**
 * The page limit the UI shows and enforces in the page picker: the API's own `MAX_PDF_PAGES`, so one variable sets
 * both. Read from the environment, else from the repository's `.env` (a local run), else the API's default of 10. The
 * server stays the authority; this only keeps the screen in step with it, so rebuild after changing it. Tests always
 * use the default.
 */
function maxPdfPages(mode: string): number {
  if (mode === 'test') return 10;
  const text = process.env.MAX_PDF_PAGES ?? loadEnv(mode, resolve(import.meta.dirname, '..'), '').MAX_PDF_PAGES ?? '10';
  const pages = Number(text);
  if (!Number.isInteger(pages) || pages < 1) {
    throw new Error(`MAX_PDF_PAGES=${text} is not a whole number of at least 1.`);
  }
  return pages;
}

export default defineConfig(({ mode }) => ({
  // Relative base: the same build can be served from / or from a sub-path.
  base: './',
  plugins: [react()],
  // Ketcher's bundle still references Node's `global`, and its `util` polyfill reads `process.env.NODE_DEBUG`
  // (the dev server has no `process`; production builds never reach it).
  define: { global: 'globalThis', 'process.env.NODE_DEBUG': 'undefined', __MAX_PDF_PAGES__: String(maxPdfPages(mode)) },
  // `npm run dev` against a local API: VITE_API=http VITE_API_PROXY=http://127.0.0.1:8000 npm run dev
  server: process.env.VITE_API_PROXY ? { proxy: { '/api': process.env.VITE_API_PROXY } } : {},
  preview: {
    headers: { 'Content-Security-Policy': CONTENT_SECURITY_POLICY },
    // e2e/matomo.spec.ts opens the built app as decimer.ai, because the counter starts only there.
    allowedHosts: ['decimer.ai'],
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}', 'scripts/*.test.ts'],
    setupFiles: ['src/test/setup.ts'],
  },
}));
