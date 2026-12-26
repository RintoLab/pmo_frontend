import path from 'node:path'
import { defineConfig } from '@playwright/test'

function resolveBaseUrl(): string {
  const raw = process.env.E2E_BASE_URL?.trim()
  if (!raw) {
    return 'http://127.0.0.1:8080'
  }
  const parsed = new URL(raw)
  if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || parsed.pathname !== '/' || parsed.search || parsed.hash) {
    throw new Error(`E2E_BASE_URL must be a pure http(s) origin without path/query/hash, received: ${raw}`)
  }
  return parsed.origin
}

const artifactsDir = process.env.PLAYWRIGHT_ARTIFACTS_DIR?.trim() || '/tmp/qa-artifacts'

export default defineConfig({
  testDir: './journeys',
  globalSetup: './global-setup.ts',
  fullyParallel: true,
  forbidOnly: true,
  retries: 0,
  workers: 3,
  timeout: 45_000,
  expect: {
    timeout: 10_000,
  },
  outputDir: path.join(artifactsDir, 'test-results'),
  reporter: [
    ['list'],
    ['html', { outputFolder: path.join(artifactsDir, 'playwright-report'), open: 'never' }],
  ],
  use: {
    baseURL: resolveBaseUrl(),
    browserName: 'chromium',
    headless: true,
    viewport: { width: 1440, height: 900 },
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    trace: 'on',
    screenshot: 'only-on-failure',
    ignoreHTTPSErrors: process.env.E2E_IGNORE_HTTPS_ERRORS === '1',
  },
})
