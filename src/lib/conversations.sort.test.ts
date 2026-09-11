import { describe, expect, it } from 'vitest'
import { groupConversationsByDate, sortConversations } from '@/lib/conversations'
import type { ConversationUiStatus } from '@/types/conversations'

type Item = {
  id: string
  status: ConversationUiStatus
  updated_at: string
}

describe('groupConversationsByDate', () => {
  it('groups by local calendar date while preserving backend order', () => {
    const items: Item[] = [
      { id: 'today-cold', status: 'cold', updated_at: '2026-03-19T10:00:00' },
      { id: 'today-waiting', status: 'waiting', updated_at: '2026-03-19T09:00:00' },
      { id: 'yesterday', status: 'waiting', updated_at: '2026-03-18T23:00:00' },
    ]

    const groups = groupConversationsByDate(items)

    expect(groups.map((group) => group.key)).toEqual(['2026-03-19', '2026-03-18'])
    expect(groups[0]?.items.map((item) => item.id)).toEqual([
      'today-cold',
      'today-waiting',
    ])
    expect(groups[1]?.items.map((item) => item.id)).toEqual(['yesterday'])
  })

  it('puts invalid timestamps in a final fallback group', () => {
    const groups = groupConversationsByDate([
      { id: 'valid', status: 'idle', updated_at: '2026-03-19T10:00:00' },
      { id: 'invalid', status: 'idle', updated_at: 'not-a-date' },
    ])

    expect(groups.map((group) => group.key)).toEqual(['2026-03-19', 'unknown'])
  })
})

describe('sortConversations', () => {
  it('preserves internal state priority even when states share the same display', () => {
    const items: Item[] = [
      { id: 'older-idle', status: 'idle', updated_at: '2026-03-19T10:00:00' },
      { id: 'cold', status: 'cold', updated_at: '2026-03-19T12:00:00' },
      { id: 'running', status: 'running', updated_at: '2026-03-19T09:00:00' },
      { id: 'newer-idle', status: 'idle', updated_at: '2026-03-19T11:00:00' },
      { id: 'unread', status: 'unread', updated_at: '2026-03-19T07:00:00' },
      { id: 'waiting', status: 'waiting', updated_at: '2026-03-19T08:00:00' },
    ]

    expect(sortConversations(items).map((item) => item.id)).toEqual([
      'waiting',
      'unread',
      'running',
      'newer-idle',
      'older-idle',
      'cold',
    ])
    expect(items[0]?.id).toBe('older-idle')
  })
})
