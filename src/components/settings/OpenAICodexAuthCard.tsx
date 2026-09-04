import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import {
  Check,
  Copy,
  ExternalLink,
  KeyRound,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react'
import type { CodexAuthResponse } from '@/api/aiAuth'
import { ApiError } from '@/api/errors'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { useFlash } from '@/components/ui/flashContext'
import { Spinner } from '@/components/ui/spinner'
import type { MessageKey } from '@/i18n'
import { useI18n } from '@/i18n/context'
import {
  CodexAuthController,
  type CodexAuthControllerState,
} from '@/components/settings/codexAuthController'
import { isSafeVerificationUrl } from '@/components/settings/codexAuthUtils'

const FAILURE_MESSAGE_KEYS: Record<string, MessageKey> = {
  auth_failed: 'codexAuth.error.authFailed',
  auth_cancelled: 'codexAuth.error.authCancelled',
  auth_expired: 'codexAuth.error.authExpired',
  helper_unavailable: 'codexAuth.error.helperUnavailable',
  helper_crashed: 'codexAuth.error.helperCrashed',
  malformed_helper_output: 'codexAuth.error.malformedHelperOutput',
  credential_missing: 'codexAuth.error.credentialMissing',
  pi_sdk_unavailable: 'codexAuth.error.piSdkUnavailable',
  logout_failed: 'codexAuth.error.logoutFailed',
}

type PendingAuth = CodexAuthResponse & {
  status: 'pending'
  verificationUrl: string
  userCode: string
  expiresInSeconds: number
}

function hasPendingDetails(auth: CodexAuthResponse): auth is PendingAuth {
  return (
    auth.status === 'pending' &&
    'verificationUrl' in auth &&
    typeof auth.verificationUrl === 'string' &&
    'userCode' in auth &&
    typeof auth.userCode === 'string' &&
    'expiresInSeconds' in auth &&
    typeof auth.expiresInSeconds === 'number'
  )
}

function formatRemaining(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds))
  const minutes = Math.floor(safe / 60)
  const remainder = safe % 60
  return `${minutes}:${String(remainder).padStart(2, '0')}`
}

export function OpenAICodexAuthCard({
  controller: providedController,
}: {
  controller?: CodexAuthController
} = {}) {
  const { t } = useI18n()
  const flash = useFlash()
  const controller = useMemo(
    () => providedController ?? new CodexAuthController(),
    [providedController],
  )
  const state = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot,
  )
  const [logoutOpen, setLogoutOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const copiedTimerRef = useRef<ReturnType<typeof globalThis.setTimeout> | null>(
    null,
  )

  useEffect(() => {
    controller.mount()
    return () => controller.unmount()
  }, [controller])

  useEffect(
    () => () => {
      if (copiedTimerRef.current !== null) {
        globalThis.clearTimeout(copiedTimerRef.current)
      }
    },
    [],
  )

  async function copyCode(code: string) {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable')
      await navigator.clipboard.writeText(code)
      setCopied(true)
      flash.success(t('codexAuth.copySuccess'), { duration: 2_000 })
      if (copiedTimerRef.current !== null) {
        globalThis.clearTimeout(copiedTimerRef.current)
      }
      copiedTimerRef.current = globalThis.setTimeout(() => setCopied(false), 2_000)
    } catch {
      flash.error(t('codexAuth.copyFailed'))
    }
  }

  function openVerificationUrl(url: string) {
    if (!isSafeVerificationUrl(url)) {
      flash.error(t('codexAuth.invalidVerificationUrl'))
      return
    }
    const opened = window.open(url, '_blank', 'noopener,noreferrer')
    if (opened) opened.opener = null
  }

  async function confirmLogout() {
    await controller.logout()
    if (!controller.getSnapshot().actionError) setLogoutOpen(false)
  }

  return (
    <>
      <CodexAuthCardView
        state={state}
        copied={copied}
        onStart={() => void controller.start()}
        onCancel={() => void controller.cancel()}
        onRefresh={() => void controller.refreshManually()}
        onOpenVerification={openVerificationUrl}
        onCopy={(code) => void copyCode(code)}
        onRequestLogout={() => setLogoutOpen(true)}
      />
      <ConfirmDialog
        open={logoutOpen}
        title={t('codexAuth.logoutConfirmTitle')}
        confirmLabel={t('codexAuth.logout')}
        loading={state.action === 'logout'}
        onConfirm={() => void confirmLogout()}
        onCancel={() => setLogoutOpen(false)}
      >
        {t('codexAuth.logoutConfirmBody')}
      </ConfirmDialog>
    </>
  )
}

