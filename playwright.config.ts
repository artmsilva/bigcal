import { defineConfig } from '@playwright/test';

// Each test starts its own server from the built files, so run "npm run build" first.
export default defineConfig({
  testDir: 'tests/e2e',
  // Timings mean little while other tests run, so "npm run perf" runs them alone.
  testMatch: process.env.PERF ? /speed\.perf/ : /\.spec\.ts$/,
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  timeout: 30_000,
  reporter: 'list',
  use: { viewport: { width: 1440, height: 900 }, timezoneId: 'America/New_York' },
  projects: [
    { name: 'New York' },
    // Clocks here change by 30 minutes, and the seasons are the other way round.
    { name: 'Lord Howe', testMatch: /board\.spec/, use: { timezoneId: 'Australia/Lord_Howe' } },
  ],
});
