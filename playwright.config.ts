import { defineConfig, devices } from '@playwright/test'

/**
 * Playwright E2E config for Les Lesan.
 *
 * Local: `npm run dev` (fast feedback). CI: build once in the workflow,
 * then start the production server here so tests hit the same artifact
 * that ships. Artifacts land outside the repo tree under output/playwright.
 */
const isCI = process.env.CI === 'true'
const PORT = Number(process.env.PORT ?? 3000)
const baseURL = process.env.E2E_BASE_URL ?? `http://localhost:${PORT}`

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: '**/*.spec.ts',
  fullyParallel: false,
  workers: 1,
  retries: isCI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  forbidOnly: isCI,
  reporter: isCI ? [['list'], ['html', { open: 'never' }]] : [['list']],
  outputDir: 'output/playwright/test-results',
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    // CI builds in the workflow step; local always runs the dev server.
    command: isCI ? 'npm run start' : 'npm run dev',
    url: `${baseURL}/api/health`,
    reuseExistingServer: !isCI,
    timeout: 180_000,
    env: {
      PORT: String(PORT),
      NODE_ENV: isCI ? 'production' : 'development',
    },
  },
})
