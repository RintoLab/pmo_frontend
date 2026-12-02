import { describe, expect, it } from 'vitest'
import { loadRuntimeConfig } from '@/config'
import { getApiToken } from './apiToken'

describe('apiToken', () => {
  it('reads only the current browser config', async () => {
    await loadRuntimeConfig(async () => Response.json({ apiToken: 'test-token', resourceLinkAllowedHosts: [] }))
    expect(getApiToken()).toBe('test-token')
    await loadRuntimeConfig(async () => Response.json({ resourceLinkAllowedHosts: [] }))
    expect(getApiToken()).toBe('')
  })
})
