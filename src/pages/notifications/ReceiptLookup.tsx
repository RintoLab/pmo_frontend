import { useEffect, useRef, useState } from 'react'
import { ApiError } from '@/api/errors'
import { notifications } from '@/api/notifications'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Modal } from '@/components/ui/modal'
import type { MessageKey } from '@/i18n'
import { useI18n, useT } from '@/i18n/context'
import { formatDateTime } from '@/lib/format'
import type { ReceiptReport, ReceiptStatus } from '@/types/notifications'
import { EnqueuedHint, modalClass, small, Status } from './shared'

import { uuid } from '@/lib/notificationSelection'
import { EventEvidence } from './EventEvidence'
import { deliveryChannelLabel, isEnqueued } from './model'
const states: Record<string, MessageKey> = {
  pending: 'notifications.pending',
  retrying: 'notifications.retrying',
  failed: 'notifications.failed',
  matched: 'notifications.matched',
  no_match: 'notifications.noMatch',
  approval_sync: 'notifications.approvalSync',
  succeeded: 'notifications.success',
  stopped: 'notifications.stopped',
  unconfirmed: 'notifications.unknown',
  unconfirmed_no_active_job: 'notifications.noActiveJob',
}

function StatusDetails({ status, override }: { status: ReceiptStatus; override?: MessageKey }) {
  const { t, locale } = useI18n()
  return (
    <div className="flex flex-wrap items-baseline gap-x-2">
      {override === 'notifications.enqueued' ? <Status value="enqueued" /> : (
        <strong>{override ? t(override) : Object.hasOwn(states, status.state) ? t(states[status.state]) : status.state}</strong>
      )}
      {status.reason && <span className={small}>{status.reason}</span>}
      {status.next_attempt_at && (
        <span className={small}>{t('notifications.nextAttempt', { time: formatDateTime(status.next_attempt_at, locale) })}</span>
      )}
    </div>
  )
}

function ReceiptDetails({ report }: { report: ReceiptReport }) {
  const { t, locale } = useI18n()
  return (
    <section className="min-w-0 space-y-3 [overflow-wrap:anywhere]">
      <div role="status" className="space-y-1">
        <p>{t('notifications.accepted')} · <time>{formatDateTime(report.accepted_at, locale)}</time></p>
        <p className={small}>{t('notifications.receiptId')} · <code>{report.receipt_id}</code></p>
        <StatusDetails status={report.processing} />
      </div>
      <div className="border-y border-border py-3">
        <EventEvidence identity={report} showReceipt={false} />
      </div>
      {report.deliveries.length > 0 && (
        <ul className="space-y-2">
          {report.deliveries.map(row => {
            const enqueued = isEnqueued(row.channel, row.state, row.uncertain)
            const override = enqueued ? 'notifications.enqueued'
              : row.channel === 'persistent' && row.state === 'succeeded' ? 'notifications.unknown' : undefined
            return (
              <li key={row.delivery_id} className="min-w-0 space-y-1.5 rounded-md border border-border p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusDetails status={row} override={override} />
                  <span className={small}>{deliveryChannelLabel(row.channel, t)} · {t('notifications.attempts', { n: row.attempts })}</span>
                </div>
                {enqueued && <EnqueuedHint />}
                <p className={small}>
                  {t('notifications.targetId')} · <code dir="ltr" className="select-text">{row.target_id}</code>
                  <span className="block">{t('notifications.versionId')} · <code dir="ltr" className="select-text">{row.version_id}</code></span>
                </p>
                {row.uncertain && <p>{t('notifications.uncertain')}</p>}
              </li>
            )
          })}
        </ul>
      )}
      {report.accepted_event ? (
        <div>
          <h3 className="mb-2 text-sm font-semibold">{t('notifications.originalEvent')}</h3>
          <pre className="select-text rounded-md bg-muted p-3 font-mono text-xs whitespace-pre-wrap [overflow-wrap:anywhere]">
            {JSON.stringify(report.accepted_event, null, 2)}
          </pre>
        </div>
      ) : <p className={small}>{t('notifications.noOriginal')}</p>}
    </section>
  )
}

type Lookup = { state: 'idle' | 'loading' } | { state: 'error'; message: MessageKey } | { state: 'found'; report: ReceiptReport }

function ReceiptDialog({ close, opener }: { close: () => void; opener: HTMLElement }) {
  const t = useT()
  const [input, setInput] = useState('')
  const [result, setResult] = useState<Lookup>({ state: 'idle' })
  const active = useRef<AbortController | null>(null)
  useEffect(() => () => active.current?.abort(), [])

  async function lookup() {
    if (active.current) return
    const id = input.trim()
    if (!uuid.test(id)) {
      setResult({ state: 'error', message: 'notifications.invalidReceipt' })
      return
    }
    const request = new AbortController()
    active.current = request
    setResult({ state: 'loading' })
    // The shared client can turn an abort into a network error. Guard both outcomes.
    const current = () => request === active.current && !request.signal.aborted
    try {
      const report = await notifications.receipt(id, request.signal)
      if (current()) setResult({ state: 'found', report })
    } catch (error) {
      if (!current()) return
      const status = error instanceof ApiError ? error.status : 0
      setResult({
        state: 'error',
        message: status === 401 ? 'notifications.receiptUnauthorized'
          : status === 404 ? 'notifications.receiptNotFound' : 'notifications.receiptFailed',
      })
    } finally {
      if (current()) active.current = null
    }
  }

  const error = result.state === 'error' ? result.message : null
  return (
    <Modal
      open
      title={t('notifications.lookupReceipt')}
      className={modalClass}
      headerClassName="pr-12" bodyClassName="min-h-0 space-y-4 max-sm:flex-1"
      onClose={close}
      onCloseAutoFocus={(event) => {
        event.preventDefault()
        opener.focus()
      }}
    >
      <form onSubmit={(event) => { event.preventDefault(); void lookup() }}>
        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-40 flex-1 max-sm:basis-full">
            {t('notifications.receiptId')}
            <Input
              autoFocus
              autoComplete="off"
              spellCheck={false}
              value={input}
              aria-invalid={error === 'notifications.invalidReceipt'}
              aria-describedby="receipt-hint receipt-error"
              onChange={(event) => {
                active.current?.abort()
                active.current = null
                setResult({ state: 'idle' })
                setInput(event.target.value)
              }}
            />
          </label>
          <Button variant="primary" type="submit" disabled={result.state === 'loading'} aria-live="polite">
            {result.state === 'loading' ? t('common.loading') :
              t(result.state === 'found' ? 'notifications.refresh' : error ? 'notifications.lookupAgain' : 'notifications.lookup')}
          </Button>
        </div>
        <p className={`mt-2 ${small}`} id="receipt-hint">{t('notifications.receiptHint')}</p>
        <p className="text-destructive" id="receipt-error" aria-live="assertive">{error && t(error)}</p>
      </form>
      {result.state === 'found' && <ReceiptDetails report={result.report} />}
    </Modal>
  )
}

export function ReceiptLookup() {
  const t = useT()
  const [opener, setOpener] = useState<HTMLElement | null>(null)
  return (
    <>
      <Button onClick={(event) => setOpener(event.currentTarget)}>{t('notifications.lookupReceipt')}</Button>
      {opener && <ReceiptDialog opener={opener} close={() => setOpener(null)} />}
    </>
  )
}
