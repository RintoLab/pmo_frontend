import { useEffect, useId, useRef, useState } from 'react'
import { Bot, Copy } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { useI18n } from '@/i18n/context'
import { formatDateTime } from '@/lib/format'
import { feishuNotify, notifyErrorCode, type NotifyBot, type NotifyChallenge } from '@/api/feishuNotify'
import { NotifyError } from './NotifyError'
import { useExpired } from './notifyPresentation'

type Action = 'binding' | 'test' | 'setDefault' | 'revoke'
type Confirmation = { action: Exclude<Action, 'binding'>; bot: NotifyBot }
const tone = { needs_binding: 'warning', testing: 'accent', blocked: 'danger', ready: 'success' } as const

function BindingCode({ issued }: { issued: NotifyChallenge }) {
  const { t, locale } = useI18n()
  const [copyState, setCopyState] = useState<'copied' | 'failed' | null>(null)
  async function copy() {
    try {
      await navigator.clipboard.writeText(issued.code)
      setCopyState('copied')
    } catch {
      setCopyState('failed')
    }
  }
  return (
    <div className="space-y-2 rounded-md border border-border bg-muted/50 p-3">
      <p className="text-sm">{t('feishuNotify.binding.sendCode')}</p>
      <div className="flex flex-wrap items-center gap-2">
        <code className="select-all break-all rounded bg-card px-2.5 py-1 text-sm">{issued.code}</code>
        <Button size="sm" onClick={() => void copy()}>
          <Copy aria-hidden="true" />{t('feishuNotify.binding.copy')}
        </Button>
      </div>
      {copyState && <p role="status" className="text-sm">{t(`feishuNotify.binding.${copyState}`)}</p>}
      <p className="text-xs text-muted-foreground">
        {t('feishuNotify.expiresAt', { time: formatDateTime(issued.expires_at, locale) })}
      </p>
    </div>
  )
}

