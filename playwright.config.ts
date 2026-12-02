import { defineConfig } from '@playwright/test';

// Browser tests: the real page in Chrome, served by the Vite dev server (started automatically), or by any
// running server given as E2E_URL (for example a production build: npm start, then
// E2E_URL=http://localhost:8080/ npm run e2e).
const external = process.env.E2E_URL;
const PORT = 5183;

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 180_000,
  workers: 1,
  use: {
    channel: 'chrome',
    viewport: { width: 800, height: 600 },
    deviceScaleFactor: 1,
    baseURL: external ?? `http://localhost:${PORT}/`,
    launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] },
  },
  webServer: external
    ? undefined
    : {
        command: `npx vite --port ${PORT} --strictPort`,
        url: `http://localhost:${PORT}/`,
        reuseExistingServer: true,
        timeout: 60_000,
      },
});
