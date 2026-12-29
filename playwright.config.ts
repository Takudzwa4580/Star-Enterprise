import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:3311';
export default defineConfig({
  testDir: './tests/browser',
  workers: 1,
  snapshotPathTemplate: './artifacts/M00.1/baseline/{arg}{ext}',
  updateSnapshots: 'none',
  timeout: 120_000,
  use: { baseURL, actionTimeout: 15_000, browserName: 'chromium', contextOptions: { reducedMotion: 'reduce' } },
  webServer: { command: 'npm start -- --port 3311', url: baseURL, reuseExistingServer: false },
});
