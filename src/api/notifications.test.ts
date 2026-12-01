import { afterEach, describe, expect, it, vi } from 'vitest'
import { api } from './client'
import { notifications } from './notifications'
import { result, type Delivery } from '@/pages/settings/notifications/model'

const signal = new AbortController().signal

afterEach(() => vi.restoreAllMocks())

describe('independent rule identities', () => {
  it('does not turn an old source/type replacement set into editable rules', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({
      rules: [{ source: 'pmo', type: 'document.created', target_id: 'A' }],
    })
    await expect(notifications.rules(signal)).rejects.toMatchObject({ code: 'unsupported_rule_format' })
  })

  it('saves both event identities and both target IDs in a single request', async () => {
    const post = vi.spyOn(api, 'post').mockResolvedValue({})
    const events = [
      { source: 'pmo', type: 'document.created' },
      { source: 'external/multica', type: 'conversation.stage_completed' },
    ]
    await notifications.save(undefined, { name: 'Both', enabled: true, events, targetIds: ['bot-a', 'hook'] })
    expect(post.mock.calls).toEqual([
      ['/notifications/rules', { name: 'Both', enabled: true, events, target_ids: ['bot-a', 'hook'] }],
    ])
  })
})

describe('trigger result presentation', () => {
  const row = (state: string): Delivery => ({
    id: 'one',
    targetId: 'bot',
    channel: 'feishu',
    attempts: 1,
    state,
  })
  it('does not treat unconfirmed delivery as a confirmed failure', () => {
    expect(result([row('unconfirmed'), row('succeeded')])).toBe('unknown')
  })
  it('distinguishes partial failure, pending retry and completion', () => {
    expect(result([row('failed'), row('succeeded')])).toBe('partial')
    expect(result([row('retrying'), row('succeeded')])).toBe('pending')
    expect(result([row('succeeded'), row('succeeded')])).toBe('succeeded')
  })
})
