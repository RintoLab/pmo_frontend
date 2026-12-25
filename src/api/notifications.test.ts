import { afterEach, describe, expect, it, vi } from 'vitest'
import data from '../../scripts/notification-integration/management.json'
import { writeUncertain } from './notificationRules'
import { api } from './client'
import { ApiError } from './errors'
import { notificationDeleteBlockers, notifications } from './notifications'
import { matchPersistentTarget, persistentCreateError } from '@/pages/notifications/usePersistentTargetCreation'

const signal = new AbortController().signal

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('notification resource deletion', () => {
  it.each([
    ['deleteRule', 'rules'],
    ['deleteSource', 'inbound-webhooks'],
    ['deleteTarget', 'targets'],
  ] as const)('uses the %s resource endpoint and expects no content', async (method, collection) => {
    const fetch = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetch)
    await expect(notifications[method]('example/id')).resolves.toBeUndefined()
    expect(fetch).toHaveBeenCalledWith(expect.stringMatching(`\\/notifications\\/${collection}\\/example%2Fid$`),
      expect.objectContaining({ method: 'DELETE', body: undefined }))
  })

  it('reads only positive, known counts from notification deletion conflicts', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({
      error: {
        code: 'notification_in_use',
        message: 'Not user-facing copy',
        details: { blockers: { rule_selections: 3, receipts: 0, deliveries: '2', tests: 1, other: 5 } },
      },
    }, { status: 409 })))
    const error: unknown = await notifications.deleteTarget('target').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(notificationDeleteBlockers(error as ApiError)).toEqual([
      { kind: 'rule_selections', count: 3 },
      { kind: 'tests', count: 1 },
    ])
  })

  it('does not treat an HTML fallback as a successful deletion', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>', { status: 200 })))
    await expect(notifications.deleteRule('rule')).rejects.toMatchObject({ status: 200 })
  })
})

