import { defineConfig } from '@playwright/test';

/**
 * End-to-end tests run the real backend (with embedded PostgreSQL and the local mock of Supabase Auth)
 * and the real web app, then drive a browser through them. Nothing is mocked in between.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:5173',
    trace: 'retain-on-failure',
    colorScheme: 'light',
    // Optional: use an already-installed Chromium instead of the one Playwright downloads.
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH } : {},
  },
  webServer: [
    {
      command: `mvn ${process.env.CI ? '' : '-o'} -q -f ../backend/pom.xml -Pmock-auth test-compile exec:java -Dexec.args='--tracelens.live.membership-check-seconds=3 --tracelens.retention.shorten-delay-hours=0 --tracelens.anomalies.check-every-seconds=10'`,
      url: 'http://localhost:8080/actuator/health',
      reuseExistingServer: true,
      timeout: 240_000,
    },
    {
      command: 'npx vite --host 127.0.0.1',
      url: 'http://127.0.0.1:5173',
      reuseExistingServer: true,
      timeout: 60_000,
    },
  ],
});
