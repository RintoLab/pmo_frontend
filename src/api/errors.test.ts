import { afterEach, describe, expect, it } from 'vitest'
import { mapErrorCode } from '@/api/errors'
import { setActiveLocale } from '@/i18n'

afterEach(() => setActiveLocale('zh-CN'))

describe('API error messages', () => {
  it('maps a missing deployment-created default assistant', () => {
    setActiveLocale('zh-CN')
    expect(mapErrorCode('default_assistant_missing', 'fallback')).toContain(
      '系统默认 AI 署名不存在',
    )
  })
})
