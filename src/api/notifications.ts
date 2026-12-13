import { api, apiRequest, apiResponse } from './client'
import { ApiError, parseApiError } from './errors'
import type {
  AgentNotification,
  Attempt,
  EventKey,
  InboundSource,
  ReceiptDelivery,
  ReceiptReport,
  ReceiptStatus,
  Rule,
  RuleInput,
  Target,
  TestResult,
  Trigger,
  TriggerSummary,
} from '@/types/notifications'

const root = '/notifications'
const segment = encodeURIComponent
interface SummaryDTO {
  instance_id: string
  triggered_at: string
  source: string
  type: string
  state: 'succeeded' | 'partial_failure' | 'failed' | 'processing'
  succeeded: number
  total: number
}
interface TriggerDTO extends SummaryDTO {
  deliveries: {
    delivery_id: string
    target_id: string
    channel: string
    state: string
    attempts: number
    reason?: string
    attempt_log: Attempt[]
  }[]
}
interface RuleInputDTO {
  source_id: string | null
  type: string
}
interface InboundSourceDTO {
  id: string
  name: string
  url: string | null
  supported_events: string[]
}
interface RuleDTO {
  id: string
  name: string
  enabled: boolean
  events: string[]
  inputs?: RuleInputDTO[]
  target_ids: string[]
  latest: SummaryDTO | null
}
interface TargetDTO {
  id: string
  channel: 'webhook' | 'feishu'
  name: string
  ready: boolean
  bot_id: string | null
  binding_version: number | null
  host: string | null
  last_test: TestResult | null
  rule_count: number
}
const summary = (row: SummaryDTO): TriggerSummary => ({
  at: row.triggered_at,
  succeeded: row.succeeded,
  total: row.total,
  state: row.state === 'partial_failure' ? 'partial' : row.state === 'processing' ? 'pending' : row.state,
})
const validInput = (input: RuleInputDTO) =>
  input && typeof input.type === 'string' && !!input.type &&
  (input.source_id === null || (typeof input.source_id === 'string' && !!input.source_id))

