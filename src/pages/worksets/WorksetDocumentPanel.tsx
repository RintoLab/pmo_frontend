import { useContext, useLayoutEffect, useRef, type RefCallback, type RefObject } from 'react'
import { ChevronDown, Check } from 'lucide-react'
import { MarkdownContent } from '@/components/docs/MarkdownContent'
import { DOCUMENT_READER_SURFACE_CLASS_NAME, getDocumentReaderStyle } from '@/components/docs/documentReaderStyles'
import { WorkbenchContext } from '@/components/layout/WorkbenchContext'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Field, TextArea, TextInput } from '@/components/ui/field'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Spinner } from '@/components/ui/spinner'
import { useDocReaderSettings } from '@/hooks/DocReaderSettingsContext'
import { useI18n, useT } from '@/i18n/context'
import { cn } from '@/lib/utils'
import { SketchbookDocument } from './SketchbookDocument'
import type { DocumentSession } from './useWorksetDocument'

export function ReadingSurface({ text, empty, sketch }: { text: string; empty?: string; sketch?: string }) {
  const { settings } = useDocReaderSettings()
  return <article className={cn(DOCUMENT_READER_SURFACE_CLASS_NAME, 'mx-auto max-w-[760px] px-6 py-6 sm:px-10 xl:py-9')}
    style={getDocumentReaderStyle(settings)}>
    {!text ? <p className="text-muted-foreground">{empty}</p> : sketch
      ? <SketchbookDocument key={sketch} markdown={text} /> : <MarkdownContent text={text} />}
  </article>
}

// Radix mounts the portal separately from the request. Position only after both
// the menu and its checked row exist, and never scroll the underlying directory.
function revealVersion(menu: HTMLDivElement | null) {
  if (!menu) return
  const frame = requestAnimationFrame(() => {
    const row = menu.querySelector<HTMLButtonElement>('[aria-checked=true]')
    if (!row || !row.closest('[data-state=open]')) return
    row.focus({ preventScroll: true })
    row.scrollIntoView({ block: 'nearest' })
  })
  return () => cancelAnimationFrame(frame)
}

