import { afterEach, describe, expect, it } from 'vitest'
import { mapErrorCode, parseApiError } from '@/api/errors'
import { setActiveLocale } from '@/i18n'

afterEach(() => setActiveLocale('zh-CN'))

describe('API error messages', () => {
  it('explains a missing or unavailable proposal author', () => {
    setActiveLocale('zh-CN')
    expect(mapErrorCode('invalid_proposal_agent', 'fallback')).toContain(
      '可用的 Multica agent',
    )
  })

  it('maps case conflict, payload limit, and nested dot-path validation errors', async () => {
    setActiveLocale('zh-CN')
    expect(mapErrorCode('case_seq_conflict', 'fallback')).toContain('最新版本')
    expect(mapErrorCode('case_delete_contended', 'fallback')).toContain('回滚')
    expect(mapErrorCode('case_link_conflict', 'fallback')).toContain('冲突')
    expect(mapErrorCode('request_id_conflict', 'fallback')).toContain('请求号')
    expect(mapErrorCode('case_payload_too_large', 'fallback')).toContain('12,288')
    expect(mapErrorCode('case_self_link', 'fallback')).toContain('自身')
    expect(mapErrorCode('knowledge_archived_read_only', 'fallback')).toContain('已归档')
    expect(mapErrorCode('case_result_too_large', 'fallback')).toContain('容量上限')

    const validationResp = Response.json({
      error: 'validation_error',
      message: 'Validation failed',
      details: {
        'sources.0.version': ['must not use mutable placeholder'],
        'decided_by.people.0.label': ['must not be blank'],
        'decided_by.basis.source_index': ['out of range'],
      },
    }, { status: 422 })
    const err = await parseApiError(validationResp)
    expect(err.fieldErrors).toEqual({
      'sources.0.version': ['must not use mutable placeholder'],
      'decided_by.people.0.label': ['must not be blank'],
      'decided_by.basis.source_index': ['out of range'],
    })
    expect(err.summary).toContain('来源 / #1 / 来源版本')
    expect(err.summary).toContain('决策归属 / 决策人 / #1 / 称谓')
    expect(err.summary).toContain('决策归属 / 决策依据 / 来源序号')

    const tooLargeResp = Response.json({
      error: 'case_payload_too_large',
      message: 'Payload too large',
      details: { required_bytes: 12300, max_bytes: 12288 },
    }, { status: 422 })
    const tooLarge = await parseApiError(tooLargeResp)
    expect(tooLarge.code).toBe('case_payload_too_large')
    expect(tooLarge.fieldErrors).toEqual({})
    expect(tooLarge.details).toEqual({ required_bytes: 12300, max_bytes: 12288 })
  })
})
