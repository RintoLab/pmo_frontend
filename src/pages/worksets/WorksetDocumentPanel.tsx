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

function VersionPicker({ doc }: { doc: DocumentSession }) {
  const { t, locale } = useI18n()
  const { current, versions, shown, old, closeVersions } = doc
  const panel = useContext(WorkbenchContext)
  const list = useRef<HTMLDivElement>(null)
  const rows = versions?.rows
  useLayoutEffect(() => {
    if (!versions) return
    const media = window.matchMedia('(max-width: 640px)')
    if (panel && !panel.panelOpen) closeVersions()
    media.addEventListener('change', closeVersions)
    return () => media.removeEventListener('change', closeVersions)
  }, [versions, closeVersions, panel])
  useLayoutEffect(() => {
    if (!rows?.length) return
    const frame = requestAnimationFrame(() => {
      const selected = list.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')
      selected?.focus({ preventScroll: true })
      selected?.scrollIntoView({ block: 'nearest' })
    })
    return () => cancelAnimationFrame(frame)
  }, [rows])
  if (!current || !shown) return null
  const pending = versions?.pending
  const label = t('worksets.version', { n: shown.version }) + ' · ' + t(old ? 'worksets.oldTag' : 'worksets.latestTag')
  return <Popover open={!!versions} onOpenChange={open => open ? void doc.openVersions() : closeVersions}>
    <PopoverTrigger asChild>
      <Button size="sm" className="min-w-0 max-[640px]:min-h-11">{label}<ChevronDown aria-hidden className="size-3" /></Button>
    </PopoverTrigger>
    <PopoverContent aria-label={t('worksets.history')} collisionPadding={8} side="right"
      className="flex max-h-[var(--radix-popover-content-available-height)] w-72 max-w-[calc(100vw-16px)] flex-col gap-2 overflow-y-auto overscroll-contain wrap-anywhere"
      onCloseAutoFocus={event => { if (!versions || panel?.mobilePanelOpen === false && !panel.panelOpen) event.preventDefault() }}>
      {versions?.error && <Alert variant="error">{versions.error}
        <Button onClick={() => versions.failed ? void doc.selectVersion(versions.failed) : void doc.openVersions()}>{t('common.retry')}</Button>
      </Alert>}
      {!rows?.length && !versions?.error && <Spinner />}
      {pending && <p role="status">{t('worksets.readingVersion', { n: pending.kind === 'latest' ? rows?.[0]?.version ?? '' : pending.item.version })}</p>}
      {!!rows?.length && <div role="group" aria-label={t('worksets.history')} className="min-h-24 overflow-y-auto overscroll-contain" ref={list}
        onKeyDown={event => {
          const buttons = Array.from(event.currentTarget.querySelectorAll('button'))
          const i = buttons.findIndex(button => button === event.target)
          const to = { ArrowUp: i - 1, ArrowDown: i + 1, Home: 0, End: buttons.length - 1 }[event.key]
          if (to === undefined) return
          event.preventDefault()
          buttons[(to + buttons.length) % buttons.length]?.focus()
        }}>
        {rows.map((item, index) => <button type="button" key={item.id} role="menuitemradio" aria-checked={item.version === shown.version}
          aria-disabled={!!pending} className="block min-h-11 w-full rounded p-2 text-left hover:bg-muted focus-visible:outline-offset-[-2px] aria-checked:bg-primary-soft"
          onClick={() => void doc.selectVersion(index === 0 ? { kind: 'latest' } : { kind: 'snapshot', item })}>
          {item.version === shown.version && <Check aria-hidden className="inline size-4" />}
          {index === 0 && t(old ? 'worksets.backLatest' : 'worksets.latest') + ' · '}{t('worksets.version', { n: item.version })}
          <span className="block">{item.title}</span><time className="text-xs">{new Date(item.inserted_at).toLocaleString(locale)}</time>
        </button>)}
      </div>}
      {rows?.length === 1 && <p>{t('worksets.onlyVersion')}</p>}
      <div className="border-t border-border pt-2 text-xs select-text">{current.title}<br />{current.id}<br />{new Date(current.updated_at).toLocaleString(locale)}</div>
    </PopoverContent>
  </Popover>
}

export function DocumentActions({ doc, archived }: { doc: DocumentSession; archived: boolean }) {
  const t = useT()
  if (doc.session.status === 'error' && !doc.session.missing) return <Button onClick={doc.retry}>{t('common.retry')}</Button>
  if (!doc.current || !doc.shown) return null
  return <div className="flex flex-wrap items-center gap-1 p-1 text-sm wrap-anywhere max-[640px]:[&_button]:min-h-11">
    {doc.editor ? <>
      <span role="status" className="w-full">{t(doc.conflict ? 'worksets.conflict' : doc.dirty ? 'worksets.dirty' : 'worksets.editing')}</span>
      <Button size="sm" onClick={doc.preview} disabled={doc.busy}>{t(doc.editor.preview ? 'worksets.returnToEdit' : 'worksets.preview')}</Button>
      <Button size="sm" onClick={() => doc.cancel()} disabled={doc.busy}>{t('common.cancel')}</Button>
      {doc.conflict && <Button size="sm" onClick={doc.compare} disabled={doc.busy}>{t('worksets.loadLatest')}</Button>}
      <Button size="sm" variant="primary" onClick={doc.save} disabled={!doc.canSave}>{t(doc.conflict ? 'worksets.saveMerged' : 'common.save')}</Button>
      {doc.writeError && <p role="alert">{doc.writeError}</p>}
    </> : <>
      <VersionPicker doc={doc} />
      {!archived && <Button size="sm" onClick={doc.edit} disabled={!doc.canEdit}>{t(doc.old ? 'worksets.editRevision' : 'common.edit')}</Button>}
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
  return <section ref={contentRef} tabIndex={-1} aria-label={shown.title} className="min-h-0 min-w-0 flex-1 overflow-auto">
    <h1 ref={headingRef} className="sr-only" tabIndex={-1}>{shown.title}</h1>
    {editor ? <div className="mx-auto flex max-w-[760px] flex-col gap-3 p-4">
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
      {editor.preview ? <div tabIndex={-1} data-preview><ReadingSurface text={editor.draft.markdown} empty={t('worksets.emptyDocument')} /></div>
        : <TextArea aria-label={t('worksets.markdown')} className="min-h-[48vh] resize-y font-mono text-sm leading-relaxed" value={editor.draft.markdown}
          rows={20} disabled={doc.busy} spellCheck={false} onChange={e => doc.change({ markdown: e.target.value })} />}
      <ConfirmDialog open={doc.discarding} title={t('worksets.discard')} onCancel={doc.keep} onConfirm={() => doc.cancel(true)}>{t('worksets.discardConfirm')}</ConfirmDialog>
    </div> : <ReadingSurface text={shown.markdown} empty={t(doc.old ? 'worksets.emptyRevision' : 'worksets.emptyDocument')}
      sketch={doc.old ? undefined : `${current.id}:${current.version}`} />}
  </section>
}