export function CodexAuthCardView({
  state,
  copied,
  onStart,
  onCancel,
  onRefresh,
  onOpenVerification,
  onCopy,
  onRequestLogout,
}: {
  state: CodexAuthControllerState
  copied: boolean
  onStart: () => void
  onCancel: () => void
  onRefresh: () => void
  onOpenVerification: (url: string) => void
  onCopy: (code: string) => void
  onRequestLogout: () => void
}) {
  const { t } = useI18n()
  const { auth } = state
  const status = auth?.status
  const busy = state.action !== null
  const statusLabel = auth?.authenticated
    ? t('codexAuth.authorized')
    : status === 'pending'
      ? t('codexAuth.pending')
      : status === 'expired'
        ? t('codexAuth.expired')
        : status === 'cancelled'
          ? t('codexAuth.cancelled')
          : status === 'failed'
            ? t('codexAuth.failed')
            : t('codexAuth.unauthorized')

  return (
    <section
      className="overflow-hidden rounded-xl border border-border bg-card shadow-sm"
      aria-labelledby="codex-auth-title"
    >
      <div className="flex min-h-12 flex-col gap-2 border-b border-border/70 bg-background px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-border bg-muted/35 text-primary">
            <KeyRound className="size-3.5" aria-hidden />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="codex-auth-title" className="text-[0.95rem] font-semibold text-heading">
                {t('codexAuth.title')}
              </h2>
              <Badge variant={auth?.authenticated ? 'success' : 'muted'}>
                {statusLabel}
              </Badge>
            </div>
            <p className="mt-0.5 max-w-[68ch] text-[0.78rem] leading-snug text-muted-foreground">
              {t('codexAuth.desc')}
            </p>
          </div>
        </div>
        {state.loading && !auth ? <Spinner /> : null}
      </div>

      <div className="p-3">
        {state.loadError && !auth ? (
          <Alert variant="error" title={t('codexAuth.loadFailed')}>
            {requestErrorMessage(state.loadError, t)}
            <div className="mt-2">
              <Button size="sm" onClick={onRefresh}>
                {t('common.retry')}
              </Button>
            </div>
          </Alert>
        ) : null}

        {state.actionError ? (
          <Alert className="mb-3" variant="error">
            {requestErrorMessage(state.actionError, t)}
          </Alert>
        ) : null}

        {status === 'pending' && state.pollFailures > 0 ? (
          <Alert
            className="mb-3"
            variant={state.pollingPaused ? 'warning' : 'info'}
            title={
              state.pollingPaused
                ? t('codexAuth.pollingPaused')
                : t('codexAuth.pollRetrying')
            }
          >
            {state.pollingPaused
              ? t('codexAuth.pollingPausedDesc')
              : t('codexAuth.pollRetryingDesc')}
            {state.pollingPaused ? (
              <div className="mt-2">
                <Button size="sm" onClick={onRefresh}>
                  <RefreshCw className="size-3.5" aria-hidden />
                  {t('codexAuth.refreshStatus')}
                </Button>
              </div>
            ) : null}
          </Alert>
        ) : null}

        {auth ? (
          <StatusContent
            auth={auth}
            state={state}
            busy={busy}
            copied={copied}
            onStart={onStart}
            onCancel={onCancel}
            onRefresh={onRefresh}
            onOpenVerification={onOpenVerification}
            onCopy={onCopy}
            onRequestLogout={onRequestLogout}
          />
        ) : null}
      </div>
    </section>
  )
}

