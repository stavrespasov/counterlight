import { defineConfig, devices } from '@playwright/test';

const chromiumPath = process.env.COUNTERLIGHT_CHROMIUM;

export default defineConfig({
  testDir: './tests',
  timeout: 55_000,
  expect: { timeout: 22_000 },
  workers: 2,
  use: { baseURL: 'http://127.0.0.1:4173', trace: 'retain-on-failure' },
  projects: [
    { name: 'Chromium', use: { ...devices['Desktop Chrome'], launchOptions: { executablePath: chromiumPath } } },
    { name: 'Firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'WebKit', use: { ...devices['Desktop Safari'] } },
  ],
  webServer: {
    command: 'node ../scripts/serve-web.mjs 4173',
    url: 'http://127.0.0.1:4173/counterlight/',
    reuseExistingServer: !process.env.CI,
  },
});
