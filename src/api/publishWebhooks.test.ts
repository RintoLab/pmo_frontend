import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest'
import { ApiError } from '@/api/errors'
import type {
  PublishWebhookDelivery,
  PublishWebhookDeliveryDetail,
  PublishWebhookRule,
  PublishWebhookRuleCreateInput,
  PublishWebhookRuleUpdateInput,
} from '@/types/publishWebhooks'
import {
  createPublishWebhookRule,
  deletePublishWebhookRule,
  getPublishWebhookDelivery,
  getPublishWebhookRule,
  listPublishWebhookDeliveries,
  listPublishWebhookRules,
  retryPublishWebhookDelivery,
  testPublishWebhookRule,
  updatePublishWebhookRule,
} from './publishWebhooks'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json' },
})

afterEach(() => vi.unstubAllGlobals())

describe('publish webhook client', () => {
  const time = '2026-11-29T07:00:00Z'
  const rule = {
    id: 'rule/id',
    name: 'Release notifications',
    enabled: true,
    scope: 'project',
    project_id: 'project-id',
    destination_host: 'hooks.example.test',
    inserted_at: time,
    updated_at: time,
  } satisfies PublishWebhookRule
  const delivery: PublishWebhookDelivery = {
    id: 'delivery/id',
    rule_id: rule.id,
    rule_name: rule.name,
    event_id: 'event-id',
    project_id: rule.project_id,
    document_id: 'document-id',
    revision_id: 'revision-id',
    test: false,
    status: 'failed',
    attempt_count: 2,
    inserted_at: time,
    finished_at: time,
  }

  it('keeps the destination address in write inputs and retains it on an omitted update', async () => {
    const updated = { ...rule, scope: 'all', project_id: null, enabled: false }
    const fetcher = vi.fn()
      .mockResolvedValueOnce(json({ data: rule }, 201))
      .mockResolvedValueOnce(json({ data: [rule] }))
      .mockResolvedValueOnce(json({ data: rule }))
      .mockResolvedValueOnce(json({ data: updated }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetcher)

    const input = {
      name: rule.name,
      scope: 'project',
      project_id: rule.project_id,
      destination_url: 'https://hooks.example.test/private?token=fixture',
      enabled: true,
    } satisfies PublishWebhookRuleCreateInput
    const signal = new AbortController().signal
    const created = await createPublishWebhookRule(input, signal)
    expect(created.data).toEqual(rule)
    expectTypeOf(created.data).not.toHaveProperty('destination_url')
    expect((await listPublishWebhookRules(signal)).data).toEqual([rule])
    expect((await getPublishWebhookRule(rule.id, signal)).data).toEqual(rule)
    const update = { scope: 'all', project_id: null, enabled: false } satisfies PublishWebhookRuleUpdateInput
    expect((await updatePublishWebhookRule(rule.id, update, signal)).data).toEqual(updated)
    await expect(deletePublishWebhookRule(rule.id, signal)).resolves.toBeUndefined()

    const rulesPath = '/api/v1/publish_webhook_rules'
    const rulePath = `${rulesPath}/rule%2Fid`
    expect(fetcher).toHaveBeenNthCalledWith(1, rulesPath, expect.objectContaining({
      method: 'POST', body: JSON.stringify(input), signal,
    }))
    expect(fetcher).toHaveBeenNthCalledWith(2, rulesPath, expect.objectContaining({ method: 'GET', signal }))
    expect(fetcher).toHaveBeenNthCalledWith(3, rulePath, expect.objectContaining({ method: 'GET', signal }))
    expect(fetcher).toHaveBeenNthCalledWith(4, rulePath, expect.objectContaining({
      method: 'PATCH', body: JSON.stringify(update), signal,
    }))
    expect(fetcher).toHaveBeenNthCalledWith(5, rulePath, expect.objectContaining({ method: 'DELETE', signal }))
  })

  it('preserves delivery filters, page metadata and ordered attempts', async () => {
    const page = { data: [delivery], page: 2, per_page: 10, has_more: true }
    const detail: PublishWebhookDeliveryDetail = {
      ...delivery,
      attempts: [
        {
          number: 1, destination_host: 'first.example.test', destination_changed: false,
          started_at: time, finished_at: time, duration_ms: 10, http_status: 503, error: null,
        },
        {
          number: 2, destination_host: 'second.example.test', destination_changed: true,
          started_at: time, finished_at: time, duration_ms: 20, http_status: null, error: 'timeout',
        },
      ],
    }
    const fetcher = vi.fn()
      .mockResolvedValueOnce(json(page))
      .mockResolvedValueOnce(json({ data: detail }))
      .mockResolvedValueOnce(json({ data: [], page: 1, per_page: 25, has_more: false }))
    vi.stubGlobal('fetch', fetcher)
    const signal = new AbortController().signal

    await expect(listPublishWebhookDeliveries({
      page: 2, per_page: 10, rule_id: rule.id, status: 'failed', test: false,
    }, signal)).resolves.toEqual(page)
    await expect(getPublishWebhookDelivery(delivery.id, signal)).resolves.toEqual({ data: detail })
    await listPublishWebhookDeliveries()

    const deliveriesPath = '/api/v1/publish_webhook_deliveries'
    expect(fetcher).toHaveBeenNthCalledWith(
      1,
      `${deliveriesPath}?page=2&per_page=10&rule_id=rule%2Fid&status=failed&test=false`,
      expect.objectContaining({ method: 'GET', signal }),
    )
    expect(fetcher).toHaveBeenNthCalledWith(
      2, `${deliveriesPath}/delivery%2Fid`, expect.objectContaining({ method: 'GET', signal }),
    )
    expect(fetcher).toHaveBeenNthCalledWith(3, deliveriesPath, expect.objectContaining({ method: 'GET' }))
  })

  it('returns the queued ID for test and retry from 202 responses', async () => {
    const testResult = { data: { id: 'test-id', status: 'queued' } }
    const retryResult = { data: { id: delivery.id, status: 'queued' } }
    const fetcher = vi.fn()
      .mockResolvedValueOnce(json(testResult, 202))
      .mockResolvedValueOnce(json(retryResult, 202))
    vi.stubGlobal('fetch', fetcher)
    const signal = new AbortController().signal

    await expect(testPublishWebhookRule(rule.id, signal)).resolves.toEqual(testResult)
    await expect(retryPublishWebhookDelivery(delivery.id, signal)).resolves.toEqual(retryResult)
    expect(fetcher).toHaveBeenNthCalledWith(
      1, '/api/v1/publish_webhook_rules/rule%2Fid/test',
      expect.objectContaining({ method: 'POST', body: undefined, signal }),
    )
    expect(fetcher).toHaveBeenNthCalledWith(
      2, '/api/v1/publish_webhook_deliveries/delivery%2Fid/retry',
      expect.objectContaining({ method: 'POST', body: undefined, signal }),
    )
  })

  it.each([
    [409, 'webhook_delivery_not_failed'],
    [409, 'webhook_rule_unavailable'],
    [404, 'not_found'],
  ])('preserves HTTP %i and error code %s on retry', async (status, code) => {
    const fetcher = vi.fn().mockResolvedValue(json({ error: code, message: 'Retry failed', details: {} }, status))
    vi.stubGlobal('fetch', fetcher)

    const result = retryPublishWebhookDelivery(delivery.id)
    await expect(result).rejects.toBeInstanceOf(ApiError)
    await expect(result).rejects.toMatchObject({ status, code })
    expect(fetcher).toHaveBeenCalledTimes(1)
  })
})
