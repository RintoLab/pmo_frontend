import { describe, expect, it } from 'vitest'
import { getApiToken } from './apiToken'

describe('apiToken', () => {
  it('返回构建配置中的 token', () => {
    expect(typeof getApiToken()).toBe('string')
  })
})
