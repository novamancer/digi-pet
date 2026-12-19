// Automated fake-clock playtest for Digi-Pet. Run with: npm run playtest
const { defineConfig } = require('@playwright/test');
const PORT = 4173;
module.exports = defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://localhost:' + PORT,
    browserName: 'chromium',
    viewport: { width: 480, height: 1000 },
    timezoneId: 'America/New_York',
    serviceWorkers: 'block',
    trace: 'off',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'node tests/serve.js',
    url: 'http://localhost:' + PORT + '/index.html',
    reuseExistingServer: !process.env.CI,
    env: { PORT: String(PORT) },
  },
});
