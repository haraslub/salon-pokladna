import { defineConfig } from '@playwright/test';

const origin = 'http://127.0.0.1:8178';

export default defineConfig({
  testDir: './browser',
  workers: 2,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: origin, locale: 'cs-CZ', timezoneId: 'Europe/Prague',
    isMobile: true, hasTouch: true, screenshot: 'only-on-failure',
    actionTimeout: 5000
  },
  projects: [[320, 568], [360, 740], [412, 915]].map(([width, height]) => ({
    name: String(width), use: { viewport: { width, height } },
    testIgnore: width === 360 ? [] : ['**/lifecycle.spec.js', '**/storage.spec.js', '**/eet.spec.js']
  })),
  webServer: {
    command: 'node scripts/serve.js', env: { PORT: '8178' }, url: origin,
    reuseExistingServer: false
  }
});
