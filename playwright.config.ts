import { defineConfig } from '@playwright/test';

// Runs in a real browser (with WebGL) against the Vite dev server.
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 30_000,
  // locally the installed Chrome; in CI the browser Playwright installs
  use: { ...(process.env.CI ? {} : { channel: 'chrome' }), baseURL: 'http://localhost:5199', viewport: { width: 1400, height: 900 } },
  webServer: { command: 'npx vite --port 5199 --strictPort', url: 'http://localhost:5199', reuseExistingServer: true },
});
