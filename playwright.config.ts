import { defineConfig } from '@playwright/test';

// Runs in the locally installed Chrome (real WebGL), against the Vite dev server.
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 30_000,
  use: { channel: 'chrome', baseURL: 'http://localhost:5199', viewport: { width: 1400, height: 900 } },
  webServer: { command: 'npx vite --port 5199 --strictPort', url: 'http://localhost:5199', reuseExistingServer: true },
});
