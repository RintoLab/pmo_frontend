import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CodexAuthResponse } from '@/api/aiAuth'
import { ApiError } from '@/api/errors'
import {
  CODEX_AUTH_POLL_MS,
  CodexAuthController,
  type CodexAuthService,
} from '@/components/settings/codexAuthController'

const idle = {
  provider: 'openai-codex',
  authenticated: false,
  status: 'idle',
} satisfies CodexAuthResponse

const pending = {
  provider: 'openai-codex',
  authenticated: false,
  status: 'pending',
  verificationUrl: 'https://auth.openai.com/codex/device',
  userCode: 'ABCD-1234',
  expiresInSeconds: 900,
} satisfies CodexAuthResponse

const completed = {
  provider: 'openai-codex',
  authenticated: true,
  status: 'completed',
} satisfies CodexAuthResponse

function mockService(overrides: Partial<CodexAuthService> = {}): CodexAuthService {
  return {
    getStatus: vi.fn(async () => idle),
    start: vi.fn(async () => pending),
    cancel: vi.fn(async () => ({ ...idle, status: 'cancelled' as const })),
    logout: vi.fn(async () => idle),
    ...overrides,
  }
}

async function flush() {
  await Promise.resolve()
  await Promise.resolve()
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('CodexAuthController', () => {
  it('loads idle status on mount and starts a pending flow once', async () => {
    let resolveStart!: (value: CodexAuthResponse) => void
    const startPromise = new Promise<CodexAuthResponse>((resolve) => {
      resolveStart = resolve
    })
    const service = mockService({ start: vi.fn(() => startPromise) })
    const controller = new CodexAuthController(service)
    controller.mount()
    await flush()

    expect(controller.getSnapshot().auth).toEqual(idle)
    const first = controller.start()
    const duplicate = controller.start()
    expect(service.start).toHaveBeenCalledTimes(1)
    expect(first).toBe(duplicate)

    resolveStart(pending)
    await first
    expect(controller.getSnapshot()).toMatchObject({
      auth: pending,
      remainingSeconds: 900,
      action: null,
    })
    controller.unmount()
  })

  it('polls pending every two seconds until completed', async () => {
    const getStatus = vi
      .fn<() => Promise<CodexAuthResponse>>()
      .mockResolvedValueOnce(pending)
      .mockResolvedValueOnce(completed)
    const controller = new CodexAuthController(mockService({ getStatus }))
    controller.mount()
    await flush()

    await vi.advanceTimersByTimeAsync(CODEX_AUTH_POLL_MS)

    expect(getStatus).toHaveBeenCalledTimes(2)
    expect(controller.getSnapshot().auth).toEqual(completed)
    await vi.advanceTimersByTimeAsync(CODEX_AUTH_POLL_MS * 2)
    expect(getStatus).toHaveBeenCalledTimes(2)
    controller.unmount()
  })

  it.each([
    [{ ...idle, status: 'failed' as const, error: 'auth_failed' }, 'failed'],
    [{ ...idle, status: 'expired' as const, error: 'auth_expired' }, 'expired'],
  ] satisfies Array<[CodexAuthResponse, string]>)('keeps the %s terminal state and does not poll', async (result, status) => {
    const service = mockService({ start: vi.fn(async () => result) })
    const controller = new CodexAuthController(service)
    controller.mount()
    await flush()
    await controller.start()

    expect(controller.getSnapshot().auth?.status).toBe(status)
    await vi.advanceTimersByTimeAsync(CODEX_AUTH_POLL_MS * 2)
    expect(service.getStatus).toHaveBeenCalledTimes(1)
    controller.unmount()
  })

  it('applies cancel and logout responses', async () => {
    const cancelled = { ...idle, status: 'cancelled' as const }
    const service = mockService({
      getStatus: vi.fn(async () => pending),
      cancel: vi.fn(async () => cancelled),
      logout: vi.fn(async () => idle),
    })
    const controller = new CodexAuthController(service)
    controller.mount()
    await flush()

    await controller.cancel()
    expect(controller.getSnapshot().auth).toEqual(cancelled)
    await controller.logout()
    expect(controller.getSnapshot().auth).toEqual(idle)
    controller.unmount()
  })

  it('resynchronizes after cancel returns codex_auth_not_pending', async () => {
    const getStatus = vi
      .fn<() => Promise<CodexAuthResponse>>()
      .mockResolvedValueOnce(pending)
      .mockResolvedValueOnce(completed)
    const cancel = vi.fn(async () => {
      throw new ApiError({
        status: 409,
        code: 'codex_auth_not_pending',
        message: 'not pending',
      })
    })
    const controller = new CodexAuthController(mockService({ getStatus, cancel }))
    controller.mount()
    await flush()

    await controller.cancel()

    expect(getStatus).toHaveBeenCalledTimes(2)
    expect(controller.getSnapshot().auth).toEqual(completed)
    expect(controller.getSnapshot().actionError).toBeNull()
    controller.unmount()
  })

  it('surfaces 503 without discarding the current status', async () => {
    const unavailable = new ApiError({
      status: 503,
      code: 'codex_auth_unavailable',
      message: 'unavailable',
    })
    const controller = new CodexAuthController(
      mockService({ start: vi.fn(async () => Promise.reject(unavailable)) }),
    )
    controller.mount()
    await flush()

    await controller.start()

    expect(controller.getSnapshot()).toMatchObject({
      auth: idle,
      actionError: unavailable,
      action: null,
    })
    controller.unmount()
  })

  it('stops polling timers when unmounted', async () => {
    const getStatus = vi.fn<(signal?: AbortSignal) => Promise<CodexAuthResponse>>(
      async () => pending,
    )
    const controller = new CodexAuthController(mockService({ getStatus }))
    controller.mount()
    await flush()
    controller.unmount()
    await vi.advanceTimersByTimeAsync(CODEX_AUTH_POLL_MS * 3)

    expect(getStatus).toHaveBeenCalledTimes(1)
  })

  it('aborts an in-flight status request when unmounted', async () => {
    const getStatus = vi.fn<
      (signal?: AbortSignal) => Promise<CodexAuthResponse>
    >(() => new Promise(() => undefined))
    const controller = new CodexAuthController(mockService({ getStatus }))
    controller.mount()
    const statusSignal = getStatus.mock.calls[0]?.[0]

    controller.unmount()

    expect(statusSignal?.aborted).toBe(true)
  })

  it('restores pending or completed solely from GET after a fresh mount', async () => {
    for (const recovered of [pending, completed]) {
      const localStorage = { setItem: vi.fn(), getItem: vi.fn() }
      const sessionStorage = { setItem: vi.fn(), getItem: vi.fn() }
      vi.stubGlobal('localStorage', localStorage)
      vi.stubGlobal('sessionStorage', sessionStorage)
      const controller = new CodexAuthController(
        mockService({ getStatus: vi.fn(async () => recovered) }),
      )

      controller.mount()
      await flush()

      expect(controller.getSnapshot().auth).toEqual(recovered)
      expect(localStorage.setItem).not.toHaveBeenCalled()
      expect(sessionStorage.setItem).not.toHaveBeenCalled()
      controller.unmount()
    }
  })

  it('checks the server immediately when the display countdown reaches zero', async () => {
    const expiring = { ...pending, expiresInSeconds: 1 }
    const expired = { ...idle, status: 'expired' as const, error: 'auth_expired' }
    const getStatus = vi
      .fn<() => Promise<CodexAuthResponse>>()
      .mockResolvedValueOnce(expiring)
      .mockResolvedValueOnce(expired)
    const controller = new CodexAuthController(mockService({ getStatus }))
    controller.mount()
    await flush()

    await vi.advanceTimersByTimeAsync(1_000)

    expect(getStatus).toHaveBeenCalledTimes(2)
    expect(controller.getSnapshot().auth?.status).toBe('expired')
    controller.unmount()
  })

  it('pauses after three polling failures while retaining the code', async () => {
    const getStatus = vi
      .fn<() => Promise<CodexAuthResponse>>()
      .mockResolvedValueOnce(pending)
      .mockRejectedValue(new Error('offline'))
    const controller = new CodexAuthController(mockService({ getStatus }))
    controller.mount()
    await flush()

    await vi.advanceTimersByTimeAsync(CODEX_AUTH_POLL_MS * 3)

    expect(controller.getSnapshot()).toMatchObject({
      auth: pending,
      pollFailures: 3,
      pollingPaused: true,
    })
    expect(getStatus).toHaveBeenCalledTimes(4)
    controller.unmount()
  })

  it('does not log full responses or token-shaped fields', async () => {
    const consoleSpies = [
      vi.spyOn(console, 'log').mockImplementation(() => undefined),
      vi.spyOn(console, 'error').mockImplementation(() => undefined),
      vi.spyOn(console, 'warn').mockImplementation(() => undefined),
    ]
    const controller = new CodexAuthController(mockService())
    controller.mount()
    await flush()
    await controller.start()

    expect(consoleSpies.every((spy) => spy.mock.calls.length === 0)).toBe(true)
    controller.unmount()
  })
})
