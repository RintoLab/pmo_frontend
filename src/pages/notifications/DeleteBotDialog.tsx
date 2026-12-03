import { useEffect, useRef, useState } from 'react'
import { ApiError } from '@/api/errors'
import { feishuNotify, notifyErrorCode, type NotifyBot } from '@/api/feishuNotify'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import { useT } from '@/i18n/context'
import { Status, small } from './shared'

type Reference = { id: string; name: string; enabled: boolean }

function references(value: unknown): Reference[] {
  if (!Array.isArray(value)) return []
  return value.filter(
    (r): r is Reference =>
      r && typeof r.id === 'string' && typeof r.name === 'string' && typeof r.enabled === 'boolean',
  )
}

export function DeleteBotDialog({
  bot,
  knownRefs,
  close,
  onRemoved,
  restoreFocus,
}: {
  bot: NotifyBot
  knownRefs: Reference[]
  close: () => void
  onRemoved: (alreadyGone: boolean) => void
  restoreFocus: (removed: boolean) => void
}) {
  const t = useT()
  const [busy, working] = useState(false)
  const [error, setError] = useState(false)
  const removed = useRef(false)
  const closeButton = useRef<HTMLButtonElement>(null)
  const [conflict, setConflict] = useState<{ rules: Reference[]; referred: boolean; inFlight: boolean }>()
  const rules = conflict?.rules ?? knownRefs
  const referred = conflict?.referred ?? rules.length > 0
  const inFlight = conflict?.inFlight ?? false
  const blocked = referred || inFlight
  useEffect(() => {
    if (blocked) closeButton.current?.focus()
  }, [blocked])
  async function remove() {
    if (busy || blocked) return
    working(true)
    setError(false)
    try {
      await feishuNotify.deleteBot(bot.id)
      removed.current = true
      onRemoved(false)
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) {
        removed.current = true
        onRemoved(true)
      } else {
        const code = notifyErrorCode(e)
        if (
          e instanceof ApiError &&
          e.status === 409 &&
          (code === 'bot_in_use' || code === 'bot_delivery_in_flight')
        ) {
          const details = (
            e.body as { error?: { details?: { rules?: unknown; in_flight?: boolean } } } | null
          )?.error?.details
          const rules = references(details?.rules)
          setConflict({
            rules,
            referred: code === 'bot_in_use' || rules.length > 0,
            inFlight: code === 'bot_delivery_in_flight' || details?.in_flight === true,
          })
        } else setError(true)
      }
    } finally {
      working(false)
    }
  }
  return (
    <Modal
      open
      title={t('notifications.deleteBotNamed', { name: bot.name })}
      onClose={() => {
        if (!busy) close()
      }}
      onCloseAutoFocus={(e) => {
        e.preventDefault()
        restoreFocus(removed.current)
      }}
      footer={
        <>
          <Button ref={closeButton} disabled={busy} onClick={close}>
            {t(blocked ? 'notifications.deleteBotClose' : 'notifications.cancel')}
          </Button>
          {!blocked && (
            <Button variant="danger" loading={busy} onClick={() => void remove()}>
              {t('notifications.deleteBot')}
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-3">
        {blocked ? (
          <>
            {referred && (
              <div role="alert">
                <p>{t('notifications.deleteBotRefs')}</p>
                <ul className="mt-2 divide-y divide-border rounded border border-border">
                  {rules.map((r) => (
                    <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                      <span className="min-w-0 break-words">{r.name}</span>
                      {r.enabled ? (
                        <span className={small}>{t('notifications.enabled')}</span>
                      ) : (
                        <Status value="disabled" />
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {inFlight && <p role="alert">{t('notifications.deleteBotInFlight')}</p>}
          </>
        ) : (
          <p>{t('notifications.deleteBotConfirm', { name: bot.name })}</p>
        )}
        {error && (
          <p role="alert" className="text-destructive">
            {t('notifications.deleteBotError')}
          </p>
        )}
      </div>
    </Modal>
  )
}
