import type { MessageKey } from '@/i18n'

import type { EventKey, InboundSource, RuleInput } from '@/types/notifications'
export type { EventKey, InboundSource, Target, RuleInput, Rule, Trigger, Delivery } from '@/types/notifications'

export const giteaSource = 'external/gitea'

export function sourceName(source: string) {
  switch (source) {
    case 'pmo':
      return 'PMO'
    case 'external/multica':
      return 'Multica'
    case giteaSource:
      return 'Gitea'
    default:
      return source
  }
}
export const eventScopeKey = (e: EventKey) => JSON.stringify(e.sourceId ? ['instance', e.sourceId] : ['type', e.source])
export const eventKey = (e: EventKey) => JSON.stringify([eventScopeKey(e), e.type])

export function inboundSourceName(source: InboundSource, sources: InboundSource[]) {
  return sources.some((other) => other.id !== source.id && other.name === source.name)
    ? `${source.name} · ${source.id}`
    : source.name
}

export function eventScope(e: EventKey, sources: InboundSource[], t: (key: MessageKey) => string) {
  if (e.sourceId) {
    const source = sources.find((x) => x.id === e.sourceId)
    return source
      ? `${inboundSourceName(source, sources)} · ${sourceName(e.source)}`
      : `${t('notifications.sourceUnavailable')} · ${e.sourceId}`
  }
  if (e.source === giteaSource) return t('notifications.giteaLegacy')
  return sourceName(e.source)
}

export function ruleOptions(catalog: EventKey[], sources: InboundSource[], original: EventKey[]) {
  const options = [
    ...sources.flatMap(({ id, events }) => catalog.filter((e) => events.includes(e.type)).map((e) => ({ ...e, sourceId: id }))),
    ...catalog.filter((e) => e.source !== giteaSource),
  ]
  const keys = new Set(options.map(eventKey))
  // A no-longer-available selection or a saved type-level Gitea input remains visible and removable.
  return [...options, ...original.filter((e) => !keys.has(eventKey(e)))]
}
const eventNameKeys: Record<string, MessageKey> = {
  'requirement.status_changed': 'notifications.requirementStatusChanged',
  'document.created': 'notifications.created',
  'document.published': 'notifications.published',
  'agent.notification': 'notifications.agentNotification',
  'conversation.stage_completed': 'notifications.conversation',
  'gitea.workflow_run.started': 'notifications.giteaWorkflowStarted',
  'gitea.workflow_run.completed': 'notifications.giteaWorkflowCompleted',
}

export function eventNameKey(type: string) {
  return Object.hasOwn(eventNameKeys, type) ? eventNameKeys[type] : undefined
}

export function eventName(e: EventKey, t: (key: MessageKey) => string) {
  const key = eventNameKey(e.type)
  return key ? t(key) : e.type
}
// Mirror EventBus.requirement_types/0; other events (including Agent) allow either channel.
const webhookOnly = new Set([
  'requirement.status_changed', 'requirement.created', 'requirement.updated', 'requirement.archived',
])

export function needsSplitRule(events: EventKey[], targets: { kind: 'webhook' | 'bot' }[]) {
  return events.some((event) => webhookOnly.has(event.type)) && targets.some((target) => target.kind === 'bot')
}

export const blankRule = (): RuleInput => ({ name: '', enabled: true, events: [], targetIds: [] })
