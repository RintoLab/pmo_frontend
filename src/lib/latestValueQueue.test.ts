import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LatestValueQueue } from '@/lib/latestValueQueue'

function deferred() {
  let resolve!: () => void
  let reject!: (error: unknown) => void
  const promise = new Promise<void>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, resolve, reject }
}

describe('LatestValueQueue', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('sends only the last value after the quiet period', async () => {
    const send = vi.fn(async () => undefined)
    const queue = new LatestValueQueue<string, boolean>({
      delayMs: 400,
      send,
      onLatestError: vi.fn(),
    })

    queue.schedule('proposal-1', true, false)
    queue.schedule('proposal-1', false, false)
    queue.schedule('proposal-1', true, false)

    await vi.advanceTimersByTimeAsync(399)
    expect(send).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)
    expect(send).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenCalledWith('proposal-1', true)
  })

  it('skips persistence when the last value matches the confirmed value', async () => {
    const send = vi.fn(async () => undefined)
    const queue = new LatestValueQueue<string, boolean>({
      delayMs: 400,
      send,
      onLatestError: vi.fn(),
    })

    queue.schedule('proposal-1', true, false)
    queue.schedule('proposal-1', false, false)

    await vi.advanceTimersByTimeAsync(400)
    expect(send).not.toHaveBeenCalled()
  })

  it('serializes a later value behind an in-flight request', async () => {
    const requests = [deferred(), deferred()]
    let inFlight = 0
    let maxInFlight = 0
    const send = vi.fn((_key: string, _value: boolean) => {
      const request = requests[send.mock.calls.length - 1]
      inFlight += 1
      maxInFlight = Math.max(maxInFlight, inFlight)
      return request.promise.finally(() => {
        inFlight -= 1
      })
    })
    const queue = new LatestValueQueue<string, boolean>({
      delayMs: 400,
      send,
      onLatestError: vi.fn(),
    })

    queue.schedule('proposal-1', true, false)
    await vi.advanceTimersByTimeAsync(400)
    queue.schedule('proposal-1', false, false)
    await vi.advanceTimersByTimeAsync(400)

    expect(send).toHaveBeenCalledTimes(1)
    requests[0].resolve()
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2))

    expect(send.mock.calls).toEqual([
      ['proposal-1', true],
      ['proposal-1', false],
    ])
    expect(maxInFlight).toBe(1)
    requests[1].resolve()
  })

  it('ignores an error from a superseded value', async () => {
    const request = deferred()
    const onLatestError = vi.fn()
    const queue = new LatestValueQueue<string, boolean>({
      delayMs: 400,
      send: () => request.promise,
      onLatestError,
    })

    queue.schedule('proposal-1', true, false)
    await vi.advanceTimersByTimeAsync(400)
    queue.schedule('proposal-1', false, false)
    await vi.advanceTimersByTimeAsync(400)
    request.reject(new Error('old request failed'))
    await vi.waitFor(() => expect(queue.pendingValue('proposal-1').pending).toBe(false))

    expect(onLatestError).not.toHaveBeenCalled()
  })

  it('rolls the latest failed value back to the last confirmation', async () => {
    const onLatestError = vi.fn()
    const queue = new LatestValueQueue<string, boolean>({
      delayMs: 400,
      send: async () => {
        throw new Error('save failed')
      },
      onLatestError,
    })

    queue.schedule('proposal-1', true, false)
    await vi.advanceTimersByTimeAsync(400)

    expect(onLatestError).toHaveBeenCalledWith('proposal-1', false, expect.any(Error))
    expect(queue.pendingValue('proposal-1')).toEqual({ pending: false })
  })
})
