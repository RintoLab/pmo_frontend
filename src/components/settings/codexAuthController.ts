import {
  cancelCodexDeviceAuth,
  getCodexAuthStatus,
  logoutCodexAuth,
  startCodexDeviceAuth,
  type CodexAuthResponse,
} from '@/api/aiAuth'
import { ApiError } from '@/api/errors'

export const CODEX_AUTH_POLL_MS = 2_000
export const CODEX_AUTH_MAX_POLL_FAILURES = 3

type AuthAction = 'start' | 'cancel' | 'logout'
type RefreshSource = 'initial' | 'poll' | 'manual' | 'expiry' | 'conflict'

export type CodexAuthControllerState = {
  auth: CodexAuthResponse | null
  loading: boolean
  action: AuthAction | null
  loadError: ApiError | null
  actionError: ApiError | null
  pollFailures: number
  pollingPaused: boolean
  remainingSeconds: number | null
}

export type CodexAuthService = {
  getStatus: (signal?: AbortSignal) => Promise<CodexAuthResponse>
  start: (signal?: AbortSignal) => Promise<CodexAuthResponse>
  cancel: (signal?: AbortSignal) => Promise<CodexAuthResponse>
  logout: (signal?: AbortSignal) => Promise<CodexAuthResponse>
}

type Timer = ReturnType<typeof globalThis.setTimeout>

type Scheduler = {
  setTimeout: (callback: () => void, delay: number) => Timer
  clearTimeout: (timer: Timer) => void
  setInterval: (callback: () => void, delay: number) => Timer
  clearInterval: (timer: Timer) => void
}

const defaultService: CodexAuthService = {
  getStatus: getCodexAuthStatus,
  start: startCodexDeviceAuth,
  cancel: cancelCodexDeviceAuth,
  logout: logoutCodexAuth,
}

const defaultScheduler: Scheduler = {
  setTimeout: (callback, delay) => globalThis.setTimeout(callback, delay),
  clearTimeout: (timer) => globalThis.clearTimeout(timer),
  setInterval: (callback, delay) => globalThis.setInterval(callback, delay),
  clearInterval: (timer) => globalThis.clearInterval(timer),
}

function asApiError(error: unknown): ApiError {
  return error instanceof ApiError
    ? error
    : new ApiError({
        status: 0,
        code: 'unknown',
        message: error instanceof Error ? error.message : 'Unknown error',
      })
}

function isPending(auth: CodexAuthResponse | null): auth is CodexAuthResponse & {
  status: 'pending'
  verificationUrl: string
  userCode: string
  expiresInSeconds: number
} {
  return auth?.status === 'pending'
}

export class CodexAuthController {
  private state: CodexAuthControllerState = {
    auth: null,
    loading: true,
    action: null,
    loadError: null,
    actionError: null,
    pollFailures: 0,
    pollingPaused: false,
    remainingSeconds: null,
  }

  private readonly listeners = new Set<() => void>()
  private mounted = false
  private pollTimer: Timer | null = null
  private countdownTimer: Timer | null = null
  private statusAbort: AbortController | null = null
  private actionAbort: AbortController | null = null
  private statusPromise: Promise<void> | null = null
  private actionPromise: Promise<void> | null = null

  constructor(
    private readonly service: CodexAuthService = defaultService,
    private readonly scheduler: Scheduler = defaultScheduler,
  ) {}

  getSnapshot = (): CodexAuthControllerState => this.state

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  mount() {
    if (this.mounted) return
    this.mounted = true
    void this.refresh('initial')
  }

  unmount() {
    this.mounted = false
    this.clearTimers()
    this.statusAbort?.abort()
    this.actionAbort?.abort()
    this.statusAbort = null
    this.actionAbort = null
    this.statusPromise = null
    this.actionPromise = null
  }

  refreshManually = () => {
    this.update({ pollFailures: 0, pollingPaused: false, loadError: null })
    return this.refresh('manual')
  }

  start = () => this.runAction('start')

  cancel = () => this.runAction('cancel')

  logout = () => this.runAction('logout')

  private emit() {
    for (const listener of this.listeners) listener()
  }

  private update(patch: Partial<CodexAuthControllerState>) {
    if (!this.mounted) return
    this.state = { ...this.state, ...patch }
    this.emit()
  }

