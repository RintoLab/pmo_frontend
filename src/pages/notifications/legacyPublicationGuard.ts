import { listPublishWebhookRules } from '@/api/publishWebhooks'
import type { EventKey, Target } from '@/types/notifications'

/** UI cutover check. Does not migrate or mutate either rule store. */
export async function assertLegacyPublicationRetired(
  enabled: boolean,
  events: EventKey[],
  targetIds: string[],
  targets: Target[],
) {
  if (
    !enabled ||
    !events.some((e) => e.type === 'document.published') ||
    !targets.some((t) => t.kind === 'webhook' && targetIds.includes(t.id))
  )
    return
  let rules
  try {
    rules = await listPublishWebhookRules()
  } catch {
    throw new LegacyPublicationError('notifications.legacyReadError')
  }
  if (rules.data.some((r) => r.enabled)) throw new LegacyPublicationError('notifications.legacyBlocked')
}
export class LegacyPublicationError extends Error {
  constructor(readonly messageKey: 'notifications.legacyReadError' | 'notifications.legacyBlocked') {
    super(messageKey)
  }
}
