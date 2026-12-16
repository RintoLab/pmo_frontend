import { Copy } from 'lucide-react'
import { Component, createRef, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { mcpTokens } from '@/api/mcpTokens'
import { InlineMarkdown } from '@/components/docs/InlineMarkdown'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { DialogDescription } from '@/components/ui/dialog'
import { Modal } from '@/components/ui/modal'
import { useT } from '@/i18n/context'
import { CapabilityPicker } from './CapabilityPicker'
import { useCapabilitySelection } from './useCapabilitySelection'
import { useCopy } from './copy'
import { Risk } from './Review'
import { project, sameKeys, selection } from './permissions'
import { actorFor, denied, readSnapshot, sameDirectory, sameSubject, timeout, type Snapshot } from './snapshot'
import type { tokenActors } from './tokenActors'
import { tokenError } from './tokenError'

type OptionsProps = { loadingProfiles: boolean; children: ReactNode }

// Measure before React inserts the bios. A layout effect alone would already
// see the expanded rows and lose the user's position.
class ActorOptions extends Component<OptionsProps> {
  private list = createRef<HTMLDivElement>()
  private navigatingByKey = false
  private pressed: { pointerId: number; radio: HTMLInputElement } | null = null

  private release = ({ pointerId }: { pointerId: number }) => {
    if (this.pressed?.pointerId === pointerId) this.pressed = null
  }

  getSnapshotBeforeUpdate(previous: OptionsProps) {
    const list = this.list.current
    if (!list || !previous.loadingProfiles || this.props.loadingProfiles) return null
    // Auto-focus stays on the first radio even when the user scrolls away.
    // Anchor the whole hovered label unless the keyboard moved the selection last.
    const hovered = list.querySelector<HTMLInputElement>('label:hover input')
    const active = list.querySelector<HTMLInputElement>('input:focus, input:checked')
    const visible = (input: HTMLInputElement) => input.offsetTop >= list.scrollTop &&
      input.offsetTop + input.offsetHeight <= list.scrollTop + list.clientHeight
    const current = active && visible(active) ? active : null
    // A touch has no hover, and the browser can hit-test the eventual click
    // again on release. Keep the pressed label under the finger until then.
    const radio = this.pressed?.radio ?? (this.navigatingByKey ? current ?? hovered : hovered ?? current) ??
      Array.from(list.querySelectorAll('input')).find(visible)
    return { height: list.offsetHeight, radio, top: radio ? radio.offsetTop - list.scrollTop : 0 }
  }

  componentDidUpdate(_previous: OptionsProps, _state: unknown, snapshot: ReturnType<ActorOptions['getSnapshotBeforeUpdate']>) {
    const list = this.list.current
    if (!list || !snapshot) return
    // Preserve the viewport, not a row height: long bios stay in the same scrollable list.
    list.style.height = `${snapshot.height}px`
    if (snapshot.radio) list.scrollTop = snapshot.radio.offsetTop - snapshot.top
  }

  render() {
    return (
      <div ref={this.list} className="relative max-h-52 overflow-y-auto rounded-md border border-input [overflow-anchor:none]"
        onKeyDown={() => { this.navigatingByKey = true }}
        onPointerMove={() => { this.navigatingByKey = false }}
        onPointerDown={event => {
          this.navigatingByKey = false
          if (!event.isPrimary || event.pointerType === 'mouse' || !(event.target instanceof Element)) return
          const radio = event.target.closest('label')?.querySelector('input')
          if (radio) this.pressed = { pointerId: event.pointerId, radio }
        }}
        onPointerUp={this.release}
        onPointerCancel={this.release}
        onLostPointerCapture={this.release}
        onWheel={() => { this.navigatingByKey = false }}>
        {this.props.children}
      </div>
    )
  }
}

export function IssueTokenDialog({ data, actorInfo, loadingProfiles, close, restoreFocus, unauthorized }: {
  loadingProfiles: boolean
  data: Snapshot
  actorInfo: ReturnType<typeof tokenActors>
  close: () => void
  restoreFocus: (event: Event) => void
  unauthorized: () => void
}) {
  const t = useT()
  const { copy } = useCopy()
  const formId = useId()
  const [actor, setActor] = useState('')
  const { changes, editor } = useCapabilitySelection()
  const selected = selection([], data.cells, changes)
  const value = project([], selected, data.cells)
  const [stage, setStage] = useState<'edit' | 'review' | 'discard'>('edit')
  const cancel = useRef<HTMLButtonElement>(null)
  const issueButton = useRef<HTMLButtonElement>(null)
  const returning = useRef(false)
  const subject = actorFor(data, actor)
  const catalog = data.catalog
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<ReturnType<typeof tokenError> | null>(null)
  // Only this mounted dialog owns the plaintext. Do not pass it to the list,
  // router, flash messages, or a query/cache abstraction.
  const [secret, setSecret] = useState<string | null>(null)
  const [copyResult, setCopyResult] = useState<'copied' | 'manual' | null>(null)
  const request = useRef<AbortController | null>(null)
  const firstField = useRef<HTMLInputElement>(null)
  const secretInput = useRef<HTMLTextAreaElement>(null)
  const revealHeading = useRef<HTMLHeadingElement>(null)
  const nameCounts = new Map<string, number>()
  for (const entry of catalog.actors) nameCounts.set(entry.name, (nameCounts.get(entry.name) ?? 0) + 1)
  const actorGroups = (['human', 'agent'] as const).map((kind) => ({
    kind,
    entries: catalog.actors.filter(entry => entry.kind === kind && actorFor(data, entry.id)),
  }))

  // McpTokensPage unmounts every dialog synchronously on pagehide, including bfcache.
  useEffect(() => () => request.current?.abort(), [])

  useEffect(() => {
    if (secret !== null) revealHeading.current?.focus()
  }, [secret])

  useEffect(() => {
    if (stage !== 'edit') {
      cancel.current?.closest('[role="dialog"]')?.querySelector('[data-slot="dialog-body"]')?.scrollTo(0, 0)
      returning.current = true
      cancel.current?.focus()
    } else if (returning.current) {
      returning.current = false
      if (issueButton.current && !issueButton.current.disabled) issueButton.current.focus()
      else firstField.current?.focus()
    }
  }, [stage])

  function back() {
    if (request.current) return
    if (secret || error) return close()
    if (stage !== 'edit') return setStage('edit')
    if (actor || changes.size) return setStage('discard')
    close()
  }

  async function submit() {
    if (!subject || stage !== 'review' || request.current || secret || error) return
    const controller = new AbortController()
    request.current = controller
    setPending(true)
    let sent = false
    try {
      const fresh = await readSnapshot(controller.signal)
      if (!sameDirectory(data, fresh) || !sameSubject(data, fresh, actor)) throw new Error('Review expired')
      if (controller.signal.aborted) return
      sent = true
      const result = await mcpTokens.issue({ actor_id: actor, capability_keys: selected,
        catalog_version: catalog.catalog_version }, timeout(controller.signal))
      if (controller.signal.aborted) return
      const issued = result.credential
      // A write restriction prevents a later replacement, not a verified initial reveal.
      if (issued.actor.id !== actor || issued.actor.name !== subject.name || fresh.byId.has(issued.id) ||
          issued.status !== 'active' || issued.unknown_capability_keys.length ||
          (issued.write_block !== null && issued.write_block !== 'restricted') ||
          issued.retired_capability_keys.length || issued.grant_revision !== '1' ||
          !sameKeys(issued.capability_keys, selected)) throw new Error('Unexpected issuance receipt')
      setSecret(result.token)
    } catch (cause) {
      if (controller.signal.aborted) return
      if (denied(cause)) unauthorized()
      else setError(sent ? tokenError(cause, 'issue') : 'mcpTokens.readFailed')
    } finally {
      request.current = null
      if (!controller.signal.aborted) setPending(false)
    }
  }

  const copySecret = async () => {
    if (secret === null) return
    try {
      await navigator.clipboard.writeText(secret)
      setCopyResult('copied')
    } catch {
      secretInput.current?.focus()
      secretInput.current?.select()
      setCopyResult('manual')
    }
  }

  return (
    <Modal open wide hideClose bodyLabel={t('mcpTokens.grants')} className="mcp-token-dialog" title={t(secret === null ? 'mcpTokens.issue' : 'mcpTokens.reveal')}
      headerExtra={<DialogDescription>{t(secret === null ? 'mcpTokens.issueHelp' : 'mcpTokens.revealHelp')}</DialogDescription>}
      onClose={back} onCloseAutoFocus={restoreFocus}
      onOpenAutoFocus={(event) => { event.preventDefault(); firstField.current?.focus() }}
      footer={secret === null ? (
        <>
          <Button ref={cancel} onClick={back} disabled={pending}>{t(error ? 'common.close' : 'common.cancel')}</Button>
          {!error && (stage === 'discard' ? <Button variant="danger" onClick={close}>{copy('放弃更改','Discard changes')}</Button> :
            stage === 'review' ? <Button aria-describedby="grant-risks" variant="primary" loading={pending} onClick={submit}>
              {copy('确认签发','Confirm issuance')}</Button> :
              <Button ref={issueButton} variant="primary" disabled={!subject} onClick={() => setStage('review')}>{t('mcpTokens.issue')}</Button>)}
        </>
      ) : (
        <>
          <Button onClick={close}>{t('common.close')}</Button>
          <Button variant="primary" onClick={copySecret}><Copy aria-hidden="true" />{t('mcpTokens.copy')}</Button>
        </>
      )}
    >
      {secret === null ? error ? <Alert variant="error">{t(error)}</Alert> :
        stage === 'discard' ? <p>{copy('确定放弃未保存更改？','Discard unsaved changes?')}</p> :
        stage === 'review' ? <>
          <Risk items={[{ value }]} />
          <p className="my-3 font-semibold">{subject?.name} · <code>{actor}</code></p>
          {!selected.length && <p>{t('mcpTokens.noGrants')}</p>}
          <CapabilityPicker value={value} review />
        </> : (
          <div className="min-w-0 space-y-4">
            <fieldset className="min-w-0">
              <legend className="mb-1.5 font-semibold">{t('mcpTokens.actor')}</legend>
              <ActorOptions loadingProfiles={loadingProfiles}>
                {actorGroups.map(({ kind, entries }) => entries.length > 0 && (
                  <div key={kind} role="group" aria-label={t(kind === 'human' ? 'mcpTokens.humanGroup' : 'mcpTokens.agentGroup')}>
                    {entries.map((entry) => {
                      const name = (nameCounts.get(entry.name) ?? 0) > 1 ? `${entry.name} (${entry.id})` : entry.name
                      const { avatar, description } = actorInfo(entry.id)
                      return (
                        <label key={entry.id} className="flex min-h-11 cursor-pointer items-start gap-2 px-3 py-2 hover:bg-muted has-checked:bg-primary-soft focus-within:ring-2 focus-within:ring-inset focus-within:ring-ring">
                          <input type="radio" name="actor" required value={entry.id} checked={actor === entry.id}
                            className="mt-1.5 size-4 shrink-0 accent-primary"
                            ref={entry === (actorGroups[0].entries[0] ?? actorGroups[1].entries[0]) ? firstField : undefined}
                            onChange={() => setActor(entry.id)} />
                          {avatar}
                          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                            <span className="block font-medium leading-5">{kind === 'human' ? t('mcpTokens.selfActor', { name }) : name}</span>
                            <span className="block min-h-4 text-xs text-muted-foreground">
                              {description && <InlineMarkdown text={description} renderLinks={false} />}
                            </span>
                          </span>
                        </label>
                      )
                    })}
                  </div>
                ))}
              </ActorOptions>
            </fieldset>
            <CapabilityPicker value={value} editor={editor} />
          </div>
      ) : (
        <div className="space-y-2">
          <h3 ref={revealHeading} tabIndex={-1} className="font-sans text-sm font-semibold outline-none">
            <label htmlFor={`${formId}-secret`}>{t('mcpTokens.secret')}</label>
          </h3>
          <textarea ref={secretInput} id={`${formId}-secret`} readOnly autoComplete="off" spellCheck={false}
            rows={3} value={secret} className="w-full resize-none rounded-md border border-input bg-muted px-3 py-2 font-mono text-[13px] break-all text-foreground focus-visible:ring-2 focus-visible:ring-ring" />
          {copyResult && <p role="status" className="text-muted-foreground">{t(copyResult === 'copied' ? 'mcpTokens.copied' : 'mcpTokens.manualCopy')}</p>}
        </div>
      )}
    </Modal>
  )
}
