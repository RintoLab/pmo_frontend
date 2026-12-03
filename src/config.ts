import { parseRuntimeConfig, type RuntimeConfig } from './runtime-config.mjs'

let current: RuntimeConfig | undefined

export async function loadRuntimeConfig(fetcher = fetch): Promise<void> {
  current = undefined
  const response = await fetcher('/config.json', {
    cache: 'no-store', mode: 'same-origin', redirect: 'error', headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(10000),
  })
  if (!response.ok) throw new Error('Browser configuration unavailable')
  current = parseRuntimeConfig(await response.json())
}

export const config = {
  apiBaseUrl: '/api/v1',
  socketUrl: '/socket',
  get resourceLinkAllowedHosts() { return current?.resourceLinkAllowedHosts ?? [] },
  get sketchbookOrigin() { return current?.sketchbookOrigin },
  get apiToken() { return current?.apiToken ?? '' },
} as const
