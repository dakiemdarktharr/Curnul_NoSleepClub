import { defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:4173'

export default defineConfig({
  testDir: './e2e',
  forbidOnly: true,
  use: {
    baseURL,
    browserName: 'chromium',
    viewport: { width: 1440, height: 900 },
    locale: 'en-US',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  // Keep the session lifecycle suite on its own local process so the full
  // suite exercises production burst limits without sharing the same bucket.
  webServer: [4173, 4174, 4175, 4176, 4180].map((port) => ({
    command: `node scripts/preview.mjs ${port}`,
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: false,
  })),
})
