import { defineConfig, devices } from '@playwright/test';

const channel = process.env.CI ? undefined : 'chrome';

export default defineConfig({
  testDir: 'e2e',
  timeout: 40_000,
  workers: 2,
  use: { baseURL: 'http://localhost:4173' },
  webServer: { command: 'npm run build && npm start', url: 'http://localhost:4173', reuseExistingServer: true },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], channel } },
    { name: 'phone', use: { ...devices['Pixel 7'], channel } },
  ],
});