export function NotifyBotCard({
  bot, stale, onRefresh,
}: {
  bot: NotifyBot
  stale: boolean
  onRefresh: (updated?: NotifyBot) => void
}) {
  const { t, locale } = useI18n()
  const headingId = useId()
  const heading = useRef<HTMLHeadingElement>(null)
  const [working, setWorking] = useState<Action | null>(null)
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [issued, setIssued] = useState<(NotifyChallenge & { version: number }) | null>(null)
  const request = useRef<AbortController | null>(null)
  const pendingExpiry = bot.challenge_expires_at
  const expired = useExpired(pendingExpiry)
  const bindingActive = !!pendingExpiry && !expired
  const activeCode = bindingActive && issued?.version === bot.binding_version &&
    issued.expires_at === pendingExpiry ? issued : null

  useEffect(() => () => request.current?.abort(), [])
  useEffect(() => {
    if (issued && !activeCode) setIssued(null)
  }, [issued, activeCode])

  async function run(action: Action, target = bot) {
    if (request.current || stale) return
    const controller = new AbortController()
    request.current = controller
    setError(null)
    setWorking(action)
    try {
      if (action === 'binding') {
        const challenge = await feishuNotify.beginBinding(target, controller.signal)
        if (controller.signal.aborted) return
        setIssued({ ...challenge, version: target.binding_version })
        onRefresh({ ...target, challenge_expires_at: challenge.expires_at })
      } else {
        const updated = await feishuNotify[action](target, controller.signal)
        if (!controller.signal.aborted) onRefresh(updated)
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(notifyErrorCode(err))
        onRefresh()
      }
    } finally {
      request.current = null
      if (!controller.signal.aborted) {
        setConfirmation(null)
        setWorking(null)
      }
    }
  }

  const busy = stale || !!working
  const confirmAvailable = confirmation?.action === 'setDefault' ? bot.state === 'ready' && !bot.default
    : confirmation?.action === 'test' ? bot.test_id === confirmation.bot.test_id &&
      (bot.state === 'ready' && bot.default || bot.state === 'blocked' && bot.error_code === 'test_delivery_unknown')
    : bot.state !== 'needs_binding' && !bindingActive

  return (
    <article id={`notify-bot-${encodeURIComponent(bot.id)}`} aria-labelledby={headingId}
      className="scroll-mt-4 space-y-3 rounded-xl border border-border bg-card p-4 target:border-primary">
      <div className="flex min-w-0 items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-primary">
          <Bot className="size-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3 ref={heading} tabIndex={-1} id={headingId} className="m-0 min-w-0 break-words text-base">{bot.name}</h3>
            {bot.default && <Badge variant="accent">{t('feishuNotify.defaultBot')}</Badge>}
            <span role="status">
              <Badge variant={tone[bot.state]}>{t(`feishuNotify.bot.${bot.state}`)}</Badge>
            </span>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {t(bot.state === 'ready' && bot.default ? 'feishuNotify.bot.defaultReady' : `feishuNotify.detail.${bot.state}`)}
          </p>
          {bot.default && bot.state !== 'ready' && (
            <p className="mt-1 text-sm text-muted-foreground">{t('feishuNotify.bot.defaultUnavailable')}</p>
          )}
        </div>
      </div>
      {bot.error_code && <NotifyError code={bot.error_code} />}
      {bot.test_id && (
        <p className="break-all text-xs text-muted-foreground">
          {t('feishuNotify.testId')}{' '}<code>{bot.test_id}</code>
        </p>
      )}

      {error && <NotifyError code={error} />}

      {activeCode && <BindingCode key={activeCode.expires_at} issued={activeCode} />}
      {bindingActive && !activeCode && (
        <p role="status" className="text-sm text-muted-foreground">
          {t('feishuNotify.binding.alreadyIssued', { time: formatDateTime(pendingExpiry, locale) })}
        </p>
      )}
      <div className="flex flex-wrap gap-2 empty:hidden">
        {bot.state === 'needs_binding' && !bindingActive && (
          <Button variant="primary" loading={working === 'binding'} disabled={busy} onClick={() => void run('binding')}>
            {t('feishuNotify.binding.begin')}
          </Button>
        )}
        {bot.state === 'ready' && !bot.default && (
          <Button variant="primary" disabled={busy} onClick={() => setConfirmation({ action: 'setDefault', bot })}>
            {t('feishuNotify.setDefault')}
          </Button>
        )}
        {(bot.state === 'ready' || bot.state === 'blocked') && (
          <Button disabled={busy} loading={working === 'test'} onClick={() => {
            if ((bot.default && bot.state === 'ready') || bot.error_code === 'test_delivery_unknown') {
              setConfirmation({ action: 'test', bot })
            } else {
              void run('test')
            }
          }}>{t('feishuNotify.test')}</Button>
        )}
        {bot.state !== 'needs_binding' && !bindingActive && (
          <Button variant="ghost" disabled={busy} onClick={() => setConfirmation({ action: 'revoke', bot })}>
            {t('feishuNotify.revoke')}
          </Button>
        )}
      </div>
      {confirmation && (
        <ConfirmDialog
          open
          title={t(`feishuNotify.${confirmation.action}`)}
          danger={confirmation.action === 'revoke'}
          confirmLabel={t(confirmation.action === 'setDefault' ? 'feishuNotify.confirmDefault' : `feishuNotify.${confirmation.action}`)}
          loading={!!working}
          onCloseAutoFocus={event => {
            event.preventDefault()
            heading.current?.focus()
          }}
          onCancel={() => setConfirmation(null)}
          onConfirm={() => {
            if (!confirmAvailable || confirmation.bot.binding_version !== bot.binding_version || stale) {
              setConfirmation(null)
              setError('stale_binding')
              onRefresh()
            } else {
              void run(confirmation.action, confirmation.bot)
            }
          }}
        >
          {t(confirmation.action === 'test' && bot.error_code === 'test_delivery_unknown'
            ? 'feishuNotify.confirmUnknownDetail' : `feishuNotify.confirm.${confirmation.action}`, { name: bot.name })}
        </ConfirmDialog>
      )}
    </article>
  )
}
