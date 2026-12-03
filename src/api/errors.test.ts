import { afterEach, describe, expect, it } from 'vitest'
import { mapErrorCode } from '@/api/errors'
import { setActiveLocale } from '@/i18n'

afterEach(() => setActiveLocale('zh-CN'))

describe('API error messages', () => {
  it('explains a missing or unavailable proposal author', () => {
    setActiveLocale('zh-CN')
    expect(mapErrorCode('invalid_proposal_agent', 'fallback')).toContain(
      '可用的 Multica agent',
    )
  })
})
