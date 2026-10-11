import { afterEach, describe, expect, it, vi } from 'vitest'
import { ReferenceResolutionCache } from '@/lib/referenceResolutionCache'
import type { ResolvedReference } from '@/types/references'

function resolved(uri: string): ResolvedReference {
  return {
    uri,
    type: 'document',
    state: 'ok',
    title: uri,
    subtitle: null,
    excerpt: null,
    document_id: uri,
    document_title: uri,
    project_slug: null,
    archived: false,
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise
  })
  return { promise, resolve }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('ReferenceResolutionCache', () => {
  it('caches requirement metadata alongside existing types without another request', async () => {
    const requirement = {
      ...resolved('rinto://requirement/req-1'), type: 'requirement',
      title: 'Login', project_slug: 'alpha', excerpt: 'Summary', archived: true,
    }
    const document = resolved('rinto://document/doc-1')
    const resolver = vi.fn(async () => ({ data: [requirement, document] }))
    const cache = new ReferenceResolutionCache(resolver)
    await cache.resolve([requirement.uri, document.uri])
    await expect(cache.resolve([requirement.uri])).resolves.toEqual({ data: [requirement] })
    expect(resolver).toHaveBeenCalledTimes(1)
  })

  it('serves repeated URIs from the cache', async () => {
    const resolver = vi.fn(async (uris: readonly string[]) => ({
      data: uris.map(resolved),
    }))
    const cache = new ReferenceResolutionCache(resolver)

    await cache.resolve(['rinto://document/doc-1'])
    await cache.resolve(['rinto://document/doc-1'])

    expect(resolver).toHaveBeenCalledTimes(1)
  })

  it('requests only uncached URIs from overlapping batches', async () => {
    const resolver = vi.fn(async (uris: readonly string[]) => ({
      data: uris.map(resolved),
    }))
    const cache = new ReferenceResolutionCache(resolver)

    await cache.resolve(['rinto://document/doc-1', 'rinto://document/doc-2'])
    await cache.resolve(['rinto://document/doc-2', 'rinto://document/doc-3'])

    expect(resolver.mock.calls).toEqual([
      [['rinto://document/doc-1', 'rinto://document/doc-2']],
      [['rinto://document/doc-3']],
    ])
  })

  it('shares an in-flight request for the same URI', async () => {
    const request = deferred<{ data: ResolvedReference[] }>()
    const resolver = vi.fn(() => request.promise)
    const cache = new ReferenceResolutionCache(resolver)

    const first = cache.resolve(['rinto://document/doc-1'])
    const second = cache.resolve(['rinto://document/doc-1'])
    request.resolve({ data: [resolved('rinto://document/doc-1')] })

    await expect(Promise.all([first, second])).resolves.toEqual([
      { data: [resolved('rinto://document/doc-1')] },
      { data: [resolved('rinto://document/doc-1')] },
    ])
    expect(resolver).toHaveBeenCalledTimes(1)
  })

  it('keeps a shared request alive when one consumer aborts', async () => {
    const request = deferred<{ data: ResolvedReference[] }>()
    const resolver = vi.fn(() => request.promise)
    const cache = new ReferenceResolutionCache(resolver)
    const controller = new AbortController()

    const aborted = cache.resolve(['rinto://document/doc-1'], controller.signal)
    const active = cache.resolve(['rinto://document/doc-1'])
    controller.abort()
    request.resolve({ data: [resolved('rinto://document/doc-1')] })

    await expect(aborted).rejects.toMatchObject({ name: 'AbortError' })
    await expect(active).resolves.toEqual({ data: [resolved('rinto://document/doc-1')] })
    expect(resolver).toHaveBeenCalledTimes(1)
  })

  it('refreshes an expired cache entry', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-06T00:00:00Z'))
    const resolver = vi.fn(async (uris: readonly string[]) => ({
      data: uris.map(resolved),
    }))
    const cache = new ReferenceResolutionCache(resolver, { ttlMs: 1_000 })

    await cache.resolve(['rinto://document/doc-1'])
    vi.advanceTimersByTime(1_001)
    await cache.resolve(['rinto://document/doc-1'])

    expect(resolver).toHaveBeenCalledTimes(2)
  })
})
