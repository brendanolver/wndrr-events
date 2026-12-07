import { defineConfig, devices } from '@playwright/test';

// Smoke tests against a running dev stack (npm run db:local + npm run dev).
export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  use: { baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:5173', trace: 'retain-on-failure' },
  // Uses installed Chrome when PW_CHANNEL=chrome (no browser download needed).
  projects: [{ name: 'mobile', use: { ...devices['iPhone 13'], browserName: 'chromium', channel: process.env.PW_CHANNEL } }],
});
