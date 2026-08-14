import { afterEach, describe, expect, it } from 'vitest'
import { getApiToken } from './apiToken'

const originalConfig = globalThis.__RINTO_CONFIG__

afterEach(() => {
  globalThis.__RINTO_CONFIG__ = originalConfig
})

describe('apiToken', () => {
  it('返回运行时配置中的 token', () => {
    globalThis.__RINTO_CONFIG__ = { apiToken: 'test-token' }
    expect(getApiToken()).toBe('test-token')
  })
})
