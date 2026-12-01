import { useRef, useState } from 'react'
import { listPublishWebhookRules, updatePublishWebhookRule } from '@/api/publishWebhooks'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import WebhookDeliveries from '@/components/settings/WebhookDeliveries'
import { notifyErrorCode } from '@/api/feishuNotify'
import { useT } from '@/i18n/context'
import type { PublishWebhookRule } from '@/types/publishWebhooks'
import { ReadState, Section, panel, small } from './shared'
import { useResource } from './useResource'

export function LegacyPublication() {
  const state = useResource(listPublishWebhookRules)
  const t = useT()
  const [candidate, select] = useState<PublishWebhookRule | null>(null)
  const [busy, working] = useState(false),
    [error, fail] = useState('')
  const heading = useRef<HTMLDivElement>(null),
    opener = useRef<HTMLElement | null>(null)
  const active = state.data?.data.filter((r) => r.enabled) ?? []
  async function disable() {
    if (!candidate || busy) return
    working(true)
    fail('')
    try {
      await updatePublishWebhookRule(candidate.id, { enabled: false })
      select(null)
      state.reload()
    } catch (e) {
      fail(notifyErrorCode(e))
    } finally {
      working(false)
    }
  }
  if (!state.loading && !state.error && !state.data?.data.length) return null
  return (
    <div ref={heading} tabIndex={-1} className={`${panel} space-y-4`}>
      <ReadState state={state} />
      {active.length > 0 && (
        <Section title={t('notifications.legacyTitle')}>
          <p className={small}>{t('notifications.legacyIntro')}</p>
          <ul className="divide-y divide-border">
            {active.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div className="min-w-0">
                  <strong className="break-words">{r.name}</strong>
                  <p className={`${small} break-all`}>
                    {r.destination_host} ·{' '}
                    {r.scope === 'project'
                      ? t('notifications.legacyScope', { id: r.project_id ?? '—' })
                      : t('notifications.legacyAll')}
                  </p>
                </div>
                <Button
                  size="sm"
                  disabled={state.loading || !!state.error}
                  onClick={(e) => {
                    opener.current = e.currentTarget
                    fail('')
                    select(r)
                  }}
                >
                  {t('notifications.legacyDisable')}
                </Button>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {!!state.data?.data.length && (
        <details>
          <summary className="cursor-pointer">{t('notifications.legacyHistory')}</summary>
          <div className="pt-3">
            <WebhookDeliveries />
          </div>
        </details>
      )}
      {candidate && (
        <Modal
          open
          title={t('notifications.legacyDisable')}
          onClose={() => {
            if (!busy) select(null)
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault()
            if (opener.current?.isConnected && !state.loading) opener.current.focus()
            else heading.current?.focus()
          }}
          footer={
            <>
              <Button disabled={busy} onClick={() => select(null)}>
                {t('notifications.cancel')}
              </Button>
              <Button variant="danger" loading={busy} onClick={() => void disable()}>
                {t('notifications.legacyDisable')}
              </Button>
            </>
          }
        >
          <p>{t('notifications.legacyConfirm', { name: candidate.name })}</p>
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
        </Modal>
      )}
    </div>
  )
}
