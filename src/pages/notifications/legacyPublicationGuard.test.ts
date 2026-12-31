import { describe, expect, it, vi } from 'vitest'
import { listPublishWebhookRules } from '@/api/publishWebhooks'
import { assertLegacyPublicationRetired } from './legacyPublicationGuard'

vi.mock('@/api/publishWebhooks', () => ({ listPublishWebhookRules: vi.fn() }))

const events = [{ source: 'pmo', type: 'document.published', sourceId: null }]
const targets = [
  { id: 'queue', name: 'Ops', kind: 'persistent', ready: true },
  { id: 'hook', name: 'Ops', kind: 'webhook', ready: true },
] as const

describe('legacy publication protection', () => {
  it('checks only the actual Webhook when a persistent target has the same name', async () => {
    const read = vi.mocked(listPublishWebhookRules)
    read.mockRejectedValue(new Error('unavailable'))
    await expect(assertLegacyPublicationRetired(true, events, ['queue'], [...targets])).resolves.toBeUndefined()
    expect(read).not.toHaveBeenCalled()
    await expect(assertLegacyPublicationRetired(true, events, ['queue', 'hook'], [...targets]))
      .rejects.toMatchObject({ messageKey: 'notifications.legacyReadError' })
    expect(read).toHaveBeenCalledTimes(1)
  })
})
