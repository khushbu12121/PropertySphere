import { defineConfig, devices } from '@playwright/test';

// E2E tests expect the full stack running with freshly seeded data (see README → "End-to-end tests").
// Set CHROME_PATH to use a system Chrome when Playwright browsers cannot be downloaded.
export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: process.env.E2E_BASE_URL || 'http://localhost:3013',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    ...devices['Desktop Chrome'],
    launchOptions: process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] } : {},
  },
});
