import { api, apiRequest, apiResponse } from './client'
import { ApiError, parseApiError } from './errors'
import { isSelection, writableSelection, protocol, selectorKey, uuid, validCapabilities } from '@/lib/notificationSelection'
import type { EventIdentity, EventKey, InboundSource, Rule, RuleInput, Selection, TriggerSummary } from '@/types/notifications'

const root = '/notifications'
export interface SummaryDTO extends EventIdentity {
  rule_id: string
  instance_id: string
  triggered_at: string
  state: 'succeeded' | 'partial_failure' | 'failed' | 'processing'
  succeeded: number
  total: number
}
interface KeyDTO {
  source_id: string | null
  type: string
}
interface RuleDTO {
  id: string
  name: string
  enabled: boolean
  events: string[]
  inputs: (KeyDTO & { source: string })[]
  retired_inputs: KeyDTO[]
  target_ids: string[]
  latest?: SummaryDTO | null
}
interface SourceDTO {
  id: string
  name: string
  path: string
  url: string | null
  supported_events: string[]
}

export function malformed(code = 'unsupported_rule_format') {
  return new ApiError({ status: 200, code, message: 'Unexpected notification response' })
}

export function identity(row: { [K in keyof EventIdentity]?: unknown }): EventIdentity {
  const { receipt_id, inbound_webhook_id, inbound_webhook_name, source, type, event_id, original_event_id } = row
  if (typeof receipt_id !== 'string' || !uuid.test(receipt_id) || typeof source !== 'string' || !source ||
      typeof type !== 'string' || !type || typeof event_id !== 'string' ||
      !(inbound_webhook_id === null || (typeof inbound_webhook_id === 'string' && uuid.test(inbound_webhook_id))) ||
      !(inbound_webhook_name === null || typeof inbound_webhook_name === 'string') ||
      !(original_event_id === null || typeof original_event_id === 'string')) throw malformed('invalid_event_identity')
  return { receipt_id, inbound_webhook_id, inbound_webhook_name, source, type, event_id, original_event_id }
}

export const summary = (row: SummaryDTO): TriggerSummary => ({
  identity: identity(row),
  at: row.triggered_at,
  succeeded: row.succeeded,
  total: row.total,
  state: row.state === 'partial_failure' ? 'partial' : row.state === 'processing' ? 'pending' : row.state,
})

const nonempty = (value: unknown): value is string => typeof value === 'string' && !!value.trim()
const validInput = (x: KeyDTO) => x && nonempty(x.type) &&
  (x.source_id === null || (nonempty(x.source_id) && uuid.test(x.source_id)))

function decodeRule(x: RuleDTO): Rule {
  if (!x || !nonempty(x.id) || !nonempty(x.name) || typeof x.enabled !== 'boolean' ||
      !Array.isArray(x.target_ids) || !x.target_ids.length || !x.target_ids.every(nonempty) ||
      new Set(x.target_ids).size !== x.target_ids.length ||
      !Array.isArray(x.inputs) || !x.inputs.length || !x.inputs.every(validInput) ||
      !Array.isArray(x.retired_inputs) || !x.retired_inputs.every(validInput) || !Array.isArray(x.events) ||
      (x.latest && x.latest.rule_id !== x.id)) throw malformed()

  const inactive = new Set(x.retired_inputs.map(i => selectorKey({ sourceId: i.source_id, type: i.type })))
  if (inactive.size !== x.retired_inputs.length) throw malformed()
  const seen = new Set<string>()
  const active: Selection[] = []
  const retired: EventKey[] = []
  for (const { source_id: sourceId, type, source } of x.inputs) {
    const event = { source, type, sourceId }
    const key = selectorKey(event)
    if (!nonempty(source) || seen.has(key)) throw malformed()
    seen.add(key)
    if (inactive.delete(key)) {
      if (type !== 'conversation.stage_completed' && !(sourceId === null && protocol(type) === source)) throw malformed()
      retired.push(event)
    } else if (isSelection(event)) active.push(event)
    else throw malformed()
  }
  const internal = active.filter(e => e.source === 'pmo')
  if (inactive.size || (!active.length && x.enabled) || x.events.length !== internal.length ||
      !internal.every(e => x.events.includes(e.type))) throw malformed()
  return { id: x.id, name: x.name, enabled: x.enabled, active, retired, targetIds: x.target_ids,
    latest: x.latest ? summary(x.latest) : undefined }
}

