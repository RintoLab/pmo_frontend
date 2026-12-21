import type { MessageKey } from '@/i18n'

import { storedPmoInput, writableSelection, validCapabilities } from '@/lib/notificationSelection'
import type { Delivery, EventKey, InboundSource, RuleInput, Rule, Selection, Target, TargetKind } from '@/types/notifications'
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
export const eventKey = (e: EventKey) => JSON.stringify([eventScopeKey(e), e.source, e.type])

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
  return sourceName(e.source)
}

export function ruleOptions(catalog: EventKey[], sources: InboundSource[]) {
  const options: EventKey[] = [
    ...sources.flatMap(({ id, events }) => catalog.filter(e => events?.includes(e.type)).map(e => ({ ...e, sourceId: id }))),
    ...catalog.filter(e => e.source === 'pmo').map(e => ({ ...e, sourceId: null })),
  ]
  return options.filter(writableSelection)
}

// Keep a display identity for a selected scope even if it vanishes on refresh.
// Only current options can authorize a write; a name never identifies a source.
export function scopeSnapshot(source: InboundSource | undefined) {
  return source ? `${source.name} · ${source.id}` : 'PMO'
}

export function draftGroups(
  options: Selection[],
  sources: InboundSource[],
  scopes: ReadonlyMap<string, string>,
  selected: Selection[],
) {
  const groups = new Map<string, { label: string; source?: InboundSource; missing: boolean; events: Selection[] }>()
  const allowed = new Set(options.map(eventKey))
  for (const option of options) {
    const key = eventScopeKey(option)
    const group = groups.get(key)
    if (group) group.events.push(option)
    else {
      const source = sources.find(s => s.id === option.sourceId)
      groups.set(key, {
        label: source ? inboundSourceName(source, sources) : 'PMO',
        source, missing: false, events: [option],
      })
    }
  }
  for (const [key, label] of scopes) {
    if (!groups.has(key)) groups.set(key, { label, missing: true, events: [] })
  }
  const invalid = new Set<string>()
  for (const event of selected) {
    if (allowed.has(eventKey(event))) continue
    invalid.add(eventKey(event))
    groups.get(eventScopeKey(event))?.events.push(event)
  }
  return { groups, invalid }
}

export function capabilitiesKnown(catalog: EventKey[], source: InboundSource) {
  return validCapabilities(source.events) &&
    validCapabilities(catalog.filter(e => e.source === giteaSource || e.source === 'external/multica').map(e => e.type))
}

export function editable(rule: Rule, options: Selection[], targets: Target[]) {
  return rule.active.every(e => storedPmoInput(e) || options.some(o => eventKey(o) === eventKey(e))) &&
    rule.targetIds.every(id => targets.some(t => t.id === id))
}

export function draftFor(rule: Rule): RuleInput {
  return { name: rule.name, enabled: rule.enabled && !!rule.active.length, events: rule.active,
    targetIds: rule.active.length ? rule.targetIds : [] }
}

// Ignore last delivery changes; only changes to the configuration invalidate an edit.
export function ruleSnapshot(rule: Rule) {
  return JSON.stringify([rule.id, rule.name, rule.enabled, rule.active.map(eventKey).sort(),
    rule.retired.map(eventKey).sort(), [...rule.targetIds].sort()])
}

const eventNameKeys: Record<string, MessageKey> = {
  'requirement.status_changed': 'notifications.requirementStatusChanged',
  'requirement.created': 'notifications.requirementCreated',
  'requirement.updated': 'notifications.requirementUpdated',
  'requirement.archived': 'notifications.requirementArchived',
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
// Mirror EventBus.requirement_types/0. These events only exclude Feishu.
const requirementEvents = new Set([
  'requirement.status_changed', 'requirement.created', 'requirement.updated', 'requirement.archived',
])

export function needsSplitRule(events: EventKey[], targets: readonly Pick<Target, 'kind'>[]) {
  return events.some(event => requirementEvents.has(event.type)) && targets.some(target => target.kind === 'bot')
}

export const targetKindLabel: Record<TargetKind, MessageKey> = {
  bot: 'notifications.bot', webhook: 'notifications.hook', persistent: 'notifications.persistent.title',
}

// Keep legacy null names as data; the display fallback must not prefill edit forms.
export function targetDisplayName(target: Pick<Target, 'id' | 'name'>) {
  return target.name ?? target.id
}

export function deliveryChannelLabel(channel: string, t: (key: MessageKey) => string) {
  if (channel === 'feishu') return t(targetKindLabel.bot)
  if (channel === 'webhook' || channel === 'persistent') return t(targetKindLabel[channel])
  return channel // Preserve historical evidence for unknown/retired channels.
}

export function isEnqueued(channel: string, state: string, uncertain = false) {
  return channel === 'persistent' && state === 'succeeded' && !uncertain
}

export function canRetryDelivery(row: Pick<Delivery, 'channel' | 'state' | 'uncertain'>, eventType: string,
  knownTarget: Target | undefined) {
  if (row.state !== 'failed' || row.uncertain || eventType === 'conversation.stage_completed') return false
  if (row.channel === 'webhook') return true // Keep the legacy Webhook retry behavior.
  if (row.channel === 'persistent') return knownTarget?.kind === 'persistent' && knownTarget.ready
  return !!knownTarget?.ready
}

export const blankRule = (): RuleInput => ({ name: '', enabled: true, events: [], targetIds: [] })
