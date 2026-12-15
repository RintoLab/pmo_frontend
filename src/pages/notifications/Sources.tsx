import { useId, useRef, useState, type MouseEventHandler } from 'react'
import { Copy, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Modal } from '@/components/ui/modal'
import { notifyErrorCode } from '@/api/feishuNotify'
import { useT } from '@/i18n/context'
import { capabilitiesKnown, eventName, sourceName, inboundSourceName, type EventKey, type InboundSource } from './model'
import { DeleteResourceButton, type DeleteRequest } from './DeleteResourceDialog'
import { Section, small } from './shared'

function SourceAddress({ url, name }: { url: string; name: string }) {
  const t = useT()
  const address = useRef<HTMLDivElement>(null)
  const id = useId()
  const [feedback, setFeedback] = useState<'copied' | 'manual' | null>(null)
  const copy = async () => {
    setFeedback(null)
    try {
      await navigator.clipboard.writeText(url)
      setFeedback('copied')
    } catch {
      const node = address.current
      const selection = window.getSelection()
      if (node && selection) {
        node.focus()
        const range = document.createRange()
        range.selectNodeContents(node)
        selection.removeAllRanges()
        selection.addRange(range)
      }
      setFeedback('manual')
    }
  }
  return (
    <div className="space-y-1.5">
      <p id={id} className={small}>
        {t('notifications.inboundUrl')}
      </p>
      <div className="flex flex-wrap items-start gap-2">
        <div
          ref={address}
          role="group"
          aria-labelledby={id}
          tabIndex={-1}
          className="min-w-0 flex-[1_1_15rem] select-text rounded bg-muted px-2 py-1.5 text-xs leading-normal [overflow-wrap:anywhere] focus-visible:ring-2 focus-visible:ring-ring"
        >
          <code>{url}</code>
        </div>
        <Button size="sm" aria-label={t('notifications.copyInboundNamed', { name })} onClick={() => void copy()}>
          <Copy />
          {t('notifications.copyInbound')}
        </Button>
      </div>
      <p role="status" className={small}>
        {feedback && t(feedback === 'copied' ? 'notifications.inboundCopied' : 'notifications.inboundCopyManual')}
      </p>
    </div>
  )
}

export function Sources({
  sources,
  catalog,
  retry,
  add,
  ready,
  onDelete,
}: {
  sources?: InboundSource[]
  catalog?: EventKey[]
  retry: () => void
  add: MouseEventHandler<HTMLButtonElement>
  ready: boolean
  onDelete: (request: DeleteRequest) => void
}) {
  const t = useT()
  return (
    <Section
      title={t('notifications.inboundTitle')}
      action={
        <Button variant="primary" disabled={!ready} onClick={add}>
          <Plus />
          {t('notifications.newSource')}
        </Button>
      }
    >
      <p className={small}>{t('notifications.inboundHint')}</p>
      {sources && (sources.length ? (
        <div className="divide-y divide-border border-y border-border">
          {sources.map((source) => {
            const name = inboundSourceName(source, sources)
            return (
              <article key={source.id} aria-label={name} className="min-w-0 space-y-2 px-2 py-4">
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <h3 className="min-w-0 max-w-full text-sm font-semibold [overflow-wrap:anywhere]">{name}</h3>
                  <DeleteResourceButton
                    kind="source" resource={{ id: source.id, name }} disabled={!ready} onDelete={onDelete}
                  />
                </div>
                {source.url ? (
                  <SourceAddress key={source.url} url={source.url} name={name} />
                ) : (
                  <p className={small}>{t('notifications.inboundUrlUnavailable')}</p>
                )}
                {catalog && capabilitiesKnown(catalog, source) ? (
                  <div className="grid gap-1 text-xs leading-relaxed text-muted-foreground sm:grid-cols-[auto_1fr] sm:gap-x-4">
                    <strong className="row-span-2 font-medium text-foreground">{t('notifications.capabilities')}</strong>
                    {['external/gitea', 'external/multica'].map(protocol => (
                      <p key={protocol}>{sourceName(protocol)} · {catalog.filter(e => e.source === protocol)
                        .map(e => eventName(e, t)).join(' · ')}</p>
                    ))}
                  </div>
                ) : <p className="flex flex-wrap items-center gap-2 text-xs">
                  {t('notifications.capabilityUnknown')}
                  <Button size="sm" onClick={retry}>{t('notifications.retryRead')}</Button>
                </p>}
              </article>
            )
          })}
        </div>
      ) : (
        <EmptyState title={t('notifications.noSources')} description={t('notifications.noSourcesHint')} />
      ))}
    </Section>
  )
}

export function SourceEditor({ close, opener, save }: {
  close: () => void
  opener: HTMLElement | null
  save: (name: string) => Promise<void>
}) {
  const t = useT()
  const id = useId()
  const submitting = useRef(false)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = async () => {
    if (!name.trim() || submitting.current) return
    submitting.current = true
    setBusy(true)
    setError('')
    try {
      await save(name.trim())
      close()
    } catch (e) {
      setError(notifyErrorCode(e))
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }
  return (
    <Modal
      open
      title={t('notifications.newSource')}
      headerExtra={<p className={small}>{t('notifications.sourceEditorHint')}</p>}
      onClose={() => {
        if (!submitting.current) close()
      }}
      onCloseAutoFocus={(e) => {
        e.preventDefault()
        opener?.focus()
      }}
      footer={
        <>
          <Button disabled={busy} onClick={close}>{t('notifications.cancel')}</Button>
          <Button variant="primary" type="submit" form={id} disabled={!name.trim()} loading={busy}>
            {t('notifications.createSource')}
          </Button>
        </>
      }
    >
      <form
        id={id}
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <label className="block space-y-1">
          <span>{t('notifications.sourceName')}</span>
          <Input
            autoFocus
            required
            value={name}
            disabled={busy}
            aria-invalid={error === 'invalid_fields'}
            aria-describedby={error === 'invalid_fields' ? `${id}-error` : undefined}
            onChange={(e) => {
              setName(e.target.value)
              setError('')
            }}
          />
        </label>
        {error && (
          <p id={`${id}-error`} role="alert" className="text-destructive">
            {t(error === 'invalid_fields' ? 'notifications.sourceInvalidName' : 'notifications.sourceCreateError')}
          </p>
        )}
      </form>
    </Modal>
  )
}
