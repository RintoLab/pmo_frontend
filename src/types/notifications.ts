export interface EventKey {
  source: string
  type: string
  sourceId?: string | null
}

export type Selection =
  | { source: 'pmo'; sourceId: null; type: string }
  | { source: 'external/gitea' | 'external/multica'; sourceId: string; type: string }

export interface EventIdentity {
  receipt_id: string
  inbound_webhook_id: string | null
  inbound_webhook_name: string | null
  source: string
  type: string
  event_id: string
  original_event_id: string | null
}
export interface InboundSource {
  id: string
  name: string
  url: string | null
  events: string[] | null
}
export type TargetKind = 'bot' | 'webhook' | 'persistent'

interface TargetFields {
  id: string
  ready: boolean
  addressHint?: string
  botId?: string
  bindingVersion?: number
  ruleCount?: number
  lastTest?: TestResult | null
}

export interface PersistentTarget extends TargetFields {
  name: string
  kind: 'persistent'
}

export type Target = PersistentTarget | (TargetFields & {
  name: string | null
  kind: 'bot' | 'webhook'
})
export interface RuleInput {
  name: string
  enabled: boolean
  events: Selection[]
  targetIds: string[]
}
export interface Rule {
  id: string
  name: string
  enabled: boolean
  active: Selection[]
  retired: EventKey[]
  targetIds: string[]
  latest?: TriggerSummary
}
export interface ReceiptStatus {
  state: string
  reason: string | null
  next_attempt_at: string | null
}
export interface ReceiptDelivery extends ReceiptStatus {
  rule_id: string | null
  delivery_id: string
  target_id: string
  version_id: string
  channel: string
  attempts: number
  uncertain: boolean
}
export interface AgentNotification {
  source: 'multica'
  type: 'agent.notification'
  event_id: string
  payload: { card: Record<string, unknown> }
}
export interface ReceiptReport extends EventIdentity {
  accepted_at: string
  processing: ReceiptStatus
  deliveries: ReceiptDelivery[]
  accepted_event: AgentNotification | null
}

export interface Delivery {
  id: string
  targetId: string
  versionId: string
  uncertain: boolean
  nextAttemptAt: string | null
  name?: string
  channel: string
  state: string
  attempts: number
  reason?: string | null
  log?: Attempt[]
}
export interface TestResult {
  at: string
  succeeded: boolean
  http_status?: number
  reason?: string
}
export interface Attempt {
  number: number
  started_at: string
  finished_at: string | null
  state: string
  reason?: string | null
  detail?: { http_status?: number; message_id?: string } | null
}
export interface TriggerSummary {
  identity: EventIdentity
  at: string
  state: 'pending' | 'failed' | 'partial' | 'succeeded'
  succeeded: number
  total: number
}
export interface Trigger extends TriggerSummary {
  id: string
  deliveries: Delivery[]
}
