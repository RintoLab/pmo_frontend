import type { ListResponse } from '@/types/api'

export type PublishWebhookRuleScope = 'all' | 'project'

export interface PublishWebhookRule {
  id: string
  name: string
  enabled: boolean
  scope: PublishWebhookRuleScope
  project_id: string | null
  destination_host: string
  inserted_at: string
  updated_at: string
}

export type PublishWebhookRuleCreateInput = {
  name: string
  enabled?: boolean
  destination_url: string
} & (
  | { scope: 'all'; project_id?: null }
  | { scope: 'project'; project_id: string }
)

export interface PublishWebhookRuleUpdateInput {
  name?: string
  enabled?: boolean
  scope?: PublishWebhookRuleScope
  /** Send null when switching from project scope to all projects. */
  project_id?: string | null
  /** Omit to retain the configured address. */
  destination_url?: string
}

export type PublishWebhookDeliveryStatus = 'queued' | 'sending' | 'succeeded' | 'failed'

export interface PublishWebhookDelivery {
  id: string
  rule_id: string
  rule_name: string
  event_id: string
  test: boolean
  project_id: string | null
  document_id: string
  revision_id: string
  status: PublishWebhookDeliveryStatus
  attempt_count: number
  inserted_at: string
  finished_at: string | null
}

export type PublishWebhookAttemptError =
  | 'destination_unavailable'
  | 'destination_blocked'
  | 'dns_failed'
  | 'network_error'
  | 'timeout'
  | 'worker_interrupted'

export interface PublishWebhookAttempt {
  number: number
  destination_host: string
  destination_changed: boolean
  started_at: string | null
  finished_at: string | null
  duration_ms: number | null
  http_status: number | null
  error: PublishWebhookAttemptError | null
}

export interface PublishWebhookDeliveryDetail extends PublishWebhookDelivery {
  attempts: PublishWebhookAttempt[]
}

export interface PublishWebhookDeliveryFilter {
  page?: number
  per_page?: number
  rule_id?: string
  status?: PublishWebhookDeliveryStatus
  test?: boolean
}

export interface PublishWebhookDeliveryPage extends ListResponse<PublishWebhookDelivery> {
  page: number
  per_page: number
  has_more: boolean
}

export interface PublishWebhookDeliveryQueued {
  id: string
  status: 'queued'
}
