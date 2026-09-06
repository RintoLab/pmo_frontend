import type { ResolveReferencesResponse, ResolvedReference } from '@/types/references'

type CacheEntry = {
  expiresAt: number
  reference: ResolvedReference
}

type ReferenceResolver = (uris: readonly string[]) => Promise<ResolveReferencesResponse>

type ReferenceResolutionCacheOptions = {
  maxEntries?: number
  ttlMs?: number
}

const defaultMaxEntries = 1_000
const defaultTtlMs = 5 * 60_000

function abortError() {
  const error = new Error('Aborted')
  error.name = 'AbortError'
  return error
}

function waitForConsumer<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise
  if (signal.aborted) return Promise.reject(abortError())

  return new Promise<T>((resolve, reject) => {
    const abort = () => {
      cleanup()
      reject(abortError())
    }
    const cleanup = () => signal.removeEventListener('abort', abort)
    signal.addEventListener('abort', abort, { once: true })
    promise.then(
      (value) => {
        cleanup()
        resolve(value)
      },
      (error: unknown) => {
        cleanup()
        reject(error)
      },
    )
  })
}

export class ReferenceResolutionCache {
  private readonly cache = new Map<string, CacheEntry>()
  private readonly inFlight = new Map<string, Promise<ResolvedReference | null>>()
  private readonly maxEntries: number
  private readonly resolver: ReferenceResolver
  private readonly ttlMs: number

  constructor(
    resolver: ReferenceResolver,
    options: ReferenceResolutionCacheOptions = {},
  ) {
    this.resolver = resolver
    this.maxEntries = options.maxEntries ?? defaultMaxEntries
    this.ttlMs = options.ttlMs ?? defaultTtlMs
  }

  resolve(
    uris: readonly string[],
    signal?: AbortSignal,
  ): Promise<ResolveReferencesResponse> {
    const uniqueUris = [...new Set(uris)]
    const references = new Map<string, ResolvedReference>()
    const waits: Promise<void>[] = []
    const misses: string[] = []

    for (const uri of uniqueUris) {
      const cached = this.read(uri)
      if (cached) {
        references.set(uri, cached)
        continue
      }
      const running = this.inFlight.get(uri)
      if (running) {
        waits.push(
          running.then((reference) => {
            if (reference) references.set(uri, reference)
          }),
        )
        continue
      }
      misses.push(uri)
    }

    if (misses.length > 0) {
      const batch = this.resolver(misses).then(
        (response) => new Map(response.data.map((reference) => [reference.uri, reference])),
      )
      for (const uri of misses) {
        let request!: Promise<ResolvedReference | null>
        request = batch
          .then((resolved) => {
            const reference = resolved.get(uri) ?? null
            if (reference) this.write(uri, reference)
            return reference
          })
          .finally(() => {
            if (this.inFlight.get(uri) === request) this.inFlight.delete(uri)
          })
        this.inFlight.set(uri, request)
        waits.push(
          request.then((reference) => {
            if (reference) references.set(uri, reference)
          }),
        )
      }
    }

    const result = Promise.all(waits).then(() => ({
      data: uniqueUris.flatMap((uri) => {
        const reference = references.get(uri)
        return reference ? [reference] : []
      }),
    }))
    return waitForConsumer(result, signal)
  }

  private read(uri: string) {
    const entry = this.cache.get(uri)
    if (!entry) return null
    if (entry.expiresAt <= Date.now()) {
      this.cache.delete(uri)
      return null
    }
    this.cache.delete(uri)
    this.cache.set(uri, entry)
    return entry.reference
  }

  private write(uri: string, reference: ResolvedReference) {
    this.cache.delete(uri)
    this.cache.set(uri, {
      expiresAt: Date.now() + this.ttlMs,
      reference,
    })
    while (this.cache.size > this.maxEntries) {
      const oldest = this.cache.keys().next().value
      if (oldest === undefined) break
      this.cache.delete(oldest)
    }
  }
}