describe('persistent targets', () => {
  const id = '6b1f0c2e-7d3a-4c1e-9a5b-2f0d8e4c1a77'
  const ack = { id, version_id: id, name: 'Ops', enabled: true, ready: true, channel: 'persistent',
    host: null, bot_id: null, binding_version: null, last_test: null }

  it('sends exactly the raw name and type, accepts a 201 without list-only counts, and reads all three kinds', async () => {
    const hook = { ...data.targets.targets[0], name: 'Ops' }
    const bot = { ...data.targets.targets[1], channel: 'feishu', bot_id: 'B', binding_version: 1 }
    const fetch = vi.fn().mockResolvedValueOnce(Response.json(ack, { status: 201 })).mockResolvedValueOnce(
      Response.json({ targets: [hook, bot, { ...ack, rule_count: 2 }] }))
    vi.stubGlobal('fetch', fetch)
    const raw = '\u0085Ops  '
    const created = await notifications.createPersistentTarget(raw)
    expect(created).toEqual({ id, name: 'Ops', kind: 'persistent', ready: true })
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ channel: 'persistent', name: raw })
    const list = await notifications.targets(signal)
    expect(fetch.mock.calls[1][1]).toMatchObject({ method: 'GET', cache: 'no-store', signal })
    expect(list.map(x => x.kind)).toEqual(['webhook', 'bot', 'persistent'])
    expect(matchPersistentTarget(list, raw)).toEqual({ ...created, ruleCount: 2 })
    expect(matchPersistentTarget(list, 'ops')).toBeUndefined()
    expect(matchPersistentTarget(list.slice(0, 2), raw)).toBeUndefined()
  })

  it('preserves both unnamed legacy types and a valid persistent channel in one list', async () => {
    const hook = { ...data.targets.targets[0], channel: 'webhook', name: null, ready: false, rule_count: 0 }
    const bot = { ...data.targets.targets[1], channel: 'feishu', name: null, ready: true, rule_count: undefined }
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ targets: [hook, { ...ack, rule_count: 2 }, bot] })))
    const targets = await notifications.targets(signal)
    expect(targets).toHaveLength(3)
    expect(targets[0]).toMatchObject({ id: hook.id, kind: 'webhook', name: null, ready: false, ruleCount: 0 })
    expect(targets[1]).toEqual({ id, kind: 'persistent', name: 'Ops', ready: true, ruleCount: 2 })
    expect(targets[2]).toMatchObject({ id: bot.id, kind: 'bot', name: null, ready: true, ruleCount: undefined })
  })

  it.each([
    { channel: 'webhook' }, { version_id: 'not-the-id' }, { id: 'invalid' }, { name: 'ops' }, { name: null },
    { last_test: {} }, { enabled: false, ready: false }, { host: 'example.test' },
  ])('treats an unusable 201 as an unknown result: %j', async patch => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ ...ack, ...patch }, { status: 201 })))
    const error = await notifications.createPersistentTarget('Ops').catch(e => e)
    expect(error).toMatchObject({ code: 'invalid_ack' })
    expect(persistentCreateError(error)).toBe('unknown')
  })

  it('does not accept an API fallback or classify malformed acknowledgment as rejection', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(Response.json(ack))
      .mockResolvedValueOnce(new Response('bad JSON', { status: 201 }))
    vi.stubGlobal('fetch', fetch)
    for (let i = 0; i < 2; i++) {
      const error = await notifications.createPersistentTarget('Ops').catch(e => e)
      expect(persistentCreateError(error)).toBe('unknown')
    }
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it.each([
    [409, 'channel_name_taken', 'nameTaken'], [409, 'different_conflict', 'rejected'],
    [401, 'unauthorized', 'unauthorized'], [422, 'invalid_fields', 'invalidName'],
    [503, 'admission_unavailable', 'unknown'], [408, 'timeout', 'unknown'],
  ])('maps nested HTTP %s %s to %s without reissuing a write', async (status, code, expected) => {
    const fetch = vi.fn().mockResolvedValue(Response.json({ error: { code, message: 'Not UI copy' } }, { status }))
    vi.stubGlobal('fetch', fetch)
    const error = await notifications.createPersistentTarget('Ops').catch(e => e)
    expect(persistentCreateError(error)).toBe(expected)
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('classifies a transport failure as uncertain for both creation and deletion', async () => {
    const fetch = vi.fn().mockRejectedValue(new Error('disconnected'))
    vi.stubGlobal('fetch', fetch)
    expect(persistentCreateError(await notifications.createPersistentTarget('Ops').catch(e => e))).toBe('unknown')
    expect(writeUncertain(await notifications.deleteTarget(id).catch(e => e))).toBe(true)
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it.each([
    ack, { ...ack, channel: 'unsupported', rule_count: 1 },
    { ...ack, name: null, rule_count: 1 },
    { ...ack, name: null, channel: 'unsupported', rule_count: 1 },
    { ...data.targets.targets[0], name: undefined }, { ...data.targets.targets[0], name: 123 },
    { ...data.targets.targets[0], name: null, ready: 'false' }, { ...data.targets.targets[0], name: null, id: '' },
  ])('rejects untrustworthy list data: %j', async target => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ targets: [target] })))
    await expect(notifications.targets(signal)).rejects.toMatchObject({ code: 'invalid_targets' })
  })
})

describe('receipt lookup', () => {
  const id = '6b1f0c2e-7d3a-4c1e-9a5b-2f0d8e4c1a77'
  const status = { state: 'matched', reason: null, next_attempt_at: null }
  const report = {
    ...data.agentReceipt,
    event_id: 'example-link-001', original_event_id: 'example-link-001',
    receipt_id: id, accepted_at: '2026-12-13T08:00:00Z', processing: status, approval_sync: null,
    deliveries: [{
      ...status, state: 'failed', rule_id: null, delivery_id: 'delivery', target_id: 'target',
      version_id: 'version', channel: 'feishu', attempts: 1, uncertain: false, reason: 'feishu_rejected',
    }],
  }
  const event = {
    source: 'multica', type: 'agent.notification', event_id: 'example-link-001',
    payload: { card: { schema: '2.0', body: { elements: [
      { tag: 'button', behaviors: [{ type: 'open_url', default_url: 'https://sandbox.example/i/123', ios_url: '' }] },
    ] } } },
  }

  it('reads the direct report without an attempt log, retaining the full event even on failure', async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json({ ...report, accepted_event: event }))
    vi.stubGlobal('fetch', fetch)
    const result = await notifications.receipt(id, signal)
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/notifications/receipts/' + id),
      expect.objectContaining({ method: 'GET', signal, cache: 'no-store' }))
    expect(result.accepted_event).toEqual(event)
    expect(result.deliveries).toEqual(report.deliveries)
  })
  it.each([undefined, null, { ...event, source: 'other' }, { ...event, type: 'conversation.stage_completed' },
    { ...event, payload: { card: [] } }, { ...event, extra: 'private' }])('never exposes unsupported original data (%#)', async (value) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ ...report, accepted_event: value })))
    expect((await notifications.receipt(id, signal)).accepted_event).toBeNull()
  })
  it('rejects a mismatched response instead of displaying another receipt', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ ...report, accepted_event: event })))
    await expect(notifications.receipt('other', signal)).rejects.toMatchObject({ code: 'invalid_receipt' })
  })
})

