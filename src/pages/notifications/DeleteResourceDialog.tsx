import { useRef, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { ApiError } from '@/api/errors'
import { notifications } from '@/api/notifications'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import { useT } from '@/i18n/context'

const deleteResource = {
  rule: notifications.deleteRule,
  source: notifications.deleteSource,
  target: notifications.deleteTarget,
}

type Kind = keyof typeof deleteResource
type Resource = { id: string; name: string }
export type DeleteRequest = Resource & { kind: Kind; opener: HTMLElement }

export function DeleteResourceButton({ kind, resource, disabled, onDelete }: {
  kind: Kind
  resource: Resource
  disabled: boolean
  onDelete: (request: DeleteRequest) => void
}) {
  const t = useT()
  return (
    <Button size="sm" variant="ghost" disabled={disabled}
      aria-label={t(`notifications.deleteTitle.${kind}`, { name: resource.name })}
      onClick={(e) => onDelete({ id: resource.id, name: resource.name, kind, opener: e.currentTarget })}
    >
      <Trash2 aria-hidden />
      {t(`notifications.deleteAction.${kind}`)}
    </Button>
  )
}

export function DeleteResourceDialog({ request, close, onDeleted, restoreFocus }: {
  request: DeleteRequest
  close: () => void
  onDeleted: () => void
  restoreFocus: (removed: boolean) => void
}) {
  const t = useT()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef(false)
  const removed = useRef(false)
  const cancel = useRef<HTMLButtonElement>(null)
  const { kind, id, name } = request

  async function confirm() {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      await deleteResource[kind](id)
      removed.current = true
      onDeleted()
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        // The notification API only returns display-safe prose in this error envelope.
        const message = (e.body as { error?: { message?: unknown } } | null)?.error?.message
        setError(typeof message === 'string' && message.trim() ? message : t('notifications.deleteConflict'))
      } else {
        setError(t(e instanceof ApiError && e.status === 404
          ? 'notifications.deleteNotFound' : 'notifications.deleteFailed'))
      }
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  return (
    <Modal open hideClose title={t(`notifications.deleteTitle.${kind}`, { name })}
      headerClassName="[overflow-wrap:anywhere]"
      onClose={() => { if (!pending.current) close() }}
      onOpenAutoFocus={(e) => {
        e.preventDefault()
        cancel.current?.focus()
      }}
      onCloseAutoFocus={(e) => {
        e.preventDefault()
        restoreFocus(removed.current)
      }}
      footer={<>
        <Button ref={cancel} disabled={busy} onClick={close}>{t('notifications.cancel')}</Button>
        <Button variant="danger" loading={busy} onClick={() => void confirm()}>
          {t(`notifications.deleteAction.${kind}`)}
        </Button>
      </>}
    >
      <p>{t(`notifications.deleteConfirm.${kind}`)}</p>
      {error && <p role="alert" className="mt-3 break-words text-destructive">{error}</p>}
    </Modal>
  )
}
