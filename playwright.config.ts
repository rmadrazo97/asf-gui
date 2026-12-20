// Playwright: the console server (server/main.ts, serving dist/) in front of a stub factory (e2e/serve.ts), Chromium
// only. `pnpm test:e2e` builds dist/ first. Tests are e2e/*.e2e.ts, so Vitest never collects them.
import { defineConfig, devices } from '@playwright/test'

const port = Number(process.env.E2E_PORT ?? 5299)

export default defineConfig({
  testDir: 'e2e',
  testMatch: /.*\.e2e\.ts$/,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  timeout: 15_000,
  expect: { timeout: 5_000 },
  use: { baseURL: `http://127.0.0.1:${port}`, trace: 'off', screenshot: 'only-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'node e2e/serve.ts',
    url: `http://127.0.0.1:${port}/_console.json`,
    env: { E2E_PORT: String(port) },
    reuseExistingServer: false,
    // SIGTERM, not Playwright's default SIGKILL, so e2e/serve.ts stops the console and removes its temp folder.
    gracefulShutdown: { signal: 'SIGTERM', timeout: 2_000 },
    timeout: 20_000,
    stdout: 'ignore',
    stderr: 'pipe',
  },
})