describe('independent rule identities', () => {
  it('does not turn an old source/type replacement set into editable rules', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({
      rules: [{ source: 'pmo', type: 'document.created', target_id: 'A' }],
    })
    await expect(notifications.rules(signal)).rejects.toMatchObject({ code: 'unsupported_rule_format' })
  })

  it('separates retired selectors before saving a confirmed replacement', async () => {
    const [, mixed] = data.rules.rules
    const response = { ...mixed, inputs: mixed.inputs.slice(1), retired_inputs: [] }
    const fetch = vi.fn().mockResolvedValueOnce(Response.json(data.rules)).mockResolvedValueOnce(Response.json(response))
    vi.stubGlobal('fetch', fetch)
    const [old, rule, paused] = await notifications.rules(signal)
    expect(old.active).toEqual([])
    expect(rule.retired).toEqual(old.retired)
    expect(rule.active.map(e => e.sourceId)).toEqual([data.createdRule.inputs[0].source_id, null])
    expect(paused.retired).toEqual([])
    expect(paused.active).toHaveLength(2)
    expect(rule.latest?.identity.receipt_id).toBe(data.legacyReceipt.receipt_id)
    await notifications.save(rule.id, { name: rule.name, enabled: rule.enabled, events: rule.active, targetIds: rule.targetIds })
    expect(fetch.mock.calls[1][0]).toMatch('/rules/' + mixed.id)
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual(data.replaceMixed)
  })

  it.each([
    { inputs: undefined }, { retired_inputs: undefined }, { retired_inputs: [] },
    { inputs: [{ source_id: null, type: 'document.created' }] },
    { retired_inputs: [{ source_id: null, type: 'document.created' }] },
    { inputs: [{ source_id: null, type: 'agent.notification', source: 'pmo' }] },
    { enabled: true }, { events: ['document.created'] }, { target_ids: [] },
  ])('rejects unsafe reads without falling back to the events projection (%#)', async patch => {
    vi.spyOn(api, 'get').mockResolvedValue({ rules: [{ ...data.rules.rules[0], ...patch }] })
    await expect(notifications.rules(signal)).rejects.toMatchObject({ code: 'unsupported_rule_format' })
  })

  it('will not issue a write for a wildcard, retired event or unresolved binding', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const valid = { source: 'external/multica', sourceId: data.createdSource.id, type: 'agent.notification' } as const
    const input = { name: 'Test', targetIds: ['t'], enabled: false, events: [valid] }
    for (const patch of [{ events: [{ ...valid, sourceId: '' }] },
      { events: [{ ...valid, type: 'conversation.stage_completed' }] }, { targetIds: ['binding:x:1'] }]) {
      await expect(notifications.save(undefined, { ...input, ...patch })).rejects.toMatchObject({ status: 422 })
    }
    expect(fetch).not.toHaveBeenCalled()
  })

  it.each(['fact.created', 'habit.created', 'skill.created', 'skill.updated', 'skill.source_review_needed'])(
    'reads %s without allowing it in a replacement',
    async type => {
      const input = { type, source: 'pmo', source_id: null }
      const stored = { ...data.rules.rules[1], inputs: [input], retired_inputs: [], events: [type] }
      const fetch = vi.fn().mockResolvedValueOnce(Response.json({ rules: [stored] }))
      vi.stubGlobal('fetch', fetch)
      const [rule] = await notifications.rules(signal)
      expect(rule.active).toEqual([{ type, source: 'pmo', sourceId: null }])
      expect(rule.retired).toEqual([])
      await expect(notifications.save(rule.id, { ...rule, events: rule.active })).rejects.toMatchObject({ status: 422 })
      expect(fetch).toHaveBeenCalledTimes(1)
    },
  )

  it('rejects skill.* if erroneously placed in retired_inputs', async () => {
    const input = { type: 'skill.created', source: 'pmo', source_id: null }
    const bad = {
      ...data.rules.rules[1],
      inputs: [input],
      retired_inputs: [{ source_id: null, type: 'skill.created' }],
      events: [],
    }
    vi.spyOn(api, 'get').mockResolvedValue({ rules: [bad] })
    await expect(notifications.rules(signal)).rejects.toMatchObject({ code: 'unsupported_rule_format' })
  })

  it('only toggles enabled and requires a matching acknowledgment', async () => {
    vi.spyOn(api, 'get').mockResolvedValue(data.rules)
    const [, rule] = await notifications.rules(signal)
    const fetch = vi.fn().mockResolvedValueOnce(Response.json(data.toggle))
      .mockResolvedValueOnce(Response.json({ ...data.toggle, enabled: true }))
    vi.stubGlobal('fetch', fetch)
    await notifications.toggle(rule)
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ enabled: false })
    expect(writeUncertain(await notifications.toggle(rule).catch(e => e))).toBe(true)
  })

  it('keeps addresses independent from malformed capabilities and rejects unsafe URLs', async () => {
    const [a, b] = data.sources.inbound_webhooks
    const fetch = vi.fn().mockResolvedValue(Response.json({ inbound_webhooks: [
      { ...a, supported_events: [] }, { ...b, url: a.url }, { ...data.createdSource, url: 'https://me@example.test' + data.createdSource.path },
    ] }))
    vi.stubGlobal('fetch', fetch)
    const sources = await notifications.sources(signal)
    expect(sources.map(s => s.url)).toEqual([a.url, null, null])
    expect(sources[0].events).toBeNull()
    expect(fetch.mock.calls[0][1].cache).toBe('no-store')
  })

  it('does not accept original data on the wrong source or event ID', async () => {
    for (const patch of [{ source: 'external/gitea' }, { type: 'other' }, { event_id: 'different' }]) {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ ...data.agentReceipt, ...patch })))
      expect((await notifications.receipt(data.agentReceipt.receipt_id, signal)).accepted_event).toBeNull()
    }
  })

  it('uses the same historical evidence on trigger and receipt without joining current targets', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json(data.history))
      .mockResolvedValueOnce(Response.json(data.legacyReceipt))
      .mockResolvedValueOnce(Response.json(data.missingKeyReceipt)))
    const [trigger] = await notifications.history(data.history.triggers[0].rule_id, signal)
    expect(trigger.identity.inbound_webhook_id).toBeNull()
    expect(await notifications.receipt(trigger.identity.receipt_id, signal)).toMatchObject(trigger.identity)
    expect(trigger.deliveries[0].versionId).not.toBe(data.targets.targets[0].version_id)
    expect((await notifications.receipt(data.missingKeyReceipt.receipt_id, signal)).original_event_id).toBeNull()
  })

  it('checks the delivery identity and queue response before acknowledging a retry', async () => {
    const pending = { delivery_id: 'd', state: 'pending' }
    const fetch = vi.fn().mockResolvedValueOnce(Response.json(pending))
      .mockResolvedValueOnce(Response.json({ ...pending, delivery_id: 'other' }, { status: 202 }))
      .mockResolvedValueOnce(Response.json(pending, { status: 202 }))
    vi.stubGlobal('fetch', fetch)
    for (let i = 0; i < 2; i++)
      await expect(notifications.retry('r', 'd')).rejects.toMatchObject({ code: 'invalid_ack' })
    await expect(notifications.retry('r', 'd')).resolves.toBeUndefined()
    expect(fetch).toHaveBeenCalledTimes(3)
  })

  it('never adopts another bot with the same binding version', async () => {
    vi.spyOn(api, 'post').mockResolvedValue({ id: 'target', channel: 'feishu', bot_id: 'A', ready: true, binding_version: 1 })
    await expect(notifications.registerBot('B', 1)).rejects.toMatchObject({ code: 'invalid_ack' })
  })

  it('rejects a different bot binding registered while the editor was open', async () => {
    vi.spyOn(api, 'post').mockResolvedValue({ id: 'target', channel: 'feishu', bot_id: 'B', ready: true, binding_version: 2 })
    await expect(notifications.registerBot('B', 1)).rejects.toMatchObject({ code: 'stale_binding' })
  })
})
