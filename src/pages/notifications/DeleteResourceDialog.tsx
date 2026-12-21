import { useLayoutEffect, useRef, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { ApiError } from '@/api/errors'
import { notifyErrorCode } from '@/api/feishuNotify'
import { writeUncertain } from '@/api/notificationRules'
import { notificationDeleteBlockers, notifications, type DeleteBlocker } from '@/api/notifications'
import type { Target } from '@/types/notifications'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import { useT } from '@/i18n/context'

const deleteResource = {
  rule: notifications.deleteRule,
  source: notifications.deleteSource,
  target: notifications.deleteTarget,
}

type Kind = keyof typeof deleteResource
type Resource = { id: string; name: string; kind?: Target['kind'] }
export type DeleteRequest = { id: string; name: string; kind: Kind; persistent?: boolean; opener: HTMLElement }
type DeleteError = { kind: 'conflict'; blockers: DeleteBlocker[] } |
  { kind: 'notFound' | 'failed' | 'unknown' | 'verifiedAbsent' | 'verifiedPresent' }

export function DeleteResourceButton({ kind, resource, disabled, onDelete }: {
  kind: Kind
  resource: Resource
  disabled: boolean
  onDelete: (request: DeleteRequest) => void
}) {
  const t = useT()
  return (
    <Button size="sm" variant="ghost" disabled={disabled}
      className={resource.kind === 'persistent' ? 'max-sm:min-h-11' : undefined}
      aria-label={t(`notifications.deleteTitle.${kind}`, { name: resource.name })}
      onClick={(e) => onDelete({ id: resource.id, name: resource.name, kind,
        persistent: kind === 'target' && resource.kind === 'persistent', opener: e.currentTarget })}
    >
      <Trash2 aria-hidden />
      {t(`notifications.deleteAction.${kind}`)}
    </Button>
  )
}

export function DeleteResourceDialog({ request, close, onDeleted, restoreFocus, refreshTargets }: {
  request: DeleteRequest
  close: () => void
  onDeleted: () => void
  restoreFocus: (removed: boolean) => void
  refreshTargets: () => Promise<Target[] | undefined>
}) {
  const t = useT()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<DeleteError | null>(null)
  const pending = useRef(false)
  const removed = useRef(false)
  const cancel = useRef<HTMLButtonElement>(null)
  const { kind, id, name, persistent } = request
  const needsVerification = error?.kind === 'unknown'
  const cannotDelete = !!persistent && (error?.kind === 'conflict' || error?.kind === 'notFound' || error?.kind === 'verifiedAbsent')

  useLayoutEffect(() => {
    if (persistent && error && !busy) cancel.current?.focus()
  }, [persistent, error, busy])

  async function verify() {
    if (pending.current || !needsVerification) return
    pending.current = true
    setBusy(true)
    try {
      const rows = await refreshTargets()
      if (rows) setError({ kind: rows.some(target => target.id === id) ? 'verifiedPresent' : 'verifiedAbsent' })
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  async function confirm() {
    if (pending.current || cannotDelete || needsVerification) return
    pending.current = true
    setBusy(true)
    setError(null)
    try {
      await deleteResource[kind](id)
      removed.current = true
      onDeleted()
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && (!persistent || notifyErrorCode(e) === 'notification_in_use')) {
        setError({ kind: 'conflict', blockers: notificationDeleteBlockers(e) })
      } else if (e instanceof ApiError && e.status === 404) {
        setError({ kind: 'notFound' })
        if (persistent) void refreshTargets()
      } else {
        setError({ kind: persistent && writeUncertain(e) ? 'unknown' : 'failed' })
      }
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  return (
    <Modal open hideClose title={persistent ? t('notifications.deleteAction.target') : t(`notifications.deleteTitle.${kind}`, { name })}
      bodyClassName="space-y-2 [overflow-wrap:anywhere]" footerClassName="shrink-0 flex-wrap max-sm:[&_button]:min-h-11"
      headerClassName="[overflow-wrap:anywhere]"
      onClose={() => { if (!pending.current) close() }}
      onOpenAutoFocus={(e) => {
        e.preventDefault()
        cancel.current?.focus()
      }}
      onCloseAutoFocus={(e) => {
        e.preventDefault()
        const gone = removed.current || error?.kind === 'verifiedAbsent' || error?.kind === 'notFound'
        if (persistent && gone) {
          const add = document.getElementById('add-persistent-target')
          if (add && !add.matches(':disabled')) return add.focus()
        }
        restoreFocus(removed.current || (!!persistent && gone))
      }}
      footer={<>
        <Button ref={cancel} disabled={busy} onClick={close}>{t('notifications.cancel')}</Button>
        {needsVerification ? (
          <Button loading={busy} onClick={() => void verify()}>{t('notifications.persistent.verify')}</Button>
        ) : !cannotDelete && (
          <Button variant="danger" loading={busy} onClick={() => void confirm()}>
            {t(`notifications.deleteAction.${kind}`)}
          </Button>
        )}
      </>}
    >
      {persistent ? <>
        <p className="font-semibold whitespace-pre-wrap">{name}</p>
        <p>{t('notifications.persistent.deleteHint')}</p>
        <p>{t('notifications.persistent.id')} · <code dir="ltr" className="select-text">{id}</code></p>
      </> : <p>{t(`notifications.deleteConfirm.${kind}`)}</p>}
      {error && (
        <div role="alert" className="mt-3 space-y-1 text-destructive">
          <p>{t(error.kind === 'conflict' ? 'notifications.deleteConflict'
            : error.kind === 'notFound' ? 'notifications.deleteNotFound'
              : error.kind === 'unknown' ? 'notifications.persistent.deleteUnknown'
                : error.kind === 'verifiedAbsent' ? 'notifications.persistent.deleteAbsent'
                  : error.kind === 'verifiedPresent' ? 'notifications.persistent.deletePresent' : 'notifications.deleteFailed')}</p>
          {error.kind === 'conflict' && error.blockers.length > 0 && (
            <ul className="list-disc space-y-0.5 pl-5">
              {error.blockers.map(({ kind, count }) => (
                <li key={kind}>{t(`notifications.deleteBlocker.${kind}`, { n: count })}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Modal>
  )
}