function VersionPicker({ doc }: { doc: DocumentSession }) {
  const { t, locale } = useI18n()
  const { current, versions, shown, old, closeVersions } = doc
  const panel = useContext(WorkbenchContext)
  const trigger = useRef<HTMLButtonElement>(null)
  const rows = versions?.rows
  const pending = versions?.pending
  const narrow = '(max-width: 539px)'

  useLayoutEffect(() => {
    if (!versions) return
    if (panel && !panel.panelOpen) {
      closeVersions()
      return
    }
    // Closing also cancels the target read; resizing must not commit a selection.
    const media = [window.matchMedia('(max-width: 640px)'), window.matchMedia(narrow)]
    for (const query of media) query.addEventListener('change', closeVersions)
    return () => { for (const query of media) query.removeEventListener('change', closeVersions) }
  }, [versions, closeVersions, panel])

  if (!current || !shown) return null
  const label = t('worksets.version', { n: shown.version }) + ' · ' + t(old ? 'worksets.oldTag' : 'worksets.latestTag')
  return <Popover open={!!versions} onOpenChange={open => open ? void doc.openVersions() : closeVersions()}>
    <PopoverTrigger asChild>
      <Button ref={trigger} size="sm" className="min-w-0 flex-auto justify-between gap-1 px-1.5 font-medium">
        {label}<ChevronDown aria-hidden className="size-3" />
      </Button>
    </PopoverTrigger>
    <PopoverContent aria-label={t('worksets.history')} collisionPadding={8}
      side={window.matchMedia(narrow).matches ? 'bottom' : 'right'}
      className="max-h-[min(28rem,var(--radix-popover-content-available-height))] w-72 max-w-[var(--radix-popover-content-available-width)] overflow-y-auto overscroll-contain p-1.5 wrap-anywhere"
      onCloseAutoFocus={event => {
        // A successful selection has already moved focus to the reading region.
        if (document.activeElement?.closest('main')) event.preventDefault()
        else if (!trigger.current?.getClientRects().length) {
          event.preventDefault()
          if (trigger.current) panel?.focusPanelToggle()
        }
      }}>
      {versions?.error && <Alert variant="error">{versions.error}
        <Button autoFocus className="[@media(width<=640px)]:min-h-11"
          onClick={() => versions.failed ? void doc.selectVersion(versions.failed) : void doc.openVersions()}>{t('common.retry')}</Button>
      </Alert>}
      {versions && !versions.rows.length && !versions.error && <Spinner />}
      {pending && <p role="status" className="sticky top-0 bg-popover p-2">{t('worksets.readingVersion', {
        n: pending.kind === 'latest' ? rows?.[0]?.version ?? '' : pending.item.version,
      })}</p>}
      {!!rows?.length && <div role="menu" aria-label={t('worksets.history')} ref={revealVersion}
        onKeyDown={event => {
          const buttons = Array.from(event.currentTarget.querySelectorAll('button'))
          const i = buttons.findIndex(button => button === event.target)
          const to = { ArrowUp: i - 1, ArrowDown: i + 1, Home: 0, End: buttons.length - 1 }[event.key]
          if (to === undefined) return
          event.preventDefault()
          const button = buttons[(to + buttons.length) % buttons.length]
          button.focus({ preventScroll: true })
          button.scrollIntoView({ block: 'nearest' })
        }}>
        {rows.map((item, index) => <button type="button" key={item.id} role="menuitemradio" aria-checked={item.version === shown.version}
          tabIndex={item.version === shown.version ? 0 : -1}
          aria-disabled={!!pending} className="grid min-h-11 w-full cursor-pointer grid-cols-[1rem_1fr] gap-x-1.5 rounded p-2 text-left text-[13px] hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring aria-checked:bg-primary-soft aria-disabled:cursor-wait"
          onClick={() => void doc.selectVersion(index === 0 ? { kind: 'latest' } : { kind: 'snapshot', item })}>
          {item.version === shown.version && <Check aria-hidden className="mt-0.5 size-4 text-primary" />}
          <span className="col-start-2 font-semibold text-heading">
            {index === 0 && t(old ? 'worksets.backLatest' : 'worksets.latest') + ' · '}{t('worksets.version', { n: item.version })}
          </span>
          <span className="col-start-2 line-clamp-2" title={item.title}>{item.title}</span>
          <time className="col-start-2 text-xs text-muted-foreground" dateTime={item.inserted_at}>{new Date(item.inserted_at).toLocaleString(locale)}</time>
        </button>)}
      </div>}
      {rows?.length === 1 && <p className="p-2 text-muted-foreground">{t('worksets.onlyVersion')}</p>}
      <div className="mt-1 grid gap-1 border-t border-border px-2 pt-2 pb-1 text-xs text-muted-foreground select-text">
        <span>{current.title}</span><code>{current.id}</code>
        <time dateTime={current.updated_at}>{new Date(current.updated_at).toLocaleString(locale)}</time>
      </div>
    </PopoverContent>
  </Popover>
}

export function DocumentActions({ doc, archived }: { doc: DocumentSession; archived: boolean }) {
  const t = useT()
  const panel = useContext(WorkbenchContext)
  const cancel = useRef<HTMLButtonElement>(null)
  if (doc.session.status === 'error' && !doc.session.missing) return <Button className="[@media(width<=640px)]:min-h-11" onClick={doc.retry}>{t('common.retry')}</Button>
  if (!doc.current || !doc.shown) return null
  return <div data-document-actions aria-busy={doc.busy} className="flex flex-wrap items-center gap-1 px-1.5 pb-2 pt-1 text-xs wrap-anywhere [&_button]:max-w-full [&_button]:whitespace-normal [&_button]:focus-visible:outline-solid [@media(width<=640px)]:[&_button]:min-h-11 [@media(width<=640px)]:[&_button]:min-w-11">
    {doc.editor ? <>
      <span role="status" className="w-full px-1 pb-1 font-semibold text-heading">{t(doc.conflict ? 'worksets.conflict' : doc.dirty ? 'worksets.dirty' : 'worksets.editing')}</span>
      <Button size="sm" onClick={doc.preview} disabled={doc.busy}>{t(doc.editor.preview ? 'worksets.returnToEdit' : 'worksets.preview')}</Button>
      <Button ref={cancel} size="sm" onClick={() => doc.cancel()} disabled={doc.busy}>{t('common.cancel')}</Button>
      <ConfirmDialog open={doc.discarding} title={t('worksets.discard')} onCancel={doc.keep} onConfirm={() => doc.cancel(true)}
        onCloseAutoFocus={event => {
          event.preventDefault()
          // Discard already focused the reader. Escape keeps the editor open.
          if (!cancel.current) return
          if (cancel.current.getClientRects().length) cancel.current.focus()
          else panel?.focusPanelToggle()
        }}>{t('worksets.discardConfirm')}</ConfirmDialog>
      {doc.conflict && <Button size="sm" onClick={doc.compare} disabled={doc.busy}>{t('worksets.loadLatest')}</Button>}
      <Button size="sm" className="grow" variant="primary" onClick={doc.save} disabled={!doc.canSave}>{t(doc.conflict ? 'worksets.saveMerged' : 'common.save')}</Button>
      {doc.writeError && <p role="alert" className="px-1 text-destructive">{doc.writeError}</p>}
    </> : <>
      <VersionPicker doc={doc} />
      {!archived && <Button size="sm" className="px-1.5" onClick={doc.edit} disabled={!doc.canEdit}>{t(doc.old ? 'worksets.editRevision' : 'common.edit')}</Button>}
      {doc.old && doc.shown.title !== doc.current.title && <p>{t('worksets.historicalTitle', { title: doc.shown.title })}</p>}
      {doc.outdated && !archived && <p role="status">{t('worksets.verifyLatest')}</p>}
    </>}
  </div>
}