function receivingUrl({ id, url: value, path }: SourceDTO): string | null {
  if (typeof value !== 'string' || path !== '/webhooks/' + id || value.trim() !== value) return null
  try {
    const url = new URL(value)
    return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password &&
      url.pathname === path && !url.search && !url.hash ? value : null
  } catch {
    return null
  }
}

function decodeSource(x: SourceDTO): InboundSource {
  if (!x || !nonempty(x.id) || !uuid.test(x.id) || !nonempty(x.name)) throw malformed('invalid_source')
  return { id: x.id, name: x.name, url: receivingUrl(x),
    events: validCapabilities(x.supported_events) ? x.supported_events : null }
}

// A successful status with an unusable acknowledgment is not a rejection.
async function write(path: string, method: 'POST' | 'PUT' | 'PATCH', body: unknown) {
  const res = await apiResponse(root + path, { method, body })
  if (!res.ok) throw await parseApiError(res)
  if (res.status !== (method === 'POST' ? 201 : 200)) throw malformed('invalid_ack')
  try {
    return await res.json()
  } catch {
    throw malformed('invalid_ack')
  }
}

export function writeUncertain(error: unknown) {
  return !(error instanceof ApiError && error.status >= 400 && error.status < 500 && error.status !== 408)
}

export const notificationRules = {
  async sources(signal: AbortSignal): Promise<InboundSource[]> {
    const { inbound_webhooks: rows } = await apiRequest<{ inbound_webhooks: SourceDTO[] }>(
      root + '/inbound-webhooks', { signal, cache: 'no-store' })
    const result = rows.map(decodeSource)
    if (new Set(result.map(x => x.id)).size !== rows.length) throw malformed('invalid_source')
    return result
  },
  async createSource(name: string) {
    const created = decodeSource(await write('/inbound-webhooks', 'POST', { name }))
    if (created.name !== name || !created.url || !created.events) throw malformed('invalid_ack')
    return created
  },
  async events(signal: AbortSignal) {
    const { events } = await api.get<{ events: EventKey[] }>(root + '/events', signal)
    if (!Array.isArray(events) || events.some(e => !e || !nonempty(e.type) ||
        e.type === 'conversation.stage_completed' || !nonempty(e.source) || (protocol(e.type) && protocol(e.type) !== e.source) ||
        (!protocol(e.type) && ['external/gitea', 'external/multica'].includes(e.source))) ||
        new Set(events.map(e => e.type)).size !== events.length) throw malformed('invalid_catalog')
    return events.map(({ source, type }) => ({ source, type }))
  },
  async rules(signal: AbortSignal): Promise<Rule[]> {
    const { rules } = await api.get<{ rules: RuleDTO[] }>(root + '/rules', signal)
    if (!Array.isArray(rules)) throw malformed()
    const result = rules.map(decodeRule)
    if (new Set(result.map(r => r.id)).size !== result.length) throw malformed()
    return result
  },
  async save(id: string | undefined, input: RuleInput) {
    if (!input.name.trim() || !input.events.length || !input.events.every(writableSelection) ||
        !input.targetIds.length || input.targetIds.some(t => !t || t.startsWith('binding:'))) {
      throw new ApiError({ status: 422, code: 'invalid_fields', message: 'Incomplete rule' })
    }
    const body = {
      name: input.name,
      enabled: input.enabled,
      inputs: input.events.map(e => ({ source_id: e.sourceId, type: e.type })),
      target_ids: input.targetIds,
    }
    const saved = decodeRule(await write(id ? '/rules/' + encodeURIComponent(id) : '/rules', id ? 'PUT' : 'POST', body))
    if ((id && saved.id !== id) || saved.enabled !== input.enabled || saved.name !== input.name ||
        saved.retired.length || saved.active.length !== input.events.length ||
        !saved.active.every(e => input.events.some(i => selectorKey(i) === selectorKey(e))) ||
        saved.targetIds.length !== input.targetIds.length || !saved.targetIds.every(t => input.targetIds.includes(t)))
      throw malformed('invalid_ack')
    return saved
  },
  async toggle(rule: Rule) {
    const response = await write('/rules/' + encodeURIComponent(rule.id), 'PATCH', { enabled: !rule.enabled })
    if (response?.id !== rule.id || response.enabled !== !rule.enabled) throw malformed('invalid_ack')
  },
}
