import type { MessageKey } from '@/i18n'

import type { EventKey, Delivery, RuleInput } from '@/types/notifications'
export type { EventKey, Target, RuleInput, Rule, Trigger, Delivery } from '@/types/notifications'

export const sourceName = (s: string) => (s === 'pmo' ? 'PMO' : s === 'external/multica' ? 'Multica' : s)
export const eventKey = (e: EventKey) => JSON.stringify([e.source, e.type])
export function eventName(e: EventKey, t: (key: MessageKey) => string) {
  const keys: Record<string, MessageKey> = {
    'document.created': 'notifications.created',
    'document.published': 'notifications.published',
    'conversation.stage_completed': 'notifications.conversation',
  }
  return keys[e.type] ? t(keys[e.type]) : e.type
}
export function result(deliveries: Delivery[]): 'pending' | 'unknown' | 'failed' | 'partial' | 'succeeded' {
  if (deliveries.some((d) => ['pending', 'retrying'].includes(d.state))) return 'pending'
  if (!deliveries.length || deliveries.some((d) => !['failed', 'succeeded'].includes(d.state)))
    return 'unknown'
  const successes = deliveries.filter((d) => d.state === 'succeeded').length
  return successes === deliveries.length ? 'succeeded' : successes ? 'partial' : 'failed'
}
export const blankRule = (): RuleInput => ({ name: '', enabled: true, events: [], targetIds: [] })
