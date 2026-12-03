import { useId, useRef, useState, type MouseEventHandler } from 'react'
import { Copy, FileText, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Modal } from '@/components/ui/modal'
import { notifyErrorCode } from '@/api/feishuNotify'
import { useT } from '@/i18n/context'
import {
  eventKey, eventName, giteaSource, inboundSourceName, sourceName, type EventKey, type InboundSource,
} from './model'
import { DeleteResourceButton, type DeleteRequest } from './DeleteResourceDialog'
import { Section, panel, small } from './shared'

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

function SupportedEvents({ events }: { events: EventKey[] }) {
  const t = useT()
  if (!events.length) return <p className={small}>{t('notifications.noEvents')}</p>
  return (
    <ul className="flex flex-wrap gap-2">
      {events.map((e) => (
        <li key={eventKey(e)} title={e.type} className="min-w-0">
          <Badge variant="muted" className="max-w-full whitespace-normal break-words">
            <FileText aria-hidden className="size-3.5" />
            {eventName(e, t)}
          </Badge>
        </li>
      ))}
    </ul>
  )
}

export function Sources({
  sources,
  catalog,
  add,
  ready,
  onDelete,
}: {
  sources?: InboundSource[]
  catalog?: EventKey[]
  add: MouseEventHandler<HTMLButtonElement>
  ready: boolean
  onDelete: (request: DeleteRequest) => void
}) {
  const t = useT()
  const otherEvents = (catalog ?? []).filter((e) => e.source !== giteaSource)
  return (
    <>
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
          <div className="grid gap-3 lg:grid-cols-2">
            {sources.map((source) => {
              const name = inboundSourceName(source, sources)
              return (
                <article key={source.id} aria-label={name} className={`${panel} space-y-3`}>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="min-w-0 [overflow-wrap:anywhere] text-sm font-semibold">{name}</h3>
                  </div>
                  {source.url ? (
                    <SourceAddress key={source.url} url={source.url} name={name} />
                  ) : (
                    <p className={small}>{t('notifications.inboundUrlUnavailable')}</p>
                  )}
                  <div className="space-y-1.5">
                    <p className={small}>{t('notifications.supportedEvents')}</p>
                    <SupportedEvents events={(catalog ?? []).filter((e) => source.events.includes(e.type))} />
                  </div>
                  <DeleteResourceButton
                    kind="source" resource={{ id: source.id, name }} disabled={!ready} onDelete={onDelete}
                  />
                </article>
              )
            })}
          </div>
        ) : (
          <EmptyState title={t('notifications.noSources')} description={t('notifications.noSourcesHint')} />
        ))}
      </Section>
      {!!otherEvents.length && (
        <Section title={t('notifications.otherSources')}>
          <div className="grid gap-3 lg:grid-cols-2">
            {[...new Set(otherEvents.map((e) => e.source))].map((source) => (
              <article key={source} className={`${panel} space-y-2`}>
                <h3 className="text-sm font-semibold">
                  {sourceName(source)}{' '}
                  <span className={`${small} font-normal`}>
                    {t(source === 'pmo' ? 'notifications.internal' : 'notifications.external')}
                  </span>
                </h3>
                <SupportedEvents events={otherEvents.filter((e) => e.source === source)} />
              </article>
            ))}
          </div>
        </Section>
      )}
    </>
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
