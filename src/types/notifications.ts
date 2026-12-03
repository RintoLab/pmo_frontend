// No sourceId means a type-level subscription, not an individual inbound endpoint.
export interface EventKey {
  source: string
  type: string
  sourceId?: string
}
export interface InboundSource {
  id: string
  source: string
  name: string
  url: string | null
  events: string[]
}
export interface Target {
  id: string
  name: string
  kind: 'bot' | 'webhook'
  ready: boolean
  addressHint?: string
  botId?: string
  bindingVersion?: number
  ruleCount?: number
  lastTest?: TestResult | null
}
export interface RuleInput {
  name: string
  enabled: boolean
  events: EventKey[]
  targetIds: string[]
}
export interface Rule extends RuleInput {
  id: string
  latest?: TriggerSummary
}
export interface Delivery {
  id: string
  targetId: string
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
  at: string
  state: 'pending' | 'failed' | 'partial' | 'succeeded'
  succeeded: number
  total: number
}
export interface Trigger extends TriggerSummary {
  id: string
  event: EventKey
  deliveries: Delivery[]
}
