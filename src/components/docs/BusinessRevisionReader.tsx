import { useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref } from 'react'
import { createPortal } from 'react-dom'
import { ApiError } from '@/api/errors'
import { DocReaderSettingsContext } from '@/hooks/DocReaderSettingsContext'
import { ReaderSettings } from './ReaderSettings'
import { DocumentToc } from './DocumentToc'
import { DOCUMENT_READER_SURFACE_CLASS_NAME, getDocumentReaderStyle } from './documentReaderStyles'
import { DOC_READER_DEFAULTS } from '@/lib/docReaderSettings'
import { documentTocHeadings, tocHeadingIdsByBlock } from '@/lib/documentToc'
import { listActors } from '@/api/actors'
import { draftBookNormalization } from '@/api/draftBookBusiness'
import { BlockView } from '@/components/docs/BlockView'
import { BusinessReader } from '@/components/docs/BusinessReader'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { TextArea } from '@/components/ui/field'
import { useAsync } from '@/hooks/useAsync'
import { useBusinessRail } from '@/hooks/useBusinessRail'
import { useBusinessDraftChat } from '@/hooks/BusinessDraftChatContext'
import { useDraftBookUnsaved, useDraftBookWorkspace } from '@/hooks/draftBookWorkspace'
import { useBusinessUploads, type UploadBusinessFile } from '@/hooks/useDraftBookUploads'
import { useI18n } from '@/i18n/context'
import {
  readChainProblem, sameRevision, submitConfirmedSegments, writeProblem,
  type BusinessRevisionIdentity, type DiscussionAnchor, type DiscussionList, type DiscussionReceipt,
} from '@/lib/businessRevision'
import type { VisibleDiscussion } from '@/lib/businessRevisionView'
import { renderedQuoteSegments, type BlockQuoteSegment } from '@/lib/documentReview'
import { DraftBookAttachmentPicker } from '@/pages/worksets/DraftBookAttachmentPicker'

type AttachmentLocation = { rootId: string; replyId?: string }

export type RevisionActions = {
  reread: (signal: AbortSignal) => Promise<BusinessRevisionIdentity>
  list: (signal: AbortSignal) => Promise<VisibleDiscussion[]>
  create: (anchor: DiscussionAnchor, content: string) => Promise<DiscussionReceipt>
  reply: (root: string, content: string) => Promise<string>
  setClosed: (root: string, closed: boolean) => Promise<string>
  download: (id: string, signal: AbortSignal, location?: AttachmentLocation) => Promise<Blob>
  upload?: (root?: string) => UploadBusinessFile
}

export type RevisionReaderProps = {
  document: {
    revision: BusinessRevisionIdentity
    content: { title: string; markdown: string }
    blocks: readonly { id: string; role: 'title' | 'body'; content: string }[]
    format: 'dedicated' | 'legacy'
    creatorId: string | null
    insertedAt: string | null
  }
  operations: RevisionActions
  targetKey: string
  versionLabel: ReactNode
  emptyBody?: ReactNode
  documentPresentation?: boolean
  outlineTarget?: HTMLElement | null
  onOutlineJump?: () => void
  onDirtyChange?: (dirty: boolean) => void
  initialRoot?: string
  archived: boolean
  suspended?: boolean
  actions?: ReactNode
  headingRef?: Ref<HTMLHeadingElement>
  onAccessLost: (result: 'lost' | 'committed', error?: ApiError) => void
}
type Compose = { kind: 'new'; anchor?: DiscussionAnchor; segments?: readonly BlockQuoteSegment[] } | { kind: 'reply'; id: string }

function exactExcerpt(text: string, selected: Extract<DiscussionAnchor, { kind: 'selection' }>['selection']) {
  const bytes = new TextEncoder().encode(text)
  if (selected.end > bytes.length) return null
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
  try {
    const excerpt = decoder.decode(bytes.subarray(selected.start, selected.end))
    return excerpt === selected.quote ? [decoder.decode(bytes.subarray(0, selected.start)), excerpt, decoder.decode(bytes.subarray(selected.end))] : null
  } catch { return null }
}

function attachmentIds(content: string) {
  return [...new Set([...content.matchAll(/rinto:\/\/attachment\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?![\w/-])/gi)].map(match => match[1]))]
}