function receivingUrl(value: string | null): string | null {
  if (!value) return null
  try {
    const url = new URL(value)
    return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password
      ? value
      : null
  } catch {
    return null
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function validStatus(value: unknown): value is ReceiptStatus {
  return isObject(value) && typeof value.state === 'string' &&
    (value.reason === null || typeof value.reason === 'string') &&
    (value.next_attempt_at === null || typeof value.next_attempt_at === 'string')
}

function validDelivery(row: unknown): row is ReceiptDelivery {
  return isObject(row) && validStatus(row) &&
    (row.rule_id === null || typeof row.rule_id === 'string') &&
    typeof row.delivery_id === 'string' && typeof row.target_id === 'string' &&
    typeof row.version_id === 'string' && typeof row.channel === 'string' &&
    Number.isInteger(row.attempts) && typeof row.uncertain === 'boolean'
}

// Never display an arbitrary payload or extra report fields as the accepted event.
function acceptedEvent(value: unknown): AgentNotification | null {
  if (!isObject(value) || Object.keys(value).length !== 4 ||
    value.source !== 'multica' || value.type !== 'agent.notification' ||
    typeof value.event_id !== 'string' || !value.event_id ||
    !isObject(value.payload) || Object.keys(value.payload).length !== 1 ||
    !isObject(value.payload.card) || value.payload.card.schema !== '2.0') return null
  return { source: value.source, type: value.type, event_id: value.event_id, payload: { card: value.payload.card } }
}

const blockerKinds = ['rule_selections', 'receipts', 'deliveries', 'tests'] as const
export type DeleteBlocker = { kind: typeof blockerKinds[number]; count: number }

/** Decode only display-safe blocker counts from the RINTO-98 conflict envelope. */
export function notificationDeleteBlockers(error: ApiError): DeleteBlocker[] {
  const envelope = (error.body as {
    error?: { code?: unknown; details?: { blockers?: Record<string, unknown> } }
  } | null)?.error
  if (error.status !== 409 || envelope?.code !== 'notification_in_use') return []

  return blockerKinds.flatMap((kind) => {
    const count = envelope.details?.blockers?.[kind]
    return typeof count === 'number' && Number.isSafeInteger(count) && count > 0 ? [{ kind, count }] : []
  })
}

async function removeResource(collection: string, id: string) {
  const response = await apiResponse(`${root}/${collection}/${segment(id)}`, { method: 'DELETE' })
  if (response.status !== 204) throw await parseApiError(response)
}

export const notifications = {
  deleteRule: (id: string) => removeResource('rules', id),
  deleteSource: (id: string) => removeResource('inbound-webhooks', id),
  deleteTarget: (id: string) => removeResource('targets', id),
  async sources(signal: AbortSignal): Promise<InboundSource[]> {
    const { inbound_webhooks: rows } = await api.get<{ inbound_webhooks: InboundSourceDTO[] }>(`${root}/inbound-webhooks`, signal)
    return rows.map((x) => ({
      id: x.id,
      name: x.name,
      url: receivingUrl(x.url),
      events: x.supported_events,
    }))
  },
  async createSource(name: string) {
    await api.post(`${root}/inbound-webhooks`, { name })
  },
  async events(signal: AbortSignal) {
    return (await api.get<{ events: EventKey[] }>(`${root}/events`, signal)).events
  },
  async targets(signal: AbortSignal): Promise<Target[]> {
    const { targets } = await api.get<{ targets: TargetDTO[] }>(`${root}/targets`, signal)
    return targets.map((x) => ({
      id: x.id,
      kind: x.channel === 'feishu' ? 'bot' : 'webhook',
      name: x.name,
      ready: x.ready,
      addressHint: x.host ?? undefined,
      botId: x.bot_id ?? undefined,
      bindingVersion: x.binding_version ?? undefined,
      ruleCount: x.rule_count,
      lastTest: x.last_test,
    }))
  },
  async rules(signal: AbortSignal, catalog: EventKey[] = []): Promise<Rule[]> {
    const { rules } = await api.get<{ rules: RuleDTO[] }>(`${root}/rules`, signal)
    if (
      !Array.isArray(rules) ||
      rules.some(
        (x) =>
          !x?.id || typeof x.name !== 'string' || !Array.isArray(x.target_ids) ||
          (x.inputs === undefined
            ? !Array.isArray(x.events) || x.events.some((type) => typeof type !== 'string')
            : !Array.isArray(x.inputs) || !x.inputs.length || !x.inputs.every(validInput)),
      )
    )
      throw new ApiError({ status: 200, code: 'unsupported_rule_format', message: 'Unsupported rule format' })
    return rules.map((x) => ({
      id: x.id,
      name: x.name,
      enabled: x.enabled,
      events: (x.inputs ?? x.events.map((type) => ({ source_id: null, type }))).map(({ source_id, type }) => {
        const event = catalog.find((e) => e.type === type) ?? { source: '', type }
        return source_id ? { ...event, sourceId: source_id } : event
      }),
      targetIds: x.target_ids,
      latest: x.latest ? summary(x.latest) : undefined,
    }))
  },
  async save(id: string | undefined, input: RuleInput) {
    const body = {
      name: input.name,
      enabled: input.enabled,
      inputs: input.events.map((e) => ({ source_id: e.sourceId ?? null, type: e.type })),
      target_ids: input.targetIds,
    }
    if (id) await api.put(`${root}/rules/${segment(id)}`, body)
    else await api.post(`${root}/rules`, body)
  },
  async toggle(rule: Rule) {
    await api.patch(`${root}/rules/${segment(rule.id)}`, { enabled: !rule.enabled })
  },
  async receipt(id: string, signal: AbortSignal): Promise<ReceiptReport> {
    const report = await apiRequest<unknown>(`${root}/receipts/${segment(id)}`, { signal, cache: 'no-store' })
    if (!isObject(report) || report.receipt_id !== id.toLowerCase() || typeof report.accepted_at !== 'string' ||
      !validStatus(report.processing) || !Array.isArray(report.deliveries) || !report.deliveries.every(validDelivery))
      throw new ApiError({ status: 200, code: 'invalid_receipt', message: 'Invalid receipt report' })
    return {
      receipt_id: report.receipt_id,
      accepted_at: report.accepted_at,
      processing: report.processing,
      deliveries: report.deliveries,
      accepted_event: acceptedEvent(report.accepted_event),
    }
  },
  async history(id: string, signal: AbortSignal, offset = 0): Promise<Trigger[]> {
    const { triggers } = await api.get<{ triggers: TriggerDTO[] }>(
      `${root}/rules/${segment(id)}/history?offset=${offset}`,
      signal,
    )
    return triggers.map((h) => ({
      ...summary(h),
      id: h.instance_id,
      event: { source: h.source, type: h.type },
      deliveries: h.deliveries.map((d) => ({
        id: d.delivery_id,
        targetId: d.target_id,
        channel: d.channel,
        state: d.state,
        attempts: d.attempts,
        reason: d.reason,
        log: d.attempt_log,
      })),
    }))
  },
  async retry(ruleId: string, deliveryId: string) {
    await api.post(`${root}/rules/${segment(ruleId)}/deliveries/${segment(deliveryId)}/retry`)
  },
  async registerBot(botId: string, bindingVersion: number) {
    const t = await api.post<TargetDTO>(`${root}/targets`, { channel: 'feishu', bot_id: botId })
    if (!t.ready || t.binding_version !== bindingVersion)
      throw new ApiError({ status: 409, code: 'stale_binding', message: 'Binding changed' })
    return t.id
  },
  async saveHook(id: string | undefined, name: string, url?: string) {
    if (id) await api.put(`${root}/targets/${segment(id)}`, { name, destination_url: url })
    else await api.post(`${root}/targets`, { channel: 'webhook', name, destination_url: url })
  },
  testHook: (id: string) => api.post<TestResult>(`${root}/targets/${segment(id)}/test`),
}
