import type { MessageKey } from '@/i18n'

import type { EventKey, RuleInput } from '@/types/notifications'
export type { EventKey, Target, RuleInput, Rule, Trigger, Delivery } from '@/types/notifications'

export function sourceName(source: string) {
  switch (source) {
    case 'pmo':
      return 'PMO'
    case 'external/multica':
      return 'Multica'
    case 'external/gitea':
      return 'Gitea'
    default:
      return source
  }
}
export const eventKey = (e: EventKey) => JSON.stringify([e.source, e.type])
export function eventName(e: EventKey, t: (key: MessageKey) => string) {
  const keys: Record<string, MessageKey> = {
    'document.created': 'notifications.created',
    'document.published': 'notifications.published',
    'conversation.stage_completed': 'notifications.conversation',
    'gitea.workflow_run.started': 'notifications.giteaWorkflowStarted',
    'gitea.workflow_run.completed': 'notifications.giteaWorkflowCompleted',
  }
  return keys[e.type] ? t(keys[e.type]) : e.type
}
export const blankRule = (): RuleInput => ({ name: '', enabled: true, events: [], targetIds: [] })
