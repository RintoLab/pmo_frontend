import { identity, malformed, notificationRules, summary, type SummaryDTO } from './notificationRules'
import { api, apiRequest, apiResponse } from './client'
import { ApiError, parseApiError } from './errors'
import type {
  AgentNotification,
  Attempt,
  ReceiptDelivery,
  ReceiptReport,
  ReceiptStatus,
  Target,
  TestResult,
  Trigger,
} from '@/types/notifications'

const root = '/notifications'
const segment = encodeURIComponent
interface TriggerDTO extends SummaryDTO {
  deliveries: {
    delivery_id: string
    target_id: string
    channel: string
    state: string
    attempts: number
    version_id: string
    uncertain: boolean
    next_attempt_at: string | null
    reason?: string
    attempt_log: Attempt[]
  }[]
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
  ...notificationRules,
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
  async receipt(id: string, signal: AbortSignal): Promise<ReceiptReport> {
    const report = await apiRequest<unknown>(`${root}/receipts/${segment(id)}`, { signal, cache: 'no-store' })
    if (!isObject(report) || report.receipt_id !== id.toLowerCase() || typeof report.accepted_at !== 'string' ||
      !validStatus(report.processing) || !Array.isArray(report.deliveries) || !report.deliveries.every(validDelivery))
      throw new ApiError({ status: 200, code: 'invalid_receipt', message: 'Invalid receipt report' })
    const evidence = identity(report)
    const event = acceptedEvent(report.accepted_event)
    return {
      ...evidence,
      accepted_at: report.accepted_at,
      processing: report.processing,
      deliveries: report.deliveries,
      accepted_event: evidence.source === 'external/multica' && evidence.type === 'agent.notification' &&
        event?.event_id === evidence.event_id && evidence.original_event_id === evidence.event_id ? event : null,
    }
  },
  async history(id: string, signal: AbortSignal, offset = 0): Promise<Trigger[]> {
    const { triggers } = await api.get<{ triggers: TriggerDTO[] }>(
      `${root}/rules/${segment(id)}/history?offset=${offset}`,
      signal,
    )
    if (!Array.isArray(triggers) || triggers.some(h => h.rule_id !== id || !Array.isArray(h.deliveries) ||
      !h.deliveries.every(validDelivery))) throw malformed('invalid_history')
    return triggers.map((h) => ({
      ...summary(h),
      id: h.instance_id,
      deliveries: h.deliveries.map((d) => ({
        id: d.delivery_id,
        targetId: d.target_id,
        versionId: d.version_id,
        uncertain: d.uncertain,
        nextAttemptAt: d.next_attempt_at,
        channel: d.channel,
        state: d.state,
        attempts: d.attempts,
        reason: d.reason,
        log: d.attempt_log,
      })),
    }))
  },
  async retry(ruleId: string, deliveryId: string) {
    const response = await apiResponse(`${root}/rules/${segment(ruleId)}/deliveries/${segment(deliveryId)}/retry`, { method: 'POST' })
    if (!response.ok) throw await parseApiError(response)
    const result = await response.json()
    if (response.status !== 202 || result?.delivery_id !== deliveryId || result.state !== 'pending')
      throw malformed('invalid_ack')
  },
  async registerBot(botId: string, bindingVersion: number) {
    const t = await api.post<TargetDTO>(`${root}/targets`, { channel: 'feishu', bot_id: botId })
    if (!t || typeof t.id !== 'string' || !t.id || t.channel !== 'feishu' || t.bot_id !== botId)
      throw malformed('invalid_ack')
    if (t.ready !== true || t.binding_version !== bindingVersion)
      throw new ApiError({ status: 409, code: 'stale_binding', message: 'Binding changed' })
    return t.id
  },
  async saveHook(id: string | undefined, name: string, url?: string) {
    if (id) await api.put(`${root}/targets/${segment(id)}`, { name, destination_url: url })
    else await api.post(`${root}/targets`, { channel: 'webhook', name, destination_url: url })
  },
  testHook: (id: string) => api.post<TestResult>(`${root}/targets/${segment(id)}/test`),
}
