import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  workers: 1,
  timeout: 45_000,
  use: { baseURL: process.env['URL'] ?? 'http://127.0.0.1:8973/', channel: 'chrome', viewport: { width: 1280, height: 800 } },
  ...(process.env['URL'] ? {} : { webServer: { command: 'npm run preview', url: 'http://127.0.0.1:8973/', reuseExistingServer: false } }),
});
