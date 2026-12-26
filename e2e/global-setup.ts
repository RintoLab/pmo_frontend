import type { FullConfig } from '@playwright/test'

type RuntimeConfigPayload = {
  apiToken?: string
  resourceLinkAllowedHosts?: string[]
  sketchbookOrigin?: string
}

export default async function globalSetup(config: FullConfig): Promise<void> {
  const rawEnv = process.env.E2E_BASE_URL?.trim()
  if (!rawEnv) {
    throw new Error(
      '[PMO QA Precheck] Missing E2E_BASE_URL. Point E2E_BASE_URL to the target PMO Sandbox Web origin (e.g. https://rinto-xx-web.sandbox.kenton.wang).',
    )
  }

  const baseURL = config.projects[0]?.use?.baseURL
  if (!baseURL || typeof baseURL !== 'string') {
    throw new Error('[PMO QA Precheck] Playwright baseURL is not configured.')
  }

  // 1. Warm up root entry (prevents cold-start Vite dependency optimization reload races on pnpm dev Sandboxes).
  const rootRes = await fetch(new URL('/', baseURL), {
    headers: { Accept: 'text/html' },
    signal: AbortSignal.timeout(15_000),
  })
  if (!rootRes.ok) {
    throw new Error(`[PMO QA Precheck] GET ${baseURL}/ returned HTTP ${rootRes.status}. Verify Sandbox Web container is healthy.`)
  }
  await rootRes.text()

  // 2. Verify /config.json contract and extract paired API token if present.
  const cfgRes = await fetch(new URL('/config.json', baseURL), {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
  })
  if (!cfgRes.ok) {
    throw new Error(`[PMO QA Precheck] GET ${baseURL}/config.json returned HTTP ${cfgRes.status}.`)
  }
  const runtimeCfg = (await cfgRes.json()) as RuntimeConfigPayload
  const token = process.env.E2E_API_TOKEN?.trim() || runtimeCfg.apiToken?.trim() || ''
  if (!token) {
    throw new Error(
      `[PMO QA Precheck] ${baseURL}/config.json has empty apiToken (and E2E_API_TOKEN is unset). Ensure frontend API_TOKEN is paired with backend RINTO_TOKEN.`,
    )
  }

  // 3. Fast-check backend pairing & human actor initialization so misconfigured Sandboxes fail in <1s with actionable diagnostics.
  const actorRes = await fetch(new URL('/api/v1/actors/me', baseURL), {
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
    signal: AbortSignal.timeout(10_000),
  })
  if (!actorRes.ok) {
    const detail = (await actorRes.text()).slice(0, 300)
    throw new Error(
      `[PMO QA Precheck] GET ${baseURL}/api/v1/actors/me returned HTTP ${actorRes.status} (${detail}). Verify API_TOKEN == RINTO_TOKEN and 'mix rinto.actors.setup_human' has been executed.`,
    )
  }
}
