import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Bot, ExternalLink, QrCode } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Modal } from '@/components/ui/modal'
import { useI18n } from '@/i18n/context'
import { formatDateTime } from '@/lib/format'
import { useNotifyRegistration } from './useNotifyRegistration'
import { NotifyError } from './NotifyError'
import { safeVerificationUrl, useExpired } from './notifyPresentation'
import type { NotifyRegistration } from '@/api/feishuNotify'

function ScanCode({ url }: { url: string }) {
  const { t } = useI18n()
  const [image, setImage] = useState<string | null>()
  useEffect(() => {
    let active = true
    void import('qrcode').then(({ toDataURL }) =>
      toDataURL(url, { width: 440, margin: 4, errorCorrectionLevel: 'M' }),
    ).then(
      data => { if (active) setImage(data) },
      () => { if (active) setImage(null) },
    )
    return () => { active = false }
  }, [url])

  if (image === null) return <p role="status">{t('feishuNotify.qrUnavailable')}</p>
  if (!image) return <div role="status" className="text-sm text-muted-foreground">{t('common.loading')}</div>
  return <img src={image} width={220} height={220} alt={t('feishuNotify.qrAlt')}
    className="h-auto max-w-full rounded-md border border-border bg-white" />
}

function ScanInstructions({ session }: { session: NotifyRegistration }) {
  const { t, locale } = useI18n()
  const expired = useExpired(session.expires_at)
  const url = safeVerificationUrl(session.verification_url)

  return (
    <div className="grid items-center gap-4 sm:grid-cols-[auto_minmax(0,1fr)]">
      {!expired && url && <ScanCode key={url} url={url} />}
      <div className="space-y-3">
        <div className="space-y-1">
          <p className="break-words font-semibold text-heading">{session.name}</p>
          <p className="text-sm text-muted-foreground" role="status">
            {t(expired ? 'feishuNotify.registration.checkingExpiry' : 'feishuNotify.scanInstructions')}
          </p>
          {!expired && (
            <p className="text-sm text-muted-foreground">
              {t('feishuNotify.expiresAt', { time: formatDateTime(session.expires_at, locale) })}
            </p>
          )}
        </div>
        {!expired && (url ? (
          <Button asChild size="sm">
            <a href={url} target="_blank" rel="noopener noreferrer">
              {t('feishuNotify.openFeishu')} <ExternalLink aria-hidden="true" />
            </a>
          </Button>
        ) : <p role="alert" className="text-sm text-destructive">{t('feishuNotify.invalidQrUrl')}</p>)}
      </div>
    </div>
  )
}

export function NotifyRegistrationDialog({
  close, opener, onRegistered, registeredBot,
}: {
  close: () => void
  opener: HTMLElement | null
  onRegistered: () => void
  registeredBot: (id: string) => ReactNode
}) {
  const { t } = useI18n()
  const registration = useNotifyRegistration(onRegistered)

  return (
    <Modal
      open
      title={
        <span className="flex items-center gap-2">
          <Bot className="size-4" />
          {t('notifications.addBot')}
        </span>
      }
      onClose={() => {
        registration.abandon()
        close()
      }}
      onCloseAutoFocus={(event) => {
        event.preventDefault()
        opener?.focus()
      }}
      className="sm:max-w-[640px]"
      headerExtra={<p className="mt-2 rounded-md bg-muted p-2 text-sm">{t('notifications.steps')}</p>}
    >
      <NotifyRegistrationPanel registration={registration} registeredBot={registeredBot} />
    </Modal>
  )
}

function NotifyRegistrationPanel({
  registration, registeredBot,
}: {
  registration: ReturnType<typeof useNotifyRegistration>
  registeredBot: (id: string) => ReactNode
}) {
  const { t } = useI18n()
  const nameId = useId()
  const heading = useRef<HTMLHeadingElement>(null)
  const [name, setName] = useState('')
  const { session, restoring, readError, startError, starting, start, retry } = registration

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (name.trim() && await start(name)) {
      setName('')
      heading.current?.focus()
    }
  }

  return (
    <section aria-labelledby="notify-registration" className="rounded-xl border border-border bg-card p-4 sm:p-5">
      <div className="mb-4 flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-primary">
          <QrCode className="size-4" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h2 ref={heading} tabIndex={-1} id="notify-registration" className="m-0 text-base">
            {t('feishuNotify.registrationTitle')}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">{t('feishuNotify.registrationIntro')}</p>
        </div>
      </div>

      {restoring && !readError && <p role="status" className="text-sm">{t('feishuNotify.restoring')}</p>}
      {session?.state === 'pending' && <ScanInstructions session={session} />}
      {session && session.state !== 'pending' && (
        <div className="mb-4 space-y-2 rounded-md border border-border bg-muted/50 px-3 py-2.5">
          <p role="status" className="break-words text-sm">
            <strong>{session.name}</strong>{' · '}<span>{t(`feishuNotify.registration.${session.state}`)}</span>
          </p>
          {session.state === 'registered' && session.bot_id && registeredBot(session.bot_id)}
          {session.state === 'failed' && session.error_code && <NotifyError code={session.error_code} />}
        </div>
      )}

      {readError && (
        <div className="my-3 space-y-2">
          <NotifyError code={readError} />
          {(restoring || session?.state === 'pending') && (
            <Button size="sm" onClick={retry}>{t('feishuNotify.checkRegistration')}</Button>
          )}
        </div>
      )}

      {!restoring && session?.state !== 'pending' && (
        <form className="space-y-3" onSubmit={event => void submit(event)}>
          {startError && <NotifyError code={startError} />}
          <div className="flex flex-wrap items-end gap-2 sm:gap-3">
            <div className="min-w-0 flex-1 basis-52">
              <label htmlFor={nameId} className="mb-1 block text-sm font-medium">{t('feishuNotify.name')}</label>
              <Input id={nameId} value={name} placeholder={t('feishuNotify.namePlaceholder')}
                onChange={event => setName(event.target.value)} maxLength={60}
                required disabled={starting} />
            </div>
            <Button variant="primary" type="submit" loading={starting} disabled={!name.trim()}>
              {t(session && session.state !== 'registered' ? 'feishuNotify.restart' : 'feishuNotify.create')}
            </Button>
          </div>
        </form>
      )}
    </section>
  )
}
