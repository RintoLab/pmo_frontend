import { api } from '@/api/client'
import type { DataResponse, ListResponse } from '@/types/api'
import type {
  PublishWebhookDeliveryDetail,
  PublishWebhookDeliveryFilter,
  PublishWebhookDeliveryPage,
  PublishWebhookDeliveryQueued,
  PublishWebhookRule,
  PublishWebhookRuleCreateInput,
  PublishWebhookRuleUpdateInput,
} from '@/types/publishWebhooks'

const rulesPath = '/publish_webhook_rules'
const deliveriesPath = '/publish_webhook_deliveries'
const rulePath = (id: string) => `${rulesPath}/${encodeURIComponent(id)}`
const deliveryPath = (id: string) => `${deliveriesPath}/${encodeURIComponent(id)}`

export function listPublishWebhookRules(signal?: AbortSignal) {
  return api.get<ListResponse<PublishWebhookRule>>(rulesPath, signal)
}

export function getPublishWebhookRule(id: string, signal?: AbortSignal) {
  return api.get<DataResponse<PublishWebhookRule>>(rulePath(id), signal)
}

export function createPublishWebhookRule(input: PublishWebhookRuleCreateInput, signal?: AbortSignal) {
  return api.post<DataResponse<PublishWebhookRule>>(rulesPath, input, signal)
}

export function updatePublishWebhookRule(
  id: string,
  input: PublishWebhookRuleUpdateInput,
  signal?: AbortSignal,
) {
  return api.patch<DataResponse<PublishWebhookRule>>(rulePath(id), input, signal)
}

export function deletePublishWebhookRule(id: string, signal?: AbortSignal) {
  return api.delete(rulePath(id), signal)
}

/** Queues a test delivery and returns its ID for lookup. */
export function testPublishWebhookRule(id: string, signal?: AbortSignal) {
  return api.post<DataResponse<PublishWebhookDeliveryQueued>>(`${rulePath(id)}/test`, undefined, signal)
}

export function listPublishWebhookDeliveries(
  filter: PublishWebhookDeliveryFilter = {},
  signal?: AbortSignal,
) {
  const params = new URLSearchParams()
  if (filter.page !== undefined) params.set('page', String(filter.page))
  if (filter.per_page !== undefined) params.set('per_page', String(filter.per_page))
  if (filter.rule_id !== undefined) params.set('rule_id', filter.rule_id)
  if (filter.status !== undefined) params.set('status', filter.status)
  if (filter.test !== undefined) params.set('test', String(filter.test))
  return api.get<PublishWebhookDeliveryPage>(`${deliveriesPath}${params.size ? `?${params}` : ''}`, signal)
}

export function getPublishWebhookDelivery(id: string, signal?: AbortSignal) {
  return api.get<DataResponse<PublishWebhookDeliveryDetail>>(deliveryPath(id), signal)
}

/** A 409 ApiError carries webhook_delivery_not_failed or webhook_rule_unavailable. */
export function retryPublishWebhookDelivery(id: string, signal?: AbortSignal) {
  return api.post<DataResponse<PublishWebhookDeliveryQueued>>(
    `${deliveryPath(id)}/retry`,
    undefined,
    signal,
  )
}
