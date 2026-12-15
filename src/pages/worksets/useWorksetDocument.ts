import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { useBlocker, useLocation, useNavigate } from 'react-router-dom'
import { ApiError } from '@/api/errors'
import { getWorksetDocument, getWorksetRevision, listWorksetRevisions, updateWorksetDocument } from '@/api/worksets'
import { useFlash } from '@/components/ui/flashContext'
import { useT } from '@/i18n/context'
import type { WorksetDocument, WorksetRevision, WorksetRevisionSummary } from '@/types/worksets'
import { createBookDrafts, documentDraft, type WorksetDraft } from './worksetDraft'
import { dirtyDraft, matchesDocument, matchesRevision, orderedVersions, saveInput, validTitle } from './documentSession'

type Editor = {
  draft: WorksetDraft
  recovered: boolean
  unavailable: boolean
  preview: boolean
  conflict: boolean
  comparison?: WorksetDocument
}

type Selection = { kind: 'latest' } | { kind: 'snapshot'; item: WorksetRevisionSummary }
type Versions = { rows: WorksetRevisionSummary[]; pending?: Selection; failed?: Selection; error?: string }
type Session =
  | { status: 'loading' }
  | { status: 'error'; message: string; missing: boolean }
  | { status: 'ready'; current: WorksetDocument; highest: number; snapshot?: WorksetRevision; editor?: Editor }

type Options = {
  book: string
  id?: string
  archived: boolean
  directoryVersion: number
  onDocument: (doc: WorksetDocument, saved: boolean) => void
  onArchived: () => void
  onFocus: (target: 'read' | 'title' | 'input' | 'preview') => void
}

export function uncertainWrite(error: unknown) {
  return !(error instanceof ApiError) || !error.status || error.status >= 500 || error.code === 'invalid_json'
}

