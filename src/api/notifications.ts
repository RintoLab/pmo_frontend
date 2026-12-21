import { identity, malformed, notificationRules, summary, type SummaryDTO } from './notificationRules'
import { api, apiRequest, apiResponse } from './client'
import { ApiError, parseApiError } from './errors'
import { persistentChannelName } from '@/lib/persistentChannelName'
import { uuid } from '@/lib/notificationSelection'
import type {
  AgentNotification,
  Attempt,
  PersistentTarget,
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
interface BotTargetAck {
  id: string
  channel: 'feishu'
  bot_id: string
  binding_version: number
  ready: boolean
}
function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function decodePersistentTarget(value: unknown, context: 'list' | 'create'): PersistentTarget {
  const code = context === 'list' ? 'invalid_targets' : 'invalid_ack'
  if (!isObject(value) || value.channel !== 'persistent' || typeof value.id !== 'string' ||
    value.id.length !== 36 || !uuid.test(value.id) || value.version_id !== value.id ||
    typeof value.name !== 'string' || !persistentChannelName(value.name).valid ||
    persistentChannelName(value.name).name !== value.name || typeof value.enabled !== 'boolean' ||
    typeof value.ready !== 'boolean' || value.ready !== value.enabled ||
    value.bot_id !== null || value.host !== null || value.binding_version !== null || value.last_test !== null)
    throw malformed(code)
  const target: PersistentTarget = { id: value.id, name: value.name, kind: 'persistent', ready: value.ready }
  if (context === 'create' && !target.ready) throw malformed(code)
  if (context === 'list') {
    const count = value.rule_count
    if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) throw malformed(code)
    target.ruleCount = count
  }
  return target
}

function decodeListedTarget(value: unknown): Target {
  if (!isObject(value)) throw malformed('invalid_targets')
  if (value.channel === 'persistent') return decodePersistentTarget(value, 'list')
  if ((value.channel !== 'feishu' && value.channel !== 'webhook') || typeof value.id !== 'string' ||
    !value.id || (value.name !== null && typeof value.name !== 'string') || typeof value.ready !== 'boolean')
    throw malformed('invalid_targets')
  return {
    id: value.id,
    kind: value.channel === 'feishu' ? 'bot' : 'webhook',
    name: value.name,
    ready: value.ready,
    addressHint: typeof value.host === 'string' ? value.host : undefined,
    botId: typeof value.bot_id === 'string' ? value.bot_id : undefined,
    bindingVersion: typeof value.binding_version === 'number' ? value.binding_version : undefined,
    ruleCount: typeof value.rule_count === 'number' ? value.rule_count : undefined,
    lastTest: decodeTestResult(value.last_test),
  }
}

function decodeTestResult(value: unknown): TestResult | null {
  if (!isObject(value) || typeof value.at !== 'string' || typeof value.succeeded !== 'boolean') return null
  const { at, succeeded, http_status, reason } = value
  return { at, succeeded, http_status: typeof http_status === 'number' ? http_status : undefined,
    reason: typeof reason === 'string' ? reason : undefined }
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
    const body = await apiRequest<unknown>(`${root}/targets`, { signal, cache: 'no-store' })
    if (!isObject(body) || !Array.isArray(body.targets)) throw malformed('invalid_targets')
    const targets = body.targets.map(decodeListedTarget)
    if (new Set(targets.map(t => t.id)).size !== targets.length) throw malformed('invalid_targets')
    return targets
  },
  async createPersistentTarget(rawName: string): Promise<PersistentTarget> {
    const { name, valid } = persistentChannelName(rawName)
    if (!valid) throw new ApiError({ status: 422, code: 'invalid_fields', message: 'Invalid channel name' })
    const response = await apiResponse(`${root}/targets`, {
      method: 'POST', body: { channel: 'persistent', name: rawName },
    })
    if (!response.ok) throw await parseApiError(response)
    if (response.status !== 201) throw malformed('invalid_ack')
    const target = decodePersistentTarget(await response.json().catch(() => { throw malformed('invalid_ack') }), 'create')
    if (target.name !== name) throw malformed('invalid_ack')
    return target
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
    const t = await api.post<BotTargetAck>(`${root}/targets`, { channel: 'feishu', bot_id: botId })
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
