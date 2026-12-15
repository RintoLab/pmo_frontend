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

export const selectorKey = (event: Pick<EventKey, "sourceId" | "type">) => JSON.stringify([event.sourceId, event.type])

export function validCapabilities(types: unknown): types is string[] {
  return Array.isArray(types) && types.length === externalEvents.size &&
    Array.from(externalEvents.keys()).every(type => types.includes(type))
}
