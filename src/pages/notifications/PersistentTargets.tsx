import { useLayoutEffect, useRef, useState, type Ref } from 'react'
import { ArrowRight, Copy, Database, Plus } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Modal } from '@/components/ui/modal'
import { useT } from '@/i18n/context'
import { persistentChannelName } from '@/lib/persistentChannelName'
import type { PersistentTarget } from '@/types/notifications'
import { DeleteResourceButton, type DeleteRequest } from './DeleteResourceDialog'
import { panel, Section, small, Status } from './shared'
import type { PersistentTargetCreation } from './usePersistentTargetCreation'

const notice = 'space-y-1 rounded-md border border-primary/25 bg-primary/5 p-3 [overflow-wrap:anywhere]'
const touch = 'max-sm:min-h-11 whitespace-normal'

export function PersistentTargets({ channels, stale, readError, creation, reload, onDelete }: {
  channels: PersistentTarget[]
  stale: boolean
  readError: string
  creation: PersistentTargetCreation
  reload: () => void
  onDelete: (request: DeleteRequest) => void
}) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const opener = useRef<HTMLButtonElement>(null)
  const result = useRef<HTMLDivElement>(null)
  const card = useRef<HTMLElement>(null)
  const { state } = creation
  const canVerify = state.kind === 'unknown' || state.kind === 'notFound'
  const completed = state.kind === 'created' || state.kind === 'matched'
  const currentId = open && completed ? state.target.id : undefined
  const listed = !stale && channels.some(row => row.id === currentId)

  // The 201 can close the dialog before the list arrives. If focus has moved
  // elsewhere since then, don't take it back when the card appears.
  useLayoutEffect(() => {
    if (listed && document.activeElement === result.current) card.current?.focus()
  }, [listed])

  return (
    <Section title={t('notifications.persistent.title')} action={
      <Button ref={opener} id="add-persistent-target" className={touch} disabled={(stale && !canVerify) || state.kind === 'saving'}
        onClick={() => { creation.begin(); setOpen(true) }}>
        {!canVerify && <Plus aria-hidden />}
        {t(canVerify ? 'notifications.persistent.verify' : 'notifications.persistent.add')}
      </Button>
    }>
      <div className={`${small} leading-relaxed`}>
        <p>{t('notifications.persistent.hint')}</p>
        <p>{t('notifications.persistent.retention')}</p>
      </div>
      {canVerify && !open && (
        <p className={`${notice} whitespace-pre-wrap`} role="status">
          {t(state.kind === 'unknown' ? 'notifications.persistent.pending' : 'notifications.persistent.notFound', { name: state.rawName })}
        </p>
      )}
      {open && completed && (
        <div ref={result} tabIndex={-1} role="status" className={notice}>
          <p>{t(state.kind === 'matched' ? 'notifications.persistent.matched'
            : listed ? 'notifications.persistent.created' : 'notifications.persistent.createdUnlisted')}</p>
          {!listed && <>
            <code dir="ltr" className="mr-2 select-text">{state.target.id}</code>
            <Button size="sm" disabled={stale && !readError} onClick={() => {
              result.current?.focus()
              reload()
            }}>{t('notifications.refresh')}</Button>
          </>}
        </div>
      )}
      {!stale && !channels.length && (
        <p className={`${small} rounded-md border border-dashed border-border p-4 text-center`}>{t('notifications.persistent.empty')}</p>
      )}
      <div className="grid gap-3 min-[980px]:grid-cols-2">
        {channels.map(channel => (
          <ChannelCard key={channel.id} channel={channel} stale={stale}
            cardRef={listed && channel.id === currentId ? card : undefined}
            onDelete={request => { setOpen(false); onDelete(request) }} />
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className={small}>{t('notifications.persistent.access')}</p>
        <Button asChild size="sm" className={touch}>
          <Link to="/notifications" replace>{t('notifications.persistent.rules')} <ArrowRight aria-hidden /></Link>
        </Button>
      </div>
      {open && !completed && (
        <CreateDialog creation={creation} stale={stale} readError={readError} close={() => setOpen(false)}
          restoreFocus={() => (card.current ?? result.current ?? opener.current)?.focus()} />
      )}
    </Section>
  )
}

function CreateDialog({ creation, stale, readError, close, restoreFocus }: {
  creation: PersistentTargetCreation
  stale: boolean
  readError: string
  close: () => void
  restoreFocus: () => void
}) {
  const t = useT()
  const { state } = creation
  const nameInput = useRef<HTMLInputElement>(null)
  const next = useRef<HTMLButtonElement>(null)
  const composing = useRef(false)
  const checking = state.kind === 'unknown' || state.kind === 'notFound'
  const busy = state.kind === 'saving' || (state.kind === 'unknown' && state.checking)
  const error = state.kind === 'editing' ? state.error : undefined
  const rawName = 'rawName' in state ? state.rawName : ''
  const { bytes, valid } = persistentChannelName(rawName)
  const invalid = error === 'nameTaken' || error === 'invalidName' || (!!rawName && !valid)

  useLayoutEffect(() => {
    if (busy) return
    if (checking) next.current?.focus()
    else if (error) {
      nameInput.current?.focus()
      if (error === 'nameTaken') nameInput.current?.select()
    }
  }, [busy, checking, error])

  function cancel() {
    if (busy || (!checking && rawName && !window.confirm(t('notifications.discard')))) return
    if (!checking) creation.edit('')
    close()
  }
  return (
    <Modal open title={t(checking ? 'notifications.persistent.verify' : 'notifications.persistent.add')}
      onClose={cancel} headerClassName="pr-12" footerClassName="shrink-0 flex-wrap"
      onCloseAutoFocus={event => { event.preventDefault(); restoreFocus() }}
      footer={<>
        <Button className={touch} disabled={busy} onClick={cancel}>
          {t(checking ? 'notifications.persistent.later' : 'notifications.cancel')}
        </Button>
        {checking ? (
          <Button ref={next} className={touch} variant="primary" loading={busy} onClick={event => {
            // Returning to the form must not activate its submit button.
            event.preventDefault()
            if (state.kind === 'unknown') void creation.verify()
            else creation.backToEditing()
          }}>{t(state.kind === 'unknown' ? 'notifications.persistent.verify' : 'notifications.backToEdit')}</Button>
        ) : (
          <Button className={touch} variant="primary" type="submit" form="persistent-target-form" loading={busy} disabled={stale}>
            {t('notifications.saveTarget')}
          </Button>
        )}
      </>}
    >
      {checking ? (
        <div className="space-y-3 [overflow-wrap:anywhere]">
          <p role="status" className="whitespace-pre-wrap">
            {t(state.kind === 'unknown' ? 'notifications.persistent.pending' : 'notifications.persistent.notFound', { name: rawName })}
          </p>
          {state.kind === 'unknown' && readError && <p role="alert" className="text-destructive">
            {t(readError === 'unauthorized' ? 'notifications.persistent.unauthorized' : 'notifications.persistent.verifyFailed')}
          </p>}
        </div>
      ) : (
        <form id="persistent-target-form" className="space-y-2" onSubmit={event => {
          event.preventDefault()
          if (stale || composing.current) return
          if (!valid) nameInput.current?.focus()
          void creation.submit()
        }}>
          <label className="block space-y-1">
            {t('notifications.persistent.name')}
            <Input ref={nameInput} autoFocus autoComplete="off" spellCheck={false} value={rawName} disabled={busy}
              className="max-sm:min-h-11 max-sm:text-base" aria-invalid={invalid} aria-required
              aria-describedby="channel-help channel-bytes channel-error"
              onCompositionStart={() => { composing.current = true }}
              onCompositionEnd={() => { composing.current = false }}
              onChange={event => creation.edit(event.target.value)} />
          </label>
          <div className={`${small} flex flex-wrap justify-between gap-1`}>
            <p id="channel-help">{t('notifications.persistent.nameHint')}</p>
            <p id="channel-bytes">{t('notifications.persistent.bytes', { n: bytes })}</p>
          </div>
          <div id="channel-error" role="alert" className="text-destructive empty:hidden">
            {error ? t(`notifications.persistent.${error}`) : invalid && t('notifications.persistent.invalidName')}
          </div>
          <p className={small}>{t('notifications.persistent.selectRule')}</p>
        </form>
      )}
    </Modal>
  )
}

function ChannelCard({ channel, stale, onDelete, cardRef }: {
  channel: PersistentTarget
  stale: boolean
  onDelete: (request: DeleteRequest) => void
  cardRef?: Ref<HTMLElement>
}) {
  const t = useT()
  const code = useRef<HTMLElement>(null)
  const [copy, setCopy] = useState<'copied' | 'manual'>()
  async function copyId() {
    setCopy(undefined)
    try {
      await navigator.clipboard.writeText(channel.id)
      setCopy('copied')
    } catch {
      const node = code.current
      const selection = window.getSelection()
      if (node && selection) {
        const range = document.createRange()
        range.selectNodeContents(node)
        selection.removeAllRanges()
        selection.addRange(range)
      }
      setCopy('manual')
    }
  }
  return (
    <article ref={cardRef} tabIndex={-1} aria-label={channel.name}
      className={`${panel} flex flex-col gap-3 focus:outline-2 focus:outline-offset-2 focus:outline-ring [overflow-wrap:anywhere]`}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="m-0 flex min-w-0 items-baseline gap-2 text-sm whitespace-pre-wrap">
          <Database aria-hidden className="size-4 shrink-0 self-start text-primary" />
          <span className="min-w-0">{channel.name}</span>
        </h3>
        {!stale && <>
          <Status value={channel.ready ? 'ready' : 'unavailable'} />
          {channel.ruleCount !== undefined && <p className={`${small} ml-auto`}>{t('notifications.refCount', { n: channel.ruleCount })}</p>}
        </>}
      </div>
      <div>
        <p className={small}>{t('notifications.persistent.id')}</p>
        <code dir="ltr" className="block select-text" ref={code}>{channel.id}</code>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" className={touch} aria-label={t('notifications.persistent.copyNamed', { name: channel.name })}
          onClick={() => void copyId()}>
          <Copy aria-hidden />{t('notifications.persistent.copy')}
        </Button>
        <DeleteResourceButton kind="target" resource={channel} disabled={stale} onDelete={onDelete} />
      </div>
      <p role="status" className={`${small} empty:hidden`}>{copy && t(`notifications.persistent.${copy}`)}</p>
    </article>
  )
}
