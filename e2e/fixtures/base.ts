import crypto from 'node:crypto'
import { test as base, expect } from '@playwright/test'
import { WorkbenchPage } from '../pages/workbench.ts'

export type ObservedIssue = {
  kind: 'pageerror' | 'console.error' | 'http5xx'
  url: string
  detail: string
}

export type IssueMatcher = RegExp | ((issue: ObservedIssue) => boolean)

export type ErrorObserver = {
  /**
   * Register an expected browser console/network error pattern for explicit negative/boundary scenarios
   * (e.g. verifying a 403/422 rejection without triggering false-positive console failure).
   */
  allowExpectedIssue: (matcher: IssueMatcher) => void
}

export type SeedApi = {
  createRequirement: (input: { title: string; description?: string; priority?: 1 | 2 | 3 | 4 }) => Promise<{ id: string; title: string }>
  createNativeDocument: (input: { title: string; markdown: string }) => Promise<{ id: string }>
  createDraftBook: (input: { title: string; description?: string }) => Promise<{ id: string; title: string }>
}

type PmoFixtures = {
  runPrefix: string
  errorObserver: ErrorObserver
  seedApi: SeedApi
  workbench: WorkbenchPage
}

async function resolveApiToken(baseURL: string): Promise<string> {
  const fromEnv = process.env.E2E_API_TOKEN?.trim()
  if (fromEnv) return fromEnv
  const res = await fetch(new URL('/config.json', baseURL), {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
  })
  if (!res.ok) {
    throw new Error(`Failed to fetch /config.json for seedApi: HTTP ${res.status}`)
  }
  const body = (await res.json()) as { apiToken?: string }
  if (!body.apiToken) {
    throw new Error('Missing apiToken in /config.json')
  }
  return body.apiToken
}

export const test = base.extend<PmoFixtures>({
  runPrefix: async ({}, use) => {
    const now = new Date()
    const mmdd = `${String(now.getUTCMonth() + 1).padStart(2, '0')}${String(now.getUTCDate()).padStart(2, '0')}`
    const suffix = crypto.randomBytes(3).toString('hex')
    await use(`QA-${mmdd}-${suffix}`)
  },

  errorObserver: [
    async ({ page }, use) => {
      const issues: ObservedIssue[] = []
      const allowed: IssueMatcher[] = []

      const isAllowed = (issue: ObservedIssue) =>
        allowed.some((matcher) => (matcher instanceof RegExp ? matcher.test(issue.detail) || matcher.test(issue.url) : matcher(issue)))

      page.on('pageerror', (err) => {
        issues.push({
          kind: 'pageerror',
          url: page.url(),
          detail: err.stack || err.message || String(err),
        })
      })

      page.on('console', (msg) => {
        if (msg.type() !== 'error') return
        issues.push({
          kind: 'console.error',
          url: page.url(),
          detail: msg.text(),
        })
      })

      page.on('response', (res) => {
        if (res.status() < 500) return
        issues.push({
          kind: 'http5xx',
          url: res.url(),
          detail: `${res.request().method()} ${res.url()} -> HTTP ${res.status()}`,
        })
      })

      await use({
        allowExpectedIssue(matcher: IssueMatcher) {
          allowed.push(matcher)
        },
      })

      const unexpected = issues.filter((issue) => !isAllowed(issue))
      expect(
        unexpected,
        unexpected.length
          ? `检测到非预期的页面/控制台/服务端 5xx 异常:\n${unexpected.map((i) => `  - [${i.kind}] ${i.detail} (at ${i.url})`).join('\n')}`
          : undefined,
      ).toEqual([])
    },
    { auto: true },
  ],

  seedApi: async ({ baseURL }, use) => {
    if (!baseURL) throw new Error('Playwright baseURL is required')
    let locked = false
    let cachedToken: string | null = null

    const request = async <T>(path: string, payload: unknown): Promise<T> => {
      if (locked) {
        throw new Error('进入真实浏览器入口后已锁定 seedApi：禁止在交互中途通过后台接口代劳用户操作。')
      }
      if (!cachedToken) cachedToken = await resolveApiToken(baseURL)
      const res = await fetch(new URL(`/api/v1${path}`, baseURL), {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cachedToken}`,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(10_000),
      })
      const text = await res.text()
      if (!res.ok) {
        throw new Error(`Seed POST /api/v1${path} failed with HTTP ${res.status}: ${text.slice(0, 300)}`)
      }
      return (JSON.parse(text) as { data: T }).data
    }

    const api: SeedApi & { _lock: () => void } = {
      _lock() {
        locked = true
      },
      async createRequirement({ title, description = '', priority = 3 }) {
        return await request<{ id: string; title: string }>('/requirements', { title, description, priority })
      },
      async createNativeDocument({ title, markdown }) {
        return await request<{ id: string }>('/documents', { title, markdown, scope: 'native' })
      },
      async createDraftBook({ title, description = '' }) {
        return await request<{ id: string; title: string }>('/worksets', { title, description })
      },
    }

    await use(api)
  },

  workbench: async ({ page, seedApi }, use) => {
    const lockSeed = () => {
      ;(seedApi as SeedApi & { _lock?: () => void })._lock?.()
    }
    await use(new WorkbenchPage(page, lockSeed))
  },
})

export { expect }
