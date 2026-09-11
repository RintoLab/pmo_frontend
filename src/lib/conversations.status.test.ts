import { describe, expect, it } from 'vitest'
import { conversationDisplayStatus, toListItem } from '@/lib/conversations'
import type { Conversation } from '@/types/conversations'

function conversation(hot: boolean): Conversation {
  return {
    id: 'conversation-1',
    title: 'Topic',
    actor_id: null,
    assistant_actor_id: null,
    pi_session_id: null,
    hot,
    inserted_at: '2026-09-11T08:00:00Z',
    updated_at: '2026-09-11T08:00:00Z',
  }
}

describe('conversation state and presentation', () => {
  it('retains the idle/cold distinction while presenting both as ready', () => {
    const idle = toListItem(conversation(true))
    const cold = toListItem(conversation(false))

    expect(idle.status).toBe('idle')
    expect(cold.status).toBe('cold')
    expect(conversationDisplayStatus(idle.status)).toBe('ready')
    expect(conversationDisplayStatus(cold.status)).toBe('ready')
    expect(idle.status).toBe('idle')
    expect(cold.status).toBe('cold')
  })

  it('keeps the original cold-state priority for internal decisions', () => {
    const item = toListItem(conversation(false), {
      pendingUi: true,
      streaming: true,
    })
    expect(item.status).toBe('cold')
    expect(item.activity).toBe('waiting')
    expect(toListItem(conversation(false), { streaming: true }).activity).toBe('running')
  })

  it('preserves running and waiting states for active conversations', () => {
    const running = toListItem(conversation(true), { streaming: true })
    const waiting = toListItem(conversation(true), {
      pendingUi: true,
      streaming: true,
    })

    expect(running.status).toBe('running')
    expect(waiting.status).toBe('waiting')
    expect(conversationDisplayStatus(running.status)).toBe('running')
    expect(conversationDisplayStatus(waiting.status)).toBe('waiting')
  })

  it('presents reserved unread and detail ready states as ready', () => {
    expect(conversationDisplayStatus('unread')).toBe('ready')
    expect(conversationDisplayStatus('ready')).toBe('ready')
  })
})