export function WorksetDocumentPanel({ doc, headingRef, contentRef }: {
  doc: DocumentSession; headingRef?: RefCallback<HTMLHeadingElement>; contentRef: RefObject<HTMLElement | null>
}) {
  const t = useT()
  const { editor, current, shown, comparison, session } = doc
  if (session.status === 'error') return <Alert variant="error">{session.missing ? t('worksets.missing') : session.message}</Alert>
  if (!current || !shown) return <Spinner />
  return <section ref={contentRef} tabIndex={-1} aria-label={shown.title} className="min-h-0 min-w-0 flex-1 overflow-auto wrap-anywhere focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring has-[h1:focus]:outline-2 has-[h1:focus]:-outline-offset-2 has-[h1:focus]:outline-ring">
    <h1 ref={headingRef} className="sr-only" tabIndex={-1}>{shown.title}</h1>
    {editor ? <div className="mx-auto flex max-w-[760px] flex-col gap-3 p-4 sm:px-10 sm:py-6">
      {editor.recovered && <p role="status">{t('worksets.recoveredDraft')}</p>}
      {editor.unavailable && <Alert variant="error">{t('worksets.storageFailed')}</Alert>}
      {editor.draft.sourceVersion && <p role="status">{t('worksets.source', { k: editor.draft.sourceVersion, n: editor.draft.base_version })}</p>}
      <Field label={t('worksets.documentTitle')}><TextInput value={editor.draft.title} maxLength={255} required disabled={doc.busy}
        onChange={e => doc.change({ title: e.target.value })} /></Field>
      {doc.conflict && <div className="flex flex-col gap-3 rounded bg-muted p-3">
        <p role="status">{t('worksets.conflictHint')}</p>
        {comparison && <><p>{t('worksets.latestVersion', { n: comparison.version })} · {comparison.title}</p>
          <div className="max-h-72 overflow-auto"><ReadingSurface text={comparison.markdown} empty={t('worksets.emptyDocument')} /></div>
          <p>{t('worksets.mergeHint')}</p></>}
      </div>}
      {editor.preview ? <div tabIndex={-1} aria-label={t('worksets.preview')} role="region" data-preview className="-mx-4 focus-visible:outline-2 focus-visible:outline-ring sm:-mx-10"><ReadingSurface text={editor.draft.markdown} empty={t('worksets.emptyDocument')} /></div>
        : <TextArea aria-label={t('worksets.markdown')} className="min-h-[48vh] resize-y font-mono text-sm leading-relaxed" value={editor.draft.markdown}
          rows={20} disabled={doc.busy} spellCheck={false} onChange={e => doc.change({ markdown: e.target.value })} />}
    </div> : <ReadingSurface text={shown.markdown} empty={t(doc.old ? 'worksets.emptyRevision' : 'worksets.emptyDocument')}
      sketch={doc.old ? undefined : `${current.id}:${current.version}`} />}
  </section>
}
