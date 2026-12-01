import { api } from './client'
import { ApiError } from './errors'
import type { Delivery, EventKey, Rule, RuleInput, Target, Trigger } from '@/types/notifications'

const root = '/notifications'
const segment = encodeURIComponent
interface RuleDTO {
  id: string
  name: string
  enabled: boolean
  events: EventKey[]
  target_ids: string[]
  latest_trigger?: TriggerDTO | null
}
interface TargetDTO {
  id: string
  channel: string
  name?: string
  enabled: boolean
  bot_id?: string
  host?: string
}
interface TriggerDTO extends EventKey {
  id: string
  accepted_at: string
  deliveries: {
    delivery_id: string
    target_id: string
    target_name?: string
    channel: string
    state: string
    attempts: number
    reason?: string
  }[]
}
function trigger(row: TriggerDTO): Trigger {
  return {
    id: row.id,
    at: row.accepted_at,
    event: { source: row.source, type: row.type },
    deliveries: row.deliveries.map((d): Delivery => ({
      id: d.delivery_id,
      targetId: d.target_id,
      name: d.target_name,
      channel: d.channel,
      state: d.state,
      attempts: d.attempts,
      reason: d.reason,
    })),
  }
}
export const notifications = {
  async events(signal: AbortSignal) {
    return (await api.get<{ events: EventKey[] }>(`${root}/events`, signal)).events
  },
  async targets(signal: AbortSignal): Promise<Target[]> {
    const { targets } = await api.get<{ targets: TargetDTO[] }>(`${root}/targets`, signal)
    return targets.map((x) => ({
      id: x.id,
      kind: x.channel === 'feishu' ? 'bot' : 'webhook',
      name: x.name || x.host || x.bot_id || x.id,
      ready: x.enabled,
      addressHint: x.host,
      botId: x.bot_id,
    }))
  },
  async rules(signal: AbortSignal): Promise<Rule[]> {
    const { rules } = await api.get<{ rules: RuleDTO[] }>(`${root}/rules`, signal)
    // Legacy bus rows were flat (source, type, target_id) triples. They cannot
    // be edited as independent rules: refuse rather than grouping or overwriting them.
    if (
      !Array.isArray(rules) ||
      rules.some(
        (x) =>
          !x?.id || typeof x.name !== 'string' || !Array.isArray(x.events) || !Array.isArray(x.target_ids),
      )
    ) {
      throw new ApiError({ status: 200, code: 'unsupported_rule_format', message: 'Unsupported rule format' })
    }
    return rules.map((x) => ({
      id: x.id,
      name: x.name,
      enabled: x.enabled,
      events: x.events,
      targetIds: x.target_ids,
      latest: x.latest_trigger ? trigger(x.latest_trigger) : undefined,
    }))
  },
  async save(id: string | undefined, input: RuleInput) {
    const body = {
      name: input.name,
      enabled: input.enabled,
      events: input.events,
      target_ids: input.targetIds,
    }
    if (id) await api.patch(`${root}/rules/${segment(id)}`, body)
    else await api.post(`${root}/rules`, body)
  },
  async toggle(rule: Rule) {
    await api.patch(`${root}/rules/${segment(rule.id)}`, { enabled: !rule.enabled })
  },
  async history(id: string, signal: AbortSignal) {
    return (
      await api.get<{ triggers: TriggerDTO[] }>(`${root}/rules/${segment(id)}/history`, signal)
    ).triggers.map(trigger)
  },
  async retry(ruleId: string, deliveryId: string) {
    await api.post(`${root}/rules/${segment(ruleId)}/deliveries/${segment(deliveryId)}/retry`)
  },
  async saveHook(id: string | undefined, name: string, url?: string) {
    if (id) await api.patch(`${root}/targets/${segment(id)}`, { name, url })
    else await api.post(`${root}/targets`, { channel: 'webhook', name, url })
  },
}
