// A rule selects event identities, not individual inbound receipt IDs.
export interface EventKey {
  source: string
  type: string
}
export interface Target {
  id: string
  name: string
  kind: 'bot' | 'webhook'
  ready: boolean
  addressHint?: string
  botId?: string
}
export interface RuleInput {
  name: string
  enabled: boolean
  events: EventKey[]
  targetIds: string[]
}
export interface Rule extends RuleInput {
  id: string
  latest?: Trigger
}
export interface Delivery {
  id: string
  targetId: string
  name?: string
  channel: string
  state: string
  attempts: number
  reason?: string | null
  at?: string
}
export interface Trigger {
  id: string
  event: EventKey
  at: string
  deliveries: Delivery[]
}
