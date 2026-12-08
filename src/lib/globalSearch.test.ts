import { afterEach, describe, expect, it, vi } from 'vitest'
import { searchDestination, searchResources } from '@/lib/globalSearch'

vi.mock('@/config', () => ({
  config: { apiBaseUrl: '/api/v1', resourceLinkAllowedHosts: ['pmo.kenton.wang', 'localhost'] },
}))

afterEach(() => {
  vi.unstubAllGlobals()
})

const id = '01936f2a-1c4e-7c3a-9f1b-2d4e6a8b0c10'
const doc = '01936f2a-1c4e-7c3a-9f1b-2d4e6a8b0c11'
const signal = new AbortController().signal

function respond(body: unknown) {
  const fetcher = vi.fn(async () => Response.json(body))
  vi.stubGlobal('fetch', fetcher)
  return fetcher
}

function requestUrl(call: unknown[]): URL {
  return new URL(String(call[0]), 'http://localhost')
}

describe('global search query', () => {
  it.each(['document', 'block', 'annotation'] as const)('includes requirement artifacts when searching %s', async (type) => {
    const fetcher = respond({ data: [] })
    await searchResources('hello', type, signal)
    expect(fetcher).toHaveBeenCalledTimes(1)
    const url = requestUrl(fetcher.mock.calls[0])
    expect(url.pathname).toBe('/api/v1/search')
    expect(Object.fromEntries(url.searchParams)).toEqual({ q: 'hello', type, limit: '20', requirement_id: 'all' })
  })

  it('sends no document filters when searching tasks', async () => {
    const fetcher = respond({ data: [] })
    await searchResources('hello', 'task', signal)
    expect(fetcher).toHaveBeenCalledTimes(1)
    const url = requestUrl(fetcher.mock.calls[0])
    expect(Object.fromEntries(url.searchParams)).toEqual({ q: 'hello', type: 'task', limit: '20' })
  })
})

describe('global search destination', () => {
  it('resolves a rinto:// reference through the resolver before routing', async () => {
    const uri = `rinto://block/${id}`
    const fetcher = respond({ data: [{ uri, type: 'block', state: 'ok', document_id: doc }] })
    await expect(searchDestination(uri, signal)).resolves.toBe(`/documents/${doc}?block=${id}`)
    expect(fetcher).toHaveBeenCalledExactlyOnceWith('/api/v1/references/resolve', expect.objectContaining({
      method: 'POST', body: JSON.stringify({ uris: [uri] }), signal,
    }))
  })

  it.each([
    { uri: `rinto://document/${doc}`, type: 'document', state: 'broken' },
    { uri: `rinto://document/${doc}`, type: 'document', state: 'unknown_type' },
    { uri: `rinto://document/${doc}`, type: 'attachment', state: 'ok' },
    { uri: `rinto://document/${doc}`, type: 'project', state: 'ok' },
  ])('does not route a reference that has no page to open: $type / $state', async (entry) => {
    respond({ data: [entry] })
    await expect(searchDestination(entry.uri, signal)).resolves.toBeNull()
  })

  it('does not route a resolver answer about a different reference', async () => {
    respond({ data: [{ uri: `rinto://document/${id}`, type: 'document', state: 'ok' }] })
    await expect(searchDestination(`rinto://document/${doc}`, signal)).resolves.toBeNull()
  })

  it.each([
    `https://pmo.kenton.wang/documents/${doc}`,
    `https://PMO.kenton.wang:443/documents/${doc}/review`,
    `/documents/${doc}`,
  ])('asks the server for the page behind a pasted document link: %s', async (value) => {
    const fetcher = respond({ target_path: `/documents/${doc}` })
    await expect(searchDestination(value, signal)).resolves.toBe(`/documents/${doc}`)
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(`/api/v1/references/target/document/${doc}`, expect.objectContaining({
      method: 'GET', redirect: 'error', cache: 'no-store', signal,
    }))
  })

  it.each([
    [`https://pmo.kenton.wang/r/block/${id}`, 'block'],
    [`/r/annotation/${id}`, 'annotation'],
  ] as const)('asks the server for the page behind a stable link: %s', async (value, type) => {
    const target = `/documents/${doc}?${type}=${id}`
    const fetcher = respond({ target_path: target })
    await expect(searchDestination(value, signal)).resolves.toBe(target)
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(`/api/v1/references/target/${type}/${id}`, expect.objectContaining({
      method: 'GET', redirect: 'error', cache: 'no-store', signal,
    }))
  })

  it.each([['requirements', 'requirement'], ['draft-books', 'draft_book']])('resolves a %s URL', async (page, type) => {
    const path = `/${page}/${id}`
    const fetcher = respond({ target_path: path })
    await expect(searchDestination(path, signal)).resolves.toBe(path)
    expect(requestUrl(fetcher.mock.calls[0]).pathname).toBe(`/api/v1/references/target/${type}/${id}`)
  })

  it.each([['block', `/documents/${doc}?block=${id}`], ['annotation', `/documents/${doc}?annotation=${id}`], ['proposal', `/documents/${doc}/proposals/${id}`], ['task', `/planning?task=${id}`]])('resolves a %s page URL', async (type, path) => {
    respond({ data: [{ uri: `rinto://${type}/${id}`, type, state: 'ok', document_id: doc }] })
    await expect(searchDestination(`https://pmo.kenton.wang${path}`, signal)).resolves.toBe(path)
  })

  it('rejects a nested resource belonging to a different document', async () => {
    respond({ data: [{ uri: `rinto://block/${id}`, type: 'block', state: 'ok', document_id: id }] })
    await expect(searchDestination(`/documents/${doc}?block=${id}`, signal)).resolves.toBeNull()
  })

  it.each([
    `https://pmo.kenton.wang/projects/example/documents/${doc}`,
    `https://foreign.example/r/document/${id}`,
    `https://user:pw@pmo.kenton.wang/documents/${doc}`,
    `https://pmo.kenton.wang/documents/${doc}?block=${id}&extra=1`,
    `https://pmo.kenton.wang/documents/${doc}#contents`,
    `https://pmo.kenton.wang/r/document/${id}?from=chat`,
    `https://pmo.kenton.wang/r/document/${id}/extra`,
    `/planning?task=bad`,
    `//pmo.kenton.wang/documents/${doc}`,
    `javascript:/documents/${doc}`,
  ])('refuses an address it cannot resolve without sending a request: %s', async (value) => {
    const fetcher = respond({})
    await expect(searchDestination(value, signal)).resolves.toBeNull()
    expect(fetcher).not.toHaveBeenCalled()
  })
})
