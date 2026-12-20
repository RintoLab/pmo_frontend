import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Modal } from '@/components/ui/modal'
import { useT } from '@/i18n/context'
import { persistentChannelName } from '@/lib/persistentChannelName'
import type { Target } from '@/types/notifications'
import { DeleteResourceButton, type DeleteRequest } from './DeleteResourceDialog'
import { panel, Section, small, Status } from './shared'
import type { PersistentTargetCreation } from './usePersistentTargetCreation'

export function PersistentTargets({ channels, stale, readError, creation, reload, onDelete }: {
  channels: Target[]
  stale: boolean
  readError: string
  creation: PersistentTargetCreation
  reload: () => void
  onDelete: (request: DeleteRequest) => void
}) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const opener = useRef<HTMLButtonElement>(null)
  const nameInput = useRef<HTMLInputElement>(null)
  const { state } = creation
  const editing = state.kind === 'editing'
  const canVerify = state.kind === 'unknown' || state.kind === 'notFound'
  const busy = state.kind === 'saving' || (state.kind === 'unknown' && state.checking)
  const modalOpen = open && state.kind !== 'created' && state.kind !== 'matched'
  const bytes = 'rawName' in state ? persistentChannelName(state.rawName).bytes : 0
  const currentId = state.kind === 'created' || state.kind === 'matched' ? state.target.id : undefined
  const listed = !stale && channels.some(row => row.id === currentId)
  function openCreate() {
    creation.begin()
    setOpen(true)
  }
  function close() {
    if (busy) return
    if (!editing || !state.rawName || window.confirm(t('notifications.discard'))) {
      if (editing) creation.edit('')
      setOpen(false)
    }
  }
  return (
    <Section title={t('notifications.persistent.title')} action={
      <Button ref={opener} disabled={(stale && !canVerify) || busy} onClick={openCreate}>
        {t(canVerify ? 'notifications.persistent.verify' : 'notifications.persistent.add')}
      </Button>
    }>
      <p className={small}>{t('notifications.persistent.hint')}</p>
      {canVerify && !modalOpen && <p role="status">{t('notifications.persistent.pending', { name: state.rawName })}</p>}
      {state.kind === 'created' && (
        <div role="status">
          <p>{t(listed ? 'notifications.persistent.created' : 'notifications.persistent.createdUnlisted')}</p>
          <code className="break-all">{state.target.id}</code>{' '}
          {!listed && <Button size="sm" onClick={reload}>{t('notifications.refresh')}</Button>}
        </div>
      )}
      {state.kind === 'matched' && <p role="status">{t('notifications.persistent.matched')} <code>{state.target.id}</code></p>}
      {!stale && !channels.length && <p className={small}>{t('notifications.noTargets')}</p>}
      <div className="grid gap-3 min-[980px]:grid-cols-2">
        {channels.map(channel => <ChannelCard key={channel.id} channel={channel} stale={stale} onDelete={onDelete} />)}
      </div>
      {modalOpen && (
        <Modal open title={t(canVerify ? 'notifications.persistent.verify' : 'notifications.persistent.add')}
          onClose={close}
          onCloseAutoFocus={(e) => { e.preventDefault(); opener.current?.focus() }}
          footer={<>
            <Button disabled={busy} onClick={close}>{t(canVerify ? 'notifications.persistent.later' : 'notifications.cancel')}</Button>
            {state.kind === 'unknown' ? (
              <Button variant="primary" loading={busy} onClick={() => void creation.verify()}>{t('notifications.persistent.verify')}</Button>
            ) : state.kind === 'notFound' ? (
              <Button variant="primary" onClick={event => {
                // This control becomes the submit button on the next render.
                event.preventDefault()
                creation.backToEditing()
              }}>{t('notifications.backToEdit')}</Button>
            ) : (
              <Button variant="primary" type="submit" form="persistent-target-form" loading={busy} disabled={stale}>
                {t('notifications.saveTarget')}
              </Button>
            )}
          </>}
        >
          {canVerify ? (
            <>
              <p role="status">{t(state.kind === 'unknown' ? 'notifications.persistent.pending' : 'notifications.persistent.notFound', { name: state.rawName })}</p>
              {state.kind === 'unknown' && readError && <p role="alert">
                {t(readError === 'unauthorized' ? 'notifications.persistent.unauthorized' : 'notifications.persistent.verifyFailed')}
              </p>}
            </>
          ) : (
            <form id="persistent-target-form" onSubmit={event => {
              event.preventDefault()
              if (!stale) void creation.submit().then(() => nameInput.current?.focus())
            }}>
              <label>
                {t('notifications.persistent.name')}
                <Input ref={nameInput} autoFocus autoComplete="off" value={state.rawName} disabled={busy}
                  aria-invalid={editing && (state.error === 'nameTaken' || state.error === 'invalidName')}
                  onChange={event => creation.edit(event.target.value)} />
              </label>
              <p className={small}>{t('notifications.persistent.bytes', { n: bytes })}</p>
              {editing && state.error && <p role="alert">{t(`notifications.persistent.${state.error}`)}</p>}
            </form>
          )}
        </Modal>
      )}
    </Section>
  )
}

function ChannelCard({ channel, stale, onDelete }: { channel: Target; stale: boolean; onDelete: (request: DeleteRequest) => void }) {
  const t = useT()
  const code = useRef<HTMLElement>(null)
  const [copy, setCopy] = useState<'copied' | 'manual'>()
  async function copyId() {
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
    <article className={`${panel} space-y-2`} aria-label={channel.name}>
      <h3 className="break-all">{channel.name}</h3>
      {!stale && <><Status value={channel.ready ? 'ready' : 'unavailable'} />
        {channel.ruleCount !== undefined && <p className={small}>{t('notifications.refCount', { n: channel.ruleCount })}</p>}</>}
      <code className="break-all" ref={code}>{channel.id}</code>
      <div>
        <Button size="sm" onClick={() => void copyId()}>{t('notifications.persistent.copy')}</Button>
        <DeleteResourceButton kind="target" resource={channel} disabled={stale} onDelete={onDelete} />
      </div>
      {copy && <p role="status">{t(`notifications.persistent.${copy}`)}</p>}
    </article>
  )
}