/** Mounted once in the book, not in the drawer or in the route-specific editor. */
export function useWorksetDocument({ book, id, archived, directoryVersion, onDocument, onArchived, onFocus }: Options) {
  const t = useT()
  const flash = useFlash()
  const location = useLocation()
  const navigate = useNavigate()
  const [drafts] = useState(createBookDrafts)
  const [session, setSession] = useState<Session>({ status: 'loading' })
  const [versions, setVersions] = useState<Versions | null>(null)
  const [retry, setRetry] = useState(0)
  const [busy, setBusy] = useState(false)
  const [discarding, setDiscarding] = useState(false)
  const [beforeCreate, setBeforeCreate] = useState<(() => void) | null>(null)
  const [writeError, setWriteError] = useState('')
  const saving = useRef(false)
  const generation = useRef(0)
  const request = useRef<AbortController | null>(null)
  const allowedCreation = useRef<string | null>(null)
  const ready = session.status === 'ready' && session.current.id === id ? session : null
  const current = ready?.current
  const shown = ready?.snapshot ?? current
  const highest = Math.max(ready?.highest ?? 0, directoryVersion)
  const outdated = !!current && current.version < highest
  const old = !ready?.editor && !!shown && shown.version < highest
  const editor = archived ? undefined : ready?.editor
  const dirty = !!editor && !!current && dirtyDraft(editor.draft, current)
  const conflict = !!editor && (editor.conflict || outdated)
  const comparison = editor?.comparison && editor.comparison.version >= highest ? editor.comparison : undefined
  const unsynced = dirty && editor?.unavailable
  const canSave = !!editor && !busy && validTitle(editor.draft.title) && (!conflict || !!comparison)

  const blocker = useBlocker(({ currentLocation, nextLocation }) => {
    if (currentLocation.pathname === nextLocation.pathname) return false
    if (saving.current) return true
    if (allowedCreation.current === nextLocation.pathname) return false
    const sameBook = nextLocation.pathname === `/draft-books/${book}` || nextLocation.pathname.startsWith(`/worksets/${book}/`)
    return !!unsynced || (!sameBook && drafts.hasUnsynced())
  })
  useLayoutEffect(() => { allowedCreation.current = null }, [location.key])
  useEffect(() => {
    if (blocker.state === 'blocked' && saving.current) blocker.reset()
  }, [blocker])
  useLayoutEffect(() => {
    if (!dirty) return
    const protect = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', protect)
    return () => window.removeEventListener('beforeunload', protect)
  }, [dirty])

  function clearIntent() {
    const params = new URLSearchParams(location.search)
    if (!params.has('edit')) return
    params.delete('edit')
    navigate({ pathname: location.pathname, search: params.toString(), hash: location.hash }, { replace: true, state: location.state })
  }

  // Only one detail/list/selection/comparison read is applicable at a time.
  function startRead() {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    return controller.signal
  }

  const load = useEffectEvent(async (target: string, signal: AbortSignal) => {
    try {
      const { data } = await getWorksetDocument(book, target, signal)
      if (signal.aborted) return
      if (!matchesDocument(data, book, target) || data.version < directoryVersion) throw new Error()
      const stored = archived ? null : drafts.read(target)
      const draft = stored?.draft
      if (draft && draft.base_version > data.version) throw new Error()
      const editor = !archived && (draft || new URLSearchParams(location.search).get('edit') === 'true')
        ? { draft: draft ?? documentDraft(data), recovered: !!draft, unavailable: !!stored?.unavailable, preview: false,
            conflict: !!draft && draft.base_version !== data.version }
        : undefined
      setSession({ status: 'ready', current: data, highest: data.version, editor })
      onDocument(data, false)
    } catch (error) {
      if (signal.aborted) return
      setSession({ status: 'error', missing: error instanceof ApiError && error.isNotFound,
        message: error instanceof ApiError ? error.summary : t('worksets.invalidDocument') })
    }
  })

  useLayoutEffect(() => {
    const active = generation.current
    setSession({ status: 'loading' })
    setVersions(null)
    setBusy(false)
    setDiscarding(false)
    setBeforeCreate(null)
    setWriteError('')
    if (id) void load(id, startRead())
    return () => {
      generation.current = active + 1
      request.current?.abort()
      saving.current = false
    }
  }, [id, book, archived, retry])

  function closeVersions() {
    if (!versions) return
    request.current?.abort()
    setVersions(null)
  }

  async function openVersions() {
    if (!ready || !current || !shown || editor || busy) return
    const signal = startRead()
    setVersions({ rows: [] })
    try {
      const { data } = await listWorksetRevisions(book, current.id, signal)
      if (signal.aborted) return
      const rows = orderedVersions(data, current.id, shown.version, highest)
      if (!rows) throw new Error()
      setSession({ ...ready, highest: rows[0].version })
      setVersions({ rows })
    } catch (error) {
      if (!signal.aborted) setVersions({ rows: [], error: error instanceof ApiError ? error.summary : t('worksets.invalidVersions') })
    }
  }

  async function selectVersion(target: Selection) {
    if (!versions || !ready || !shown || !current || versions.pending || editor) return
    if (target.kind === 'latest' ? !old : target.item.version === shown.version) {
      closeVersions()
      return
    }
    const signal = startRead()
    setVersions({ rows: versions.rows, pending: target })
    try {
      if (target.kind === 'latest') {
        const { data } = await getWorksetDocument(book, current.id, signal)
        if (signal.aborted) return
        if (!matchesDocument(data, book, current.id) || data.version < highest) throw new Error()
        setSession({ status: 'ready', current: data, highest: data.version })
        onDocument(data, false)
      } else {
        const { item } = target
        const { data } = await getWorksetRevision(book, current.id, item.id, signal)
        if (signal.aborted) return
        if (item.document_id !== current.id || !matchesRevision(item, data)) throw new Error()
        setSession({ ...ready, snapshot: data })
      }
      setVersions(null)
      onFocus('read')
    } catch (error) {
      if (signal.aborted) return
      const missing = !(error instanceof ApiError) || error.isNotFound
      setVersions({ rows: versions.rows, failed: missing ? undefined : target,
        error: t('worksets.versionFailed', { n: target.kind === 'latest' ? highest : target.item.version }) + ' ' +
          (missing ? t('worksets.invalidVersions') : error.summary) })
    }
  }

  function persist(draft: WorksetDraft, doc: WorksetDocument) {
    const changed = dirtyDraft(draft, doc)
    const success = drafts.write(doc.id, changed ? draft : null)
    if (!changed && !success) flash.warning(t('worksets.clearFailed'))
    return !success && changed
  }

  const canEdit = !!ready && !editor && !archived && !outdated && !busy && !versions
  function edit() {
    if (!canEdit || !current || !ready) return
    const source = ready.snapshot
    const draft = source ? { title: source.title, markdown: source.markdown, sourceVersion: source.version, base_version: current.version } : documentDraft(current)
    const unavailable = source ? persist(draft, current) : false
    setSession({ ...ready, snapshot: undefined, editor: { draft, unavailable, recovered: false, preview: false, conflict: false } })
    onFocus('title')
  }

  function change(patch: Partial<Pick<WorksetDraft, 'title' | 'markdown'>>) {
    if (!ready || !editor || !current || busy || saving.current) return
    const draft = { ...editor.draft, ...patch }
    const unavailable = persist(draft, current)
    setSession({ ...ready, editor: { ...editor, draft, unavailable } })
  }

  function preview() {
    if (!ready || !editor || busy) return
    setSession({ ...ready, editor: { ...editor, preview: !editor.preview } })
    onFocus(editor.preview ? 'input' : 'preview')
  }

  function finish(doc: WorksetDocument) {
    if (!drafts.write(doc.id, null)) flash.warning(t('worksets.clearFailed'))
    setSession({ status: 'ready', current: doc, highest: Math.max(highest, doc.version) })
    setDiscarding(false)
    setWriteError('')
    clearIntent()
    onFocus('read')
  }

  function cancel(confirmed = false) {
    if (!current || !editor || busy) return
    if (dirty && !confirmed) { setDiscarding(true); return }
    finish(comparison ?? current)
    if (conflict && !comparison) setRetry(n => n + 1)
  }

  async function compare() {
    if (!ready || !editor || !current || !conflict || busy) return
    const signal = startRead()
    setBusy(true)
    setSession({ ...ready, editor: { ...editor, comparison: undefined } })
    try {
      const { data } = await getWorksetDocument(book, current.id, signal)
      if (signal.aborted) return
      if (!matchesDocument(data, book, current.id) || data.version < highest) throw new Error()
      onDocument(data, false)
      setSession({ ...ready, highest: data.version, editor: { ...editor, conflict: true, comparison: data, preview: false } })
      onFocus('input')
    } catch (error) {
      if (!signal.aborted) flash.error(error instanceof ApiError ? error.summary : t('worksets.invalidDocument'))
    } finally { if (!signal.aborted) setBusy(false) }
  }

  async function save() {
    if (!ready || !current || !editor || !canSave || saving.current || discarding) return
    const token = generation.current
    const input = saveInput(editor.draft, comparison)
    saving.current = true
    setBusy(true)
    setWriteError('')
    try {
      const { data } = await updateWorksetDocument(book, current.id, input)
      if (generation.current !== token) return
      if (!matchesDocument(data, book, current.id) || data.version < input.base_version) throw new Error()
      onDocument(data, true)
      flash.success(t('worksets.saved'))
      finish(data)
    } catch (error) {
      if (generation.current !== token) return
      if (error instanceof ApiError && error.code === 'review_archived') {
        onArchived()
        if (drafts.hasUnsynced()) flash.warning(t('worksets.archivedUnsynced'))
        return
      }
      if (uncertainWrite(error) || (error instanceof ApiError && error.code === 'stale_review_document')) {
        setSession({ ...ready, editor: { ...editor, conflict: true, comparison: undefined } })
      }
      const message = uncertainWrite(error) ? t('worksets.unknownWrite') : error instanceof ApiError ? error.summary : t('common.saveFailed')
      setWriteError(message)
      flash.error(message)
    } finally {
      if (generation.current === token) { saving.current = false; setBusy(false) }
    }
  }

  return {
    session, shown, current, old, outdated, editor, dirty, conflict, comparison, busy, writeError,
    canEdit, canSave, edit, change, preview, save, compare, cancel, discarding, keep: () => setDiscarding(false),
    versions, openVersions, closeVersions, selectVersion, retry: () => setRetry(n => n + 1),
    confirmLeave: !!beforeCreate || (blocker.state === 'blocked' && !saving.current),
    stay() { setBeforeCreate(null); blocker.reset?.() },
    leave() { if (beforeCreate) { setBeforeCreate(null); beforeCreate() } else blocker.proceed?.() },
    prepareCreate(open: () => void) { if (unsynced) setBeforeCreate(() => open); else open() },
    allowCreatedPath(path: string) { allowedCreation.current = path },
    hasUnsynced: drafts.hasUnsynced,
  }
}

export type DocumentSession = ReturnType<typeof useWorksetDocument>
