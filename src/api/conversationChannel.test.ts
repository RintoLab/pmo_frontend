import { describe, expect, it } from 'vitest'
import { conversationFromUpdatedPayload } from '@/api/conversationChannel'
import type { Conversation } from '@/types/conversations'

const conversation: Conversation = {
  id: '01900000-0000-7000-8000-000000000001',
  title: '自动生成的标题',
  title_source: 'auto',
  actor_id: null,
  assistant_actor_id: null,
  pi_session_id: null,
  hot: false,
  replay_pending: false,
  inserted_at: '2026-08-07T10:00:00Z',
  updated_at: '2026-08-07T10:00:05Z',
}

describe('conversationFromUpdatedPayload', () => {
  it('reads the REST-style data envelope', () => {
    expect(conversationFromUpdatedPayload({ data: conversation })).toEqual(conversation)
  })

  it('also accepts transitional payload shapes', () => {
    expect(conversationFromUpdatedPayload({ conversation })).toEqual(conversation)
    expect(conversationFromUpdatedPayload(conversation)).toEqual(conversation)
  })

  it('ignores malformed updates', () => {
    expect(conversationFromUpdatedPayload(null)).toBeNull()
    expect(conversationFromUpdatedPayload({ data: { title: 'missing id' } })).toBeNull()
  })
})
