import { afterEach, describe, expect, it, vi } from 'vitest'
import { api } from './client'
import { notifications } from './notifications'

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
      [
        '/notifications/rules',
        { name: 'Both', enabled: true, events: events.map((e) => e.type), target_ids: ['bot-a', 'hook'] },
      ],
    ])
  })
})

describe('wire contracts', () => {
  it('replaces one rule by id, never a source/type set', async () => {
    const put = vi.spyOn(api, 'put').mockResolvedValue({})
    await notifications.save('rule-a', {
      name: 'Updated',
      enabled: false,
      events: [{ source: 'pmo', type: 'document.published' }],
      targetIds: ['target-a'],
    })
    expect(put).toHaveBeenCalledWith('/notifications/rules/rule-a', {
      name: 'Updated',
      enabled: false,
      events: ['document.published'],
      target_ids: ['target-a'],
    })
  })
  it('rejects a different bot binding registered while the editor was open', async () => {
    vi.spyOn(api, 'post').mockResolvedValue({ id: 'target', ready: true, binding_version: 2 })
    await expect(notifications.registerBot('B', 1)).rejects.toMatchObject({ code: 'stale_binding' })
  })
  it('uses the real aggregate even when latest has no deliveries', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({
      rules: [
        {
          id: 'a',
          name: 'latest',
          enabled: true,
          events: ['document.created'],
          target_ids: ['q', 'z'],
          latest: { state: 'partial_failure', succeeded: 1, total: 2, triggered_at: '2026-12-01T00:00:00Z' },
        },
      ],
    })
    expect(
      (await notifications.rules(signal, [{ source: 'pmo', type: 'document.created' }]))[0],
    ).toMatchObject({
      latest: { state: 'partial', total: 2, succeeded: 1 },
      events: [{ source: 'pmo', type: 'document.created' }],
    })
  })
})
