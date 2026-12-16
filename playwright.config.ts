import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: 'e2e',
  timeout: 45000,
  use: {
    baseURL: process.env.BASE_URL || 'http://127.0.0.1:3180',
    channel: process.env.CHROME_CHANNEL || 'chrome',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    viewport: { width: 1440, height: 940 },
  },
})
