import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end regression tests. They run against the real dev backend
 * (http://localhost:8000, override with E2E_API_URL) and create their own accounts and data.
 *
 *   npm run e2e                      # all projects
 *   npm run e2e -- --project=mobile-chromium
 *   npm run e2e:desktop              # desktop-chromium + the @cross flows in Firefox and WebKit
 *
 * A dev server is started on E2E_PORT (default 5181) unless one is already listening there;
 * set E2E_BASE_URL to test another deployment.
 */
const PORT = Number(process.env.E2E_PORT ?? 5181);
const baseURL = process.env.E2E_BASE_URL ?? `http://localhost:${PORT}`;

// Same viewport, touch and user agent for both engines (iPhone 13 portrait).
const { defaultBrowserType: _engine, ...iPhone } = devices['iPhone 13'];
void _engine;

export default defineConfig({
  testDir: './e2e',
  timeout: 45_000,
  expect: { timeout: 8_000 },
  fullyParallel: true,
  workers: 3,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL,
    locale: 'en-US',
    timezoneId: 'Asia/Almaty',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'mobile-chromium',
      outputDir: './test-results-mobile',
      testMatch: /mobile\/.*\.spec\.ts/,
      use: { ...iPhone, browserName: 'chromium' },
    },
    {
      name: 'mobile-webkit',
      outputDir: './test-results-mobile',
      testMatch: /mobile\/.*\.spec\.ts/,
      use: { ...iPhone, browserName: 'webkit' },
    },
    // Desktop: everything in Chromium, the flows tagged @cross also in Firefox and WebKit (NFR-25).
    // Own output folder: a phone run started at the same time would wipe shared artifacts.
    {
      name: 'desktop-chromium',
      outputDir: './test-results-desktop',
      testMatch: /desktop\/.*\.spec\.ts/,
      use: { browserName: 'chromium', viewport: { width: 1280, height: 720 } },
    },
    {
      name: 'desktop-firefox',
      outputDir: './test-results-desktop',
      testMatch: /desktop\/.*\.spec\.ts/,
      grep: /@cross/,
      use: { browserName: 'firefox', viewport: { width: 1280, height: 720 } },
    },
    {
      name: 'desktop-webkit',
      outputDir: './test-results-desktop',
      testMatch: /desktop\/.*\.spec\.ts/,
      grep: /@cross/,
      use: { browserName: 'webkit', viewport: { width: 1280, height: 720 } },
    },
  ],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: `npx vite --port ${PORT} --strictPort`,
        url: baseURL,
        env: { PORT: String(PORT), VITE_API_URL: '/api/v1' },
        reuseExistingServer: true,
        timeout: 60_000,
      },
});
