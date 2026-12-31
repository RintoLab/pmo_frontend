import { afterEach, expect, it, vi } from 'vitest'
import { boundLabels, isLabels, labelCatalogue, readDocumentLabels, setBound } from './labels'
import { getProperty, isProperty, listProperties, saveProperty } from './properties'
import { selectedLabels } from '@/lib/labelFilterPresentation'

const id = '018ed000-0000-7000-8000-000000000001'
const web = { id: '018ed000-0000-7000-8000-000000000002', property_id: id, value: 'web', position: 0 }
const key = { id, name: 'platform', value_type: 'multi_select' as const, lock_version: 1, options: [web] }
const label = { ...web, name: key.name }
const target = { kind: 'documents' as const, id }
const signal = new AbortController().signal
afterEach(() => vi.unstubAllGlobals())

it('decodes the bare catalogue, data-wrapped bindings and 204 unbind independently', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(Response.json([label]))
    .mockResolvedValueOnce(Response.json({ data: [] }))
    .mockResolvedValueOnce(Response.json({ data: label }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
  vi.stubGlobal('fetch', fetch)
  expect(await labelCatalogue()).toEqual([label])
  expect(await boundLabels(target)).toEqual([])
  expect(await setBound(target, label, true, signal)).toEqual(label)
  expect(await setBound(target, label, false, signal)).toBeNull()
  const path = '/api/v1/documents/' + id + '/labels'
  expect(fetch.mock.calls.map(([url, init]) => [url, init.method])).toEqual([
    ['/api/v1/labels', 'GET'], [path, 'GET'], [path + '/' + web.id, 'PUT'], [path + '/' + web.id, 'DELETE'],
  ])
})

it('requires a validated writable flag on the document read without conflating unavailable and empty', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({ data: [label], writable: false }))
    .mockResolvedValueOnce(Response.json({ data: [], writable: true }))
    .mockResolvedValueOnce(Response.json({ data: [] }))
    .mockResolvedValueOnce(Response.json({ data: [label, label], writable: true }))
    .mockResolvedValueOnce(Response.json({ error: 'not_found' }, { status: 404 }))
  vi.stubGlobal('fetch', fetch)
  await expect(readDocumentLabels(id, signal)).resolves.toEqual({ labels: [label], writable: false })
  await expect(readDocumentLabels(id, signal)).resolves.toEqual({ labels: [], writable: true })
  await expect(readDocumentLabels(id, signal)).rejects.toMatchObject({ code: 'invalid_response' })
  await expect(readDocumentLabels(id, signal)).rejects.toMatchObject({ code: 'invalid_response' })
  await expect(readDocumentLabels(id, signal)).rejects.toMatchObject({ status: 404 })
  await expect(readDocumentLabels('book-id', signal)).rejects.toMatchObject({ code: 'invalid_response' })
  expect(fetch).toHaveBeenCalledTimes(5)
  expect(fetch).toHaveBeenCalledWith('/api/v1/documents/' + id + '/labels', expect.objectContaining({ cache: 'no-store', signal }))
})

it.each([200, 202, 205])('does not confirm a DELETE with status %i', async status => {
  const response = new Response(status === 200 ? '<html/>' : null, { status })
  vi.stubGlobal('fetch', vi.fn(async () => response))
  await expect(setBound(target, label, false, signal)).rejects.toMatchObject({ status, code: 'invalid_response' })
  expect(response.bodyUsed).toBe(false)
})

it('rejects partial, crossed and malformed payloads rather than rendering empty controls', async () => {
  expect(isLabels([{ ...label, position: -1 }])).toBe(false)
  expect(isLabels([{ ...label, property_id: undefined }])).toBe(false)
  expect(isLabels([label, label])).toBe(false)
  expect(isProperty({ ...key, options: [{ ...web, property_id: web.id }] })).toBe(false)
  expect(isProperty({ ...key, lock_version: 0 })).toBe(false)
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data: [label] })))
  await expect(labelCatalogue()).rejects.toMatchObject({ code: 'invalid_response' })
  await expect(listProperties(signal)).rejects.toMatchObject({ code: 'invalid_response' })
  await expect(getProperty(id, signal)).rejects.toMatchObject({ code: 'invalid_response' })
})

it('sends empty creation, sparse rename and full ordered options without server-only fields', async () => {
  const fetch = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ data: key }))
  vi.stubGlobal('fetch', fetch)
  await saveProperty(null, { name: 'Platform', options: [] })
  await saveProperty(key, { name: 'Channel', options: [web] })
  await saveProperty(key, { name: key.name, options: [{ value: 'iOS' }, { ...web, value: 'Online' }] })
  expect(fetch.mock.calls.map(([url, init]) => [url, init.method, JSON.parse(String(init.body))])).toEqual([
    ['/api/v1/properties', 'POST', { name: 'Platform', options: [] }],
    ['/api/v1/properties/' + id, 'PATCH', { name: 'Channel', expected_lock_version: 1 }],
    ['/api/v1/properties/' + id, 'PATCH', { expected_lock_version: 1, options: [{ value: 'iOS' }, { id: web.id, value: 'Online' }] }],
  ])
})

it('keeps original bytes and lets the server judge case, duplicates, whitespace and size', async () => {
  const fetch = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ data: key }))
  vi.stubGlobal('fetch', fetch)
  const create = { name: ' Platform ', options: [{ value: ' Web ' }, { value: 'iOS' }] }
  expect(await saveProperty(null, create)).toEqual(key)
  await saveProperty(key, { name: 'Platform', options: [web] })
  await saveProperty(key, { name: ' platform ', options: [web] })
  const raw = [{ value: 'İ' }, { value: 'i' }, { value: 'İ'.repeat(256) }, { value: '  ' }]
  await saveProperty(key, { name: key.name, options: [web, ...raw] })
  expect(fetch.mock.calls.map(([, init]) => JSON.parse(String(init.body)))).toEqual([
    create,
    { expected_lock_version: 1, name: 'Platform' },
    { expected_lock_version: 1, name: ' platform ' },
    { expected_lock_version: 1, options: [{ id: web.id, value: 'web' }, ...raw] },
  ])
})

it('reads REST conflict details, not the write-only MCP projection', async () => {
  const current = { ...key, name: 'channel', lock_version: 2 }
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({
    error: 'property_version_conflict', message: 'Property version changed.', details: { current },
  }, { status: 409 })))
  await expect(saveProperty(key, { name: 'New', options: [web] })).rejects.toMatchObject({
    code: 'property_version_conflict', details: { current },
  })
})

it('preserves unavailable UUIDs and orders known chips by position, not URL or alphabet', () => {
  const rows = [{ ...label, value: 'alpha', position: 1 }, { ...label, id: 'z', value: 'zebra' }]
  const ids = ['missing', web.id, 'z']
  expect(selectedLabels(rows, ids, 'en-US').map(r => r.id)).toEqual(['z', web.id, 'missing'])
  expect(ids).toEqual(['missing', web.id, 'z'])
})
