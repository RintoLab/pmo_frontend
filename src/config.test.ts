import { describe, expect, it, vi } from 'vitest'
import { config, loadRuntimeConfig } from './config'
import { configFromEnv, parseRuntimeConfig } from './runtime-config.mjs'

describe('public config contract', () => {
  it('defaults to no external hosts and no credential, even with backend env present', () => {
    expect(configFromEnv({ RINTO_TOKEN: 'sentinel', SOME_SECRET: 'sentinel' })).toEqual({
      resourceLinkAllowedHosts: [], apiToken: '',
    })
  })

  it('reads the optional preview origin only from the explicit public setting', async () => {
    const data = configFromEnv({ SKETCHBOOK_PREVIEW_ORIGIN: 'https://sketch.example.net', PMO_ORIGIN: 'private', RINTO_TOKEN: 'private' })
    expect(data).toEqual({ sketchbookOrigin: 'https://sketch.example.net', resourceLinkAllowedHosts: [], apiToken: '' })
    await loadRuntimeConfig(async () => Response.json(data))
    expect(config.sketchbookOrigin).toBe('https://sketch.example.net')
    await loadRuntimeConfig(async () => Response.json({ resourceLinkAllowedHosts: [] }))
    expect(config.sketchbookOrigin).toBeUndefined()
  })

  it('normalizes and deduplicates exact hosts; keeps the existing frontend credential as data', () => {
    const apiToken = 'public-fixture-"<>'
    expect(configFromEnv({ RESOURCE_LINK_ALLOWED_HOSTS: ' A.test, ,a.test.,localhost,[::1],127.0.0.1 ', API_TOKEN: apiToken }))
      .toEqual({ resourceLinkAllowedHosts: ['a.test', 'localhost', '[::1]', '127.0.0.1'], apiToken })
  })

  it.each(['*.test', 'x:42', 'https://x', 'user@x', 'x/y', 'bad..name', '-bad', '1.2.3.999', '[:::]', 'a'.repeat(64)])(
    'rejects the entire list on an invalid entry: %s', host => {
      expect(() => configFromEnv({ RESOURCE_LINK_ALLOWED_HOSTS: 'ok.test,' + host })).toThrow()
    },
  )

  it.each([null, [], {}, { resourceLinkAllowedHosts: [42] }, { resourceLinkAllowedHosts: [], apiToken: null },
    { resourceLinkAllowedHosts: [], apiToken: 'x\ny' }, { resourceLinkAllowedHosts: [], apiBaseUrl: 'https://elsewhere.test' }])(
    'rejects malformed documents without trusting endpoint overrides', data => {
      expect(() => parseRuntimeConfig(data)).toThrow()
    },
  )

  it.each([
    async () => new Response(null, { status: 404 }),
    async () => new Response('<!doctype html>'),
    async () => Response.json({ resourceLinkAllowedHosts: ['*'] }),
    async () => { throw new TypeError('network error') },
  ])('never reuses the previous config on a failed load', async failure => {
    const fetcher = vi.fn(async () => Response.json({ resourceLinkAllowedHosts: ['one.test'], apiToken: 'fixture' }))
    await loadRuntimeConfig(fetcher)
    expect(fetcher).toHaveBeenCalledWith('/config.json', expect.objectContaining({ cache: 'no-store', mode: 'same-origin', redirect: 'error' }))
    await expect(loadRuntimeConfig(failure)).rejects.toThrow()
    expect(config.resourceLinkAllowedHosts).toEqual([])
    expect(config.apiToken).toBe('')
  })
})
