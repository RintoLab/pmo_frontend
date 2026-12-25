import type { EventKey, Selection } from '@/types/notifications'

export const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i

export const externalEvents = new Map([
  ['gitea.workflow_run.started', 'external/gitea'],
  ['gitea.workflow_run.completed', 'external/gitea'],
  ['agent.notification', 'external/multica'],
] as const)

export function protocol(type: string) {
  for (const [key, source] of externalEvents) if (type === key) return source
}

export function isSelection(event: EventKey): event is Selection {
  if (event.type === 'conversation.stage_completed' || !event.type) return false
  const required = protocol(event.type)
  return required
    ? event.source === required && !!event.sourceId && uuid.test(event.sourceId)
    : event.source === 'pmo' && event.sourceId === null
}

const storedPmoTypes = new Set([
  'fact.created',
  'habit.created',
  'skill.created',
  'skill.updated',
  'skill.source_review_needed',
])

// These stored PMO inputs still route pending work and support parent
// toggles, but are deliberately absent from the current write catalog.
export function storedPmoInput(e: EventKey) {
  return e.source === 'pmo' && e.sourceId === null && storedPmoTypes.has(e.type)
}

export function writableSelection(e: EventKey): e is Selection {
  return isSelection(e) && !storedPmoInput(e)
}

export const selectorKey = (event: Pick<EventKey, "sourceId" | "type">) => JSON.stringify([event.sourceId, event.type])

export function validCapabilities(types: unknown): types is string[] {
  return Array.isArray(types) && types.length === externalEvents.size &&
    Array.from(externalEvents.keys()).every(type => types.includes(type))
}