/** Mounted by the exact revision owner; discussion, reply, visibility and selection cannot move to a later view. */
export function BusinessRevisionReader({ document, operations, targetKey, versionLabel, emptyBody, documentPresentation, outlineTarget, onOutlineJump, initialRoot, archived, suspended, actions, headingRef, onAccessLost, onDirtyChange }: RevisionReaderProps) {
  const { revision } = document
  const { t, locale } = useI18n()
  const rail = useBusinessRail()
  const { onOpenChange } = rail
  const chat = useBusinessDraftChat()
  const workspace = useDraftBookWorkspace()
  const privateBody = document.format === 'dedicated'
  const current = useRef<AbortController | null>(null)
  const busy = useRef(false)
  const confirm = useRef<((accepted: boolean) => void) | null>(null)
  const nodes = useRef(new Map<string, HTMLElement>())
  const content = useRef<HTMLDivElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const readerSettings = useContext(DocReaderSettingsContext)
  const headingScope = useId()
  const headings = useMemo(() => documentPresentation
    ? documentTocHeadings(document.blocks.filter(block => block.role === 'body')).map(heading => ({ ...heading, id: `${headingScope}-${heading.id}` })) : [],
  [document.blocks, documentPresentation, headingScope])
  const headingIds = useMemo(() => tocHeadingIdsByBlock(headings), [headings])
  const [source, setSource] = useState(false)
  const [located, setLocated] = useState<DiscussionAnchor | null>(null)
  const [compose, setCompose] = useState<Compose | null>(null)
  const [replacement, setReplacement] = useState<Compose | null>(null)
  const composeForm = useRef<HTMLFormElement>(null)
  const [input, setInput] = useState('')
  const [pending, setPending] = useState(false)
  const [resultUnknown, setResultUnknown] = useState(false)
  const [mayWrite, setMayWrite] = useState(true)
  const [message, setMessage] = useState('')
  const [asking, setAsking] = useState(false)
  const [normalized, setNormalized] = useState<{ display: string; text: string }>()
  const uploads = useBusinessUploads(error => {
    if (error.status === 401) loseAccess('lost', error)
    else if (current.current) void revalidate(current.current.signal).catch(() => undefined)
  })
  const showList = privateBody && (rail.open || Boolean(initialRoot))
  const dirty = Boolean(compose && (pending || input.length || uploads.entries.length))
  useDraftBookUnsaved(dirty)
  useLayoutEffect(() => {
    onDirtyChange?.(dirty)
    return () => onDirtyChange?.(false)
  }, [dirty, onDirtyChange])
  const annotations = useAsync(signal => showList ? operations.list(signal) : Promise.resolve(null), [showList], {
    clearOnError: true,
    onError: error => {
      if (error.status === 401) loseAccess('lost', error)
      else if (readChainProblem(error) === 'access-lost' && current.current) void revalidate(current.current.signal).catch(() => undefined)
    },
  })
  const needsAuthors = Boolean(document.creatorId || annotations.status === 'success' && annotations.data?.length)
  const actors = useAsync(async signal => needsAuthors ? (await listActors(signal)).data : [], [needsAuthors], {
    clearOnError: true, onError: error => { if (error.status === 401) loseAccess('lost', error) },
  })
  const authorName = (id?: string | null) => (id && actors.status === 'success' ? actors.data.find(actor => actor.id === id)?.name : null) ?? null

  useLayoutEffect(() => {
    const activity = new AbortController()
    current.current = activity
    return () => {
      activity.abort()
      confirm.current?.(false)
      confirm.current = null
    }
  }, [])

  function loseAccess(result: 'lost' | 'committed' = 'lost', error?: ApiError) {
    chat?.clearDraftLink(targetKey)
    current.current?.abort()
    uploads.clear(); setInput(''); setCompose(null); setReplacement(null); setLocated(null); setNormalized(undefined)
    onAccessLost(result, error)
  }

  async function revalidate(signal: AbortSignal) {
    try {
      return sameRevision(await operations.reread(signal), revision)
    } catch (error) {
      if (!signal.aborted && error instanceof ApiError && readChainProblem(error) === 'access-lost') loseAccess('lost', error)
      throw error
    }
  }

  async function showSource(anchor?: DiscussionAnchor) {
    const signal = current.current?.signal
    if (!signal || signal.aborted) return
    try {
      if (!await revalidate(signal) || signal.aborted) return
      if (anchor) setLocated(anchor)
      setSource(true)
    } catch (error) {
      if (!signal.aborted) setMessage(error instanceof ApiError ? error.summary : t('common.saveFailed'))
    }
  }

  useEffect(() => {
    if (initialRoot) onOpenChange(true)
  }, [initialRoot, onOpenChange])

  useEffect(() => {
    if (annotations.status !== 'success' || !initialRoot) return
    const anchor = annotations.data?.find(item => item.id === initialRoot)?.anchor
    if (anchor) { setLocated(anchor); setSource(true) }
    else setMessage(t('draftBusiness.rootUnavailable'))
  }, [annotations.status, annotations.data, initialRoot, t])

  useEffect(() => {
    if (!located || located.kind === 'revision') return
    const node = nodes.current.get(located.blockId)
    node?.focus({ preventScroll: true })
    node?.scrollIntoView({ block: 'nearest' })
  }, [located, source])

  function startCompose(target: Compose) {
    if (busy.current || suspended || archived || !mayWrite) return
    if (compose?.kind === 'reply' && target.kind === 'reply' && compose.id === target.id) return
    if (dirty) {
      if (revision.source === 'requirement_body') {
        // Leave the active target, text and upload queue alone until acceptance.
        setReplacement(target)
        return
      }
      if (workspace?.mayReplaceDraft() === false) return
    }
    replaceCompose(target)
  }
  function replaceCompose(target: Compose) {
    setReplacement(null)
    if (current.current?.signal.aborted !== false || busy.current || suspended || archived || !mayWrite) return
    if (target.kind === 'reply' && (annotations.status !== 'success' || !annotations.data?.some(row => row.id === target.id && !row.closed))) return
    uploads.clear(); setCompose(target); setInput(''); setMessage(''); setResultUnknown(false); setNormalized(undefined); rail.onOpenChange(true)
  }
  function cancelCompose() {
    if (!busy.current) { uploads.clear(); setCompose(null); setReplacement(null); setInput(''); setResultUnknown(false); setNormalized(undefined) }
  }

  function beginSelection() {
    const selection = window.getSelection()
    if (!selection?.rangeCount) return
    const range = selection.getRangeAt(0)
    if (!content.current?.contains(range.startContainer) || !content.current.contains(range.endContainer)) {
      void showSource(); setMessage(t('draftBusiness.reselect')); return
    }
    const segments = renderedQuoteSegments(range, document.blocks.flatMap(block => {
      const element = nodes.current.get(block.id)
      return element ? [{ block_id: block.id, source: block.content, element }] : []
    }))
    if (!segments.length || segments.some(segment => !segment.selection)) {
      void showSource(); setMessage(t('draftBusiness.reselect')); return
    }
    startCompose({ kind: 'new', segments })
  }

  async function perform(operation: (signal: AbortSignal) => Promise<'update' | 'committed' | 'partial' | 'unknown' | 'preview'>, ownsDraft = false) {
    const activity = current.current
    if (!activity || activity.signal.aborted || archived || !mayWrite || busy.current || suspended || (ownsDraft && resultUnknown)) return
    busy.current = true; setPending(true); setMessage('')
    try {
      if (!await revalidate(activity.signal) || activity.signal.aborted) return
      const result = await operation(activity.signal)
      if (activity.signal.aborted) return
      if (result === 'committed') { loseAccess('committed'); return }
      if (ownsDraft && result === 'unknown') setResultUnknown(true)
      else if (ownsDraft && result === 'update') { uploads.clear(); setCompose(null); setInput('') }
      await annotations.reload()
    } catch (error) {
      if (activity.signal.aborted) return
      const preview = ownsDraft ? draftBookNormalization(error, 'content') : undefined
      if (preview !== undefined) {
        const text = uploads.submission()?.fromPreview(preview)
        if (text === undefined) setMessage(t('common.saveFailed'))
        else setNormalized({ display: preview, text })
        return
      }
      const kind = writeProblem(error)
      if (error instanceof ApiError && error.status === 401) { loseAccess('lost', error); return }
      if (kind === 'not-authorized') {
        setMayWrite(false)
        await revalidate(activity.signal).catch(() => undefined)
      }
      if (activity.signal.aborted) return
      setMessage(kind === 'unknown' ? t('draftBusiness.unknown') : error instanceof ApiError ? error.summary : t('common.saveFailed'))
      if (kind === 'unknown') { if (ownsDraft) setResultUnknown(true); void annotations.reload() }
    } finally { busy.current = false; if (!activity.signal.aborted) setPending(false) }
  }

  function submit() {
    const files = uploads.submission()
    if (!files || !compose || (!input.trim() && !uploads.entries.length)) return
    const confirmed = compose
    const value = files.withAttachments(input)
    void perform(async signal => {
      if (confirmed.kind === 'reply') return await operations.reply(confirmed.id, value) === 'committed' ? 'committed' : 'update'
      if (!confirmed.segments) return (await operations.create(confirmed.anchor ?? { kind: 'revision' }, value)).kind === 'committed' ? 'committed' : 'update'
      const segments = confirmed.segments
      const results = await submitConfirmedSegments(revision, segments,
        (_target, anchor) => operations.create(anchor, files.withAttachments(input, anchor.blockId)), () => !signal.aborted)
      if (results?.some(item => item.kind === 'committed')) return 'committed'
      const unauthorized = results?.find(item => item.kind === 'not-authorized' && item.error instanceof ApiError && item.error.status === 401)
      if (unauthorized?.kind === 'not-authorized' && unauthorized.error instanceof ApiError) { loseAccess('lost', unauthorized.error); return 'partial' }
      if (results?.every(item => item.kind === 'created')) return 'update'
      const denied = results?.some(item => item.kind === 'not-authorized')
      if (denied) { setMayWrite(false); await revalidate(signal).catch(() => undefined) }
      if (signal.aborted) return 'partial'
      const unknown = results?.some(item => item.kind === 'unknown')
      const previews = results?.flatMap(item => {
        const display = item.kind === 'invalid' ? draftBookNormalization(item.error, 'content') : undefined
        return display === undefined ? [] : [{ display, text: files.fromPreview(display, item.blockId) }]
      }) ?? []
      const firstPreview = previews[0]
      // Successful segments keep their own bindings and are never resubmitted with the retained input.
      if (results && !unknown) {
        const posted = new Set(results.filter(item => item.kind === 'created').map(item => item.blockId))
        setCompose({ kind: 'new', segments: segments.filter(segment => !posted.has(segment.block_id)) })
      }
      const preview = firstPreview?.text !== undefined && !denied && !unknown && previews.every(item => item.text === firstPreview.text)
        ? { display: firstPreview.display, text: firstPreview.text } : undefined
      if (preview) setNormalized(preview)
      setMessage(results?.map((item, i) => t('draftBusiness.segmentResult', { n: i + 1,
        result: t(item.kind === 'created' ? 'draftBusiness.posted' : item.kind === 'unknown' ? 'draftBusiness.unknown'
          : item.kind === 'not-submitted' ? 'draftBusiness.notPosted' : 'common.saveFailed') })).join(' · ') ?? t('draftBusiness.reselect'))
      return unknown ? 'unknown' : preview ? 'preview' : 'partial'
    }, true)
  }

  async function openChat() {
    const activity = current.current
    if (!activity || !chat) return
    try {
      const result = await chat.openWithDraft({
        authorize: async () => {
          if (activity.signal.aborted || !await revalidate(activity.signal)) return null
          return { href: new URL(targetKey, window.location.origin).href, targetKey, authorizationGeneration: 0 }
        },
        confirmAppend: () => new Promise(resolve => { confirm.current = resolve; setAsking(true) }),
      })
      if (!activity.signal.aborted && (result === 'unavailable' || result === 'changed')) setMessage(t('draftBusiness.chatUnavailable'))
    } catch (error) { if (!activity.signal.aborted) setMessage(error instanceof ApiError ? error.summary : t('draftBusiness.chatUnavailable')) }
  }

  async function download(id: string, location?: { rootId: string; replyId?: string }) {
    const activity = current.current
    if (!activity || activity.signal.aborted) return
    try {
      const data = await operations.download(id, activity.signal, location)
      if (activity.signal.aborted) return
      const url = URL.createObjectURL(data)
      const link = documentElement(url, id)
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 0)
    } catch (error) {
      if (activity.signal.aborted) return
      if (error instanceof ApiError && error.status === 401) { loseAccess('lost', error); return }
      if (readChainProblem(error) === 'access-lost') await revalidate(activity.signal).catch(() => undefined)
      if (!activity.signal.aborted) setMessage(t('draftBusiness.attachmentFailed'))
    }
  }

  const fileLinks = (text: string, location?: { rootId: string; replyId?: string }) => attachmentIds(text).map((id, i) =>
    <Button key={id} size="sm" onClick={() => void download(id, location)}>{t('draftBusiness.attachment', { n: i + 1 })}</Button>)
  const discussionList: DiscussionList<VisibleDiscussion> = !showList ? { kind: 'unavailable' }
    : annotations.status === 'success' && annotations.data ? { kind: 'ready', items: annotations.data.map(item => ({
      ...item, author: authorName(item.authorId), replies: item.replies.map(reply => ({ ...reply, author: authorName(reply.authorId) })),
    })) }
      : annotations.error ? { kind: readChainProblem(annotations.error) === 'access-lost' ? 'not-authorized' : 'failed' }
        : { kind: 'loading' }
  const canWrite = privateBody && !archived && mayWrite
  const frozen = pending || suspended
  const upload = compose && operations.upload?.(compose.kind === 'reply' ? compose.id : undefined)
  const form = compose && canWrite ? <form ref={composeForm} onSubmit={event => { event.preventDefault(); submit() }} className="flex flex-col gap-2">
    {compose.kind === 'new' && compose.segments && <ol className="list-decimal pl-5">{compose.segments.map(s => <li key={s.block_id} className="whitespace-pre-wrap">{s.selection?.quote}</li>)}</ol>}
    <TextArea aria-label={t('draftBusiness.comment')} rows={3} value={input} onChange={event => setInput(event.target.value)} disabled={frozen || resultUnknown} />
    {upload && <DraftBookAttachmentPicker queue={uploads} disabled={frozen || resultUnknown} onSelect={files => uploads.add(files, upload,
      compose.kind === 'new' ? compose.segments?.map(segment => segment.block_id) : undefined)} />}
    <div className="flex flex-wrap gap-2"><Button type="submit" disabled={uploads.blocked || (!input.trim() && !uploads.entries.length) || resultUnknown || suspended} loading={pending}>{t('draftBusiness.post')}</Button>
      {compose.kind === 'new' && <Button onClick={cancelCompose} disabled={pending}>{t('common.cancel')}</Button>}</div>
  </form> : undefined

  return <>
    {outlineTarget && !source && createPortal(<DocumentToc headings={headings} scrollContainerRef={bodyRef} onJump={onOutlineJump} />, outlineTarget)}
    <BusinessReader panesRef={rail.panesRef} headingRef={headingRef} bodyRef={bodyRef} title={document.content.title}
      metadata={<><strong>{versionLabel}</strong>{document.insertedAt && <time dateTime={document.insertedAt}>{new Date(document.insertedAt).toLocaleString(locale)}</time>}{document.creatorId && <span>{authorName(document.creatorId) ?? t('businessReader.unknown')}</span>}{!privateBody && <span>{t('draftBusiness.legacyNotice')}</span>}</>}
      actions={<>{actions}{documentPresentation && readerSettings && <ReaderSettings value={readerSettings.settings} onChange={readerSettings.updateSettings} />}</>} toolbar={<>
        <Button size="sm" aria-pressed={source} onClick={() => { if (source) setSource(false); else void showSource() }}>{t('draftBusiness.source')}</Button>
        {canWrite && <Button size="sm" disabled={pending} onMouseDown={event => event.preventDefault()} onClick={beginSelection}>{t('draftBusiness.annotateSelection')}</Button>}
        {privateBody && <Button size="sm" disabled={asking} onClick={() => void openChat()}>{t('draftBusiness.chat')}</Button>}
      </>}
      discussion={privateBody ? {
        revision, open: rail.open, onOpenChange: rail.onOpenChange, list: discussionList,
        replyTarget: compose?.kind === 'reply' ? { revision, rootId: compose.id } : null, onCloseReply: cancelCompose,
        onReply: canWrite ? id => startCompose({ kind: 'reply', id }) : undefined,
        onRetry: () => void annotations.reload(),
        onToggleClosed: canWrite && !pending ? id => {
          const item = annotations.status === 'success' && annotations.data?.find(row => row.id === id)
          if (item) void perform(async () => await operations.setClosed(id, !item.closed) === 'committed' ? 'committed' : 'update')
        } : undefined,
        actions: canWrite && <Button size="sm" disabled={pending} onClick={() => startCompose({ kind: 'new' })}>{t('draftBusiness.annotateVersion')}</Button>,
        composer: compose?.kind === 'new' ? form : undefined, replyForm: compose?.kind === 'reply' ? form : undefined,
        onOpenDiscussion: id => {
          const item = annotations.status === 'success' && annotations.data?.find(row => row.id === id)
          if (item) void showSource(item.anchor)
        },
        renderAttachments: (rootId, text, replyId) => fileLinks(text, { rootId, replyId }),
      } : undefined}>
      {message && <Alert>{message}</Alert>}
      {!document.content.markdown && !source && emptyBody}
      <div ref={content} className={documentPresentation ? DOCUMENT_READER_SURFACE_CLASS_NAME : undefined}
        style={documentPresentation ? getDocumentReaderStyle(readerSettings?.settings ?? DOC_READER_DEFAULTS) : undefined}>
        {privateBody ? document.blocks.filter(block => source || block.role !== 'title').map(block => {
          const active = located && located.kind !== 'revision' && located.blockId === block.id ? located : null
          const marked = active?.kind === 'selection' ? exactExcerpt(block.content, active.selection) : null
          return <div key={block.id} className={active ? 'rounded bg-primary-soft' : undefined}>
            <div ref={node => { if (node) nodes.current.set(block.id, node); else nodes.current.delete(block.id) }} tabIndex={-1}>
              {source ? <pre className="whitespace-pre-wrap wrap-anywhere font-mono text-sm">{marked ? <>{marked[0]}<mark>{marked[1]}</mark>{marked[2]}</> : block.content}</pre>
                : <BlockView block={{ content: block.content }} renderLinks={false} headingIds={headingIds.get(block.id)} />}
            </div>
            {source && canWrite && <Button size="sm" variant="ghost" disabled={pending} onClick={() => startCompose({ kind: 'new', anchor: { kind: 'block', blockId: block.id } })}>{t('draftBusiness.annotateBlock')}</Button>}
            {!source && fileLinks(block.content)}
          </div>
        }) : source ? <pre className="whitespace-pre-wrap">{document.content.markdown}</pre> : <BlockView block={{ content: document.content.markdown }} renderLinks={false} />}
      </div>
    </BusinessReader>
    {replacement && canWrite && <ConfirmDialog open title={t('requirementBody.discard')}
      onCancel={() => setReplacement(null)} onConfirm={() => replaceCompose(replacement)}
      onCloseAutoFocus={event => {
        const input = composeForm.current?.querySelector<HTMLTextAreaElement>('textarea:not(:disabled)')
        if (input) { event.preventDefault(); input.focus() }
      }}>
      {t('draftBusiness.discardBeforeSwitch')}
    </ConfirmDialog>}
    {normalized !== undefined && compose && <ConfirmDialog open danger={false} title={t('draftBusiness.normalization')} confirmLabel={t('draftBusiness.useNormalized')}
      onCancel={() => setNormalized(undefined)} onConfirm={() => { setInput(normalized.text); setNormalized(undefined) }}>
      <span className="block max-h-60 overflow-auto whitespace-pre-wrap wrap-anywhere font-mono">{normalized.display}</span>
    </ConfirmDialog>}
    {asking && <ConfirmDialog open title={t('draftBusiness.appendChat')} onCancel={() => { confirm.current?.(false); confirm.current = null; setAsking(false) }}
      onConfirm={() => { confirm.current?.(true); confirm.current = null; setAsking(false) }}>{t('draftBusiness.appendChatHint')}</ConfirmDialog>}
  </>
}

function documentElement(url: string, id: string) {
  const anchor = document.createElement('a')
  anchor.href = url; anchor.download = id
  return anchor
}