  private clearPollTimer() {
    if (this.pollTimer !== null) this.scheduler.clearTimeout(this.pollTimer)
    this.pollTimer = null
  }

  private clearCountdownTimer() {
    if (this.countdownTimer !== null) {
      this.scheduler.clearInterval(this.countdownTimer)
    }
    this.countdownTimer = null
  }

  private clearTimers() {
    this.clearPollTimer()
    this.clearCountdownTimer()
  }

  private schedulePoll() {
    this.clearPollTimer()
    if (
      !this.mounted ||
      !isPending(this.state.auth) ||
      this.state.pollingPaused ||
      this.statusPromise
    ) {
      return
    }
    this.pollTimer = this.scheduler.setTimeout(() => {
      this.pollTimer = null
      void this.refresh('poll')
    }, CODEX_AUTH_POLL_MS)
  }

  private startCountdown(seconds: number) {
    this.clearCountdownTimer()
    if (!this.mounted || seconds <= 0) return
    this.countdownTimer = this.scheduler.setInterval(() => {
      if (!this.mounted || !isPending(this.state.auth)) {
        this.clearCountdownTimer()
        return
      }
      const current = this.state.remainingSeconds ?? 0
      const next = Math.max(0, current - 1)
      this.update({ remainingSeconds: next })
      if (next === 0) {
        this.clearCountdownTimer()
        this.clearPollTimer()
        // 归零只触发服务端复查，不在前端推断 expired。
        void this.refresh('expiry')
      }
    }, 1_000)
  }

  private applyAuth(auth: CodexAuthResponse) {
    this.clearTimers()
    const pending = isPending(auth)
    const seconds = pending
      ? Math.max(0, Math.floor(auth.expiresInSeconds))
      : null
    this.update({
      auth,
      loading: false,
      loadError: null,
      actionError: null,
      pollFailures: 0,
      pollingPaused: false,
      remainingSeconds: seconds,
    })
    if (pending) {
      this.startCountdown(seconds ?? 0)
      this.schedulePoll()
    }
  }

  private refresh(source: RefreshSource): Promise<void> {
    if (!this.mounted) return Promise.resolve()
    if (this.statusPromise) return this.statusPromise

    this.clearPollTimer()
    const controller = new AbortController()
    this.statusAbort = controller
    if (source === 'initial' && !this.state.auth) {
      this.update({ loading: true, loadError: null })
    }

    let promise!: Promise<void>
    promise = (async () => {
      try {
        const auth = await this.service.getStatus(controller.signal)
        if (this.mounted && !controller.signal.aborted) this.applyAuth(auth)
      } catch (error) {
        if (!this.mounted || controller.signal.aborted) return
        const apiError = asApiError(error)
        if (!this.state.auth) {
          this.update({ loading: false, loadError: apiError })
          return
        }
        const failures = this.state.pollFailures + 1
        this.update({
          pollFailures: failures,
          pollingPaused: failures >= CODEX_AUTH_MAX_POLL_FAILURES,
        })
      } finally {
        if (this.statusPromise === promise) this.statusPromise = null
        if (this.statusAbort === controller) this.statusAbort = null
        this.schedulePoll()
      }
    })()

    this.statusPromise = promise
    return promise
  }

  private runAction(action: AuthAction): Promise<void> {
    if (!this.mounted) return Promise.resolve()
    if (this.actionPromise) return this.actionPromise

    const controller = new AbortController()
    this.actionAbort = controller
    this.update({ action, actionError: null })

    let promise!: Promise<void>
    promise = (async () => {
      try {
        const auth = await this.service[action](controller.signal)
        if (this.mounted && !controller.signal.aborted) this.applyAuth(auth)
      } catch (error) {
        if (!this.mounted || controller.signal.aborted) return
        const apiError = asApiError(error)
        if (
          action === 'cancel' &&
          apiError.status === 409 &&
          apiError.code === 'codex_auth_not_pending'
        ) {
          await this.refresh('conflict')
        } else {
          this.update({ actionError: apiError })
        }
      } finally {
        if (this.actionPromise === promise) this.actionPromise = null
        if (this.actionAbort === controller) this.actionAbort = null
        this.update({ action: null })
      }
    })()

    this.actionPromise = promise
    return promise
  }
}
