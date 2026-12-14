import { afterEach, describe, expect, it, vi } from 'vitest'
import { api } from './client'
import { ApiError } from './errors'
import { notificationDeleteBlockers, notifications } from './notifications'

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

describe('receipt lookup', () => {
  const id = '6b1f0c2e-7d3a-4c1e-9a5b-2f0d8e4c1a77'
  const status = { state: 'matched', reason: null, next_attempt_at: null }
  const report = {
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

  it('saves both event identities and both target IDs in a single request', async () => {
    const post = vi.spyOn(api, 'post').mockResolvedValue({})
    const events = [
      { source: 'pmo', type: 'document.created' },
      { source: 'external/multica', type: 'conversation.stage_completed' },
    ]
    await notifications.save(undefined, { name: 'Both', enabled: true, events, targetIds: ['bot-a', 'hook'] })
    expect(post.mock.calls).toEqual([
      [
        '/notifications/rules',
        { name: 'Both', enabled: true, inputs: events.map(({ type }) => ({ source_id: null, type })), target_ids: ['bot-a', 'hook'] },
      ],
    ])
  })
})

describe('wire contracts', () => {
  it('replaces one rule by id, never a source/type set', async () => {
    const put = vi.spyOn(api, 'put').mockResolvedValue({})
    await notifications.save('rule-a', {
      name: 'Updated',
      enabled: false,
      events: [{ source: 'pmo', type: 'document.published' }],
      targetIds: ['target-a'],
    })
    expect(put).toHaveBeenCalledWith('/notifications/rules/rule-a', {
      name: 'Updated',
      enabled: false,
      inputs: [{ source_id: null, type: 'document.published' }],
      target_ids: ['target-a'],
    })
  })
  it('treats inputs as authoritative and round-trips both instance and legacy scopes', async () => {
    const type = 'gitea.workflow_run.started'
    const inputs = [{ source_id: 'a', type }, { source_id: 'b', type }, { source_id: null, type }]
    vi.spyOn(api, 'get').mockResolvedValue({
      rules: [{ id: 'rule', name: 'Mixed', enabled: true, inputs, events: [type], target_ids: ['t'] }],
    })
    const put = vi.spyOn(api, 'put').mockResolvedValue({})
    const [rule] = await notifications.rules(signal, [{ source: 'external/gitea', type }])
    expect(rule.events.map((e) => e.sourceId)).toEqual(['a', 'b', undefined])
    await notifications.save(rule.id, rule)
    expect(put).toHaveBeenCalledWith('/notifications/rules/rule', {
      name: 'Mixed', enabled: true, inputs, target_ids: ['t'],
    })
  })
  it('does not fall back to events when an instance input is malformed', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({
      rules: [{ id: 'a', name: 'Broken', events: ['document.created'], target_ids: ['t'], inputs: [{ type: 'document.created' }] }],
    })
    await expect(notifications.rules(signal)).rejects.toMatchObject({ code: 'unsupported_rule_format' })
  })
  it('uses the server-provided receiving URL, not the path or browser origin', async () => {
    const base = '/notifications/inbound-webhooks'
    const path = '/webhooks/fixture-a'
    const url = `https://sender-visible.example.test${path}`
    const type = 'gitea.workflow_run.started'
    const get = vi.spyOn(api, 'get').mockResolvedValue({
      inbound_webhooks: [{ id: 'a', name: 'CI', path, url, supported_events: [type] }],
    })
    const post = vi.spyOn(api, 'post').mockResolvedValue({})
    expect(await notifications.sources(signal)).toEqual([{ id: 'a', name: 'CI', url, events: [type] }])
    expect(get).toHaveBeenCalledWith(base, signal)
    await notifications.createSource('CI')
    expect(post).toHaveBeenCalledWith(base, { name: 'CI' })
  })
  it('rejects a different bot binding registered while the editor was open', async () => {
    vi.spyOn(api, 'post').mockResolvedValue({ id: 'target', ready: true, binding_version: 2 })
    await expect(notifications.registerBot('B', 1)).rejects.toMatchObject({ code: 'stale_binding' })
  })
  it('uses the real aggregate even when latest has no deliveries', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({
      rules: [
        {
          id: 'a',
          name: 'latest',
          enabled: true,
          events: ['document.created'],
          target_ids: ['q', 'z'],
          latest: { state: 'partial_failure', succeeded: 1, total: 2, triggered_at: '2026-12-01T00:00:00Z' },
        },
      ],
    })
    expect(
      (await notifications.rules(signal, [{ source: 'pmo', type: 'document.created' }]))[0],
    ).toMatchObject({
      latest: { state: 'partial', total: 2, succeeded: 1 },
      events: [{ source: 'pmo', type: 'document.created' }],
    })
  })
})