function StatusContent({
  auth,
  state,
  busy,
  copied,
  onStart,
  onCancel,
  onRefresh,
  onOpenVerification,
  onCopy,
  onRequestLogout,
}: {
  auth: CodexAuthResponse
  state: CodexAuthControllerState
  busy: boolean
  copied: boolean
  onStart: () => void
  onCancel: () => void
  onRefresh: () => void
  onOpenVerification: (url: string) => void
  onCopy: (code: string) => void
  onRequestLogout: () => void
}) {
  const { t } = useI18n()

  switch (auth.status) {
    case 'pending':
      if (!hasPendingDetails(auth)) {
        return (
          <Alert variant="error">
            {t('codexAuth.error.malformedHelperOutput')}
            <div className="mt-2">
              <Button size="sm" onClick={onRefresh}>
                {t('codexAuth.refreshStatus')}
              </Button>
            </div>
          </Alert>
        )
      }
      return (
        <div className="rounded-xl border border-border bg-background p-4">
          <p className="text-[0.9rem] text-muted-foreground">
            {t('codexAuth.pendingInstructions')}
          </p>
          <dl className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
            <div className="min-w-0">
              <dt className="text-[0.78rem] font-semibold text-muted-foreground">
                {t('codexAuth.verificationUrl')}
              </dt>
              <dd
                className="mt-1 truncate font-mono text-[0.86rem] text-heading"
                dir="ltr"
                title={auth.verificationUrl}
              >
                {auth.verificationUrl}
              </dd>
            </div>
            <div>
              <dt className="text-[0.78rem] font-semibold text-muted-foreground">
                {t('codexAuth.timeRemaining')}
              </dt>
              <dd className="mt-1 font-mono text-[0.92rem] tabular-nums" aria-live="polite">
                {formatRemaining(state.remainingSeconds ?? 0)}
              </dd>
            </div>
          </dl>
          <div className="mt-4 rounded-xl border border-primary/20 bg-primary-soft px-4 py-3">
            <div className="text-[0.78rem] font-semibold text-muted-foreground">
              {t('codexAuth.userCode')}
            </div>
            <div
              className="mt-1 font-mono text-[1.4rem] font-semibold tracking-[0.16em] text-heading"
              dir="ltr"
            >
              {auth.userCode}
            </div>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button
              variant="primary"
              onClick={() => onOpenVerification(auth.verificationUrl)}
            >
              <ExternalLink className="size-4" aria-hidden />
              {t('codexAuth.openVerification')}
            </Button>
            <Button onClick={() => onCopy(auth.userCode)}>
              {copied ? (
                <Check className="size-4" aria-hidden />
              ) : (
                <Copy className="size-4" aria-hidden />
              )}
              {copied ? t('codexAuth.copied') : t('codexAuth.copyCode')}
            </Button>
            <Button
              variant="ghost"
              loading={state.action === 'cancel'}
              disabled={busy}
              onClick={onCancel}
            >
              {t('codexAuth.cancel')}
            </Button>
          </div>
        </div>
      )

    case 'completed':
      return (
        <div className="flex flex-col gap-3 rounded-xl border border-success/20 bg-success-soft/70 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2 text-success">
            <ShieldCheck className="size-5" aria-hidden />
            <span className="font-semibold">{t('codexAuth.completedDesc')}</span>
          </div>
          <Button variant="ghost" onClick={onRequestLogout} disabled={busy}>
            {t('codexAuth.logout')}
          </Button>
        </div>
      )

    case 'failed':
      return (
        <div>
          <Alert variant="error">{failureMessage(auth.error, t)}</Alert>
          <Button className="mt-3" variant="primary" onClick={onStart} loading={state.action === 'start'} disabled={busy}>
            {t('codexAuth.reauthorize')}
          </Button>
        </div>
      )

    case 'expired':
      return (
        <div>
          <Alert variant="warning">{t('codexAuth.expiredDesc')}</Alert>
          <Button className="mt-3" variant="primary" onClick={onStart} loading={state.action === 'start'} disabled={busy}>
            {t('codexAuth.getNewCode')}
          </Button>
        </div>
      )

    case 'cancelled':
      return (
        <div>
          <Alert>{t('codexAuth.cancelledDesc')}</Alert>
          <Button className="mt-3" variant="primary" onClick={onStart} loading={state.action === 'start'} disabled={busy}>
            {t('codexAuth.reauthorize')}
          </Button>
        </div>
      )

    case 'idle':
    default:
      return (
        <Button
          variant="primary"
          onClick={onStart}
          loading={state.action === 'start'}
          disabled={busy}
        >
          {t('codexAuth.connect')}
        </Button>
      )
  }
}

function failureMessage(
  code: string | undefined,
  t: ReturnType<typeof useI18n>['t'],
): string {
  const key = code ? FAILURE_MESSAGE_KEYS[code] : undefined
  return key ? t(key) : t('codexAuth.error.unknown')
}

function requestErrorMessage(
  error: ApiError,
  t: ReturnType<typeof useI18n>['t'],
): string {
  if (error.status === 503 || error.code === 'codex_auth_unavailable') {
    return t('codexAuth.error.unavailable')
  }
  return error.summary
}
