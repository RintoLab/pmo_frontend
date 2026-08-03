import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react'
import { Link, useParams } from 'react-router-dom'
import { BookOpenText, Highlighter, History } from 'lucide-react'
import {
  createAnnotation,
  deleteAnnotation,
  deleteAnnotationReply,
  listAnnotations,
  listClosedReviewRoundIds,
  rejectAnnotation,
  replyAnnotation,
  resolveAnnotation,
} from '@/api/annotations'
import {
  answerConversationQuestion,
  createConversation,
  deleteConversation,
  invalidateConversationRefDemo,
  listConversations,
  markConversationRead,
  refreshConversation,
  removeConversationRef,
  restoreConversation,
  sendConversationMessage,
} from '@/api/conversations'
import { getDocument, listRevisions } from '@/api/documents'
import { isDemoAnnotationDoc } from '@/api/mock/documents'
import { listProjects } from '@/api/projects'
import {
  AnnotationSidebar,
  type SidebarView,
} from '@/components/docs/AnnotationSidebar'
import { BlockView } from '@/components/docs/BlockView'
import { ReaderSettings } from '@/components/docs/ReaderSettings'
import { SelectionActionMenu } from '@/components/docs/SelectionActionMenu'
import { SelectionComposer } from '@/components/docs/SelectionComposer'
import { TextHighlight } from '@/components/docs/TextHighlight'
import { PageHeader } from '@/components/PageHeader'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Spinner } from '@/components/ui/spinner'
import { EmptyState } from '@/components/ui/empty-state'
import { useAsync } from '@/hooks/useAsync'
import { useDocReaderSettings } from '@/hooks/useDocReaderSettings'
import { useI18n } from '@/i18n/context'
import { BlockCollabGutter } from '@/components/docs/BlockCollabGutter'
import {
  clusterCollabByBlock,
  type BlockCollabCluster,
} from '@/lib/annCollab'
import {
  anchorsFromSelection,
  annotationIdsFromMark,
  annotationMarkClass,
  findAnnotationMark,
  orderDrafts,
  partitionAnnotations,
  pickMarkKind,
  type SelectionAnchorDraft,
  type TextMarkSpec,
} from '@/lib/annotations'
import { getFontOption } from '@/lib/docFonts'
import { formatDateTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { Conversation } from '@/types/conversations'
import type { Annotation, AnnotationKind } from '@/types/docs'
import {
  documentBlocks,
  documentTitle,
  isDocumentArchived,
} from '@/types/docs'

type Mode = 'read' | 'history'

type DocumentPageProps = {
  /** 固定文档 id（临时体验页用，不走路由参数） */
  forcedDocId?: string
}

export function DocumentPage({ forcedDocId }: DocumentPageProps = {}) {
  const { docId: routeDocId = '' } = useParams()
  const docId = forcedDocId || routeDocId
  const isDemo = isDemoAnnotationDoc(docId)
  const { t, locale } = useI18n()

  const docQuery = useAsync(
    async (signal) => (await getDocument(docId, signal)).data,
    [docId],
  )
  const projectsQuery = useAsync(
    async (signal) => (await listProjects(signal)).data,
    [],
  )
  const revisionsQuery = useAsync(
    async (signal) => (await listRevisions(docId, signal)).data,
    [docId],
  )
  const annotationsQuery = useAsync(
    async (signal) => (await listAnnotations(docId, signal)).data,
    [docId],
  )
  const closedRoundsQuery = useAsync(
    async (signal) => listClosedReviewRoundIds(docId, signal),
    [docId],
  )
  const conversationsQuery = useAsync(
    async (signal) => (await listConversations(docId, signal)).data,
    [docId],
  )

  const { settings, updateSettings } = useDocReaderSettings()
  const [mode, setMode] = useState<Mode>('read')

  const [composeDrafts, setComposeDrafts] = useState<SelectionAnchorDraft[]>([])
  const [focusedAnnotationId, setFocusedAnnotationId] = useState<string | null>(null)
  const [contextAnnotationIds, setContextAnnotationIds] = useState<string[]>([])
  const [hoveredAnnotationId, setHoveredAnnotationId] = useState<string | null>(null)
  const [selectedAnnIds, setSelectedAnnIds] = useState<Set<string>>(() => new Set())
  const [sidebarView, setSidebarView] = useState<SidebarView>('annotations')
  const [activeConvId, setActiveConvId] = useState<string | null>(null)
  const [restoringConv, setRestoringConv] = useState(false)
  const [sendError, setSendError] = useState<{
    refId: string
    label: string
  } | null>(null)
  const [selectionRect, setSelectionRect] = useState<DOMRect | null>(null)
  const [actionMenuOpen, setActionMenuOpen] = useState(false)
  const [composerOpen, setComposerOpen] = useState(false)
  const overlayOpenRef = useRef(false)
  overlayOpenRef.current = actionMenuOpen || composerOpen
  const [showAnnMarks, setShowAnnMarks] = useState(true)
  const [actionError, setActionError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [menuBusy, setMenuBusy] = useState(false)
  const [focusToolbarRect, setFocusToolbarRect] = useState<DOMRect | null>(null)
  const articleRef = useRef<HTMLElement | null>(null)
  /** 文档列（gutter 轨 + 卡片），用于外侧 gutter 垂直对齐 */
  const docColumnRef = useRef<HTMLDivElement | null>(null)
  const blockElRefs = useRef(new Map<string, HTMLElement>())
  const [gutterTops, setGutterTops] = useState<Record<string, number>>({})
  const focusedAnnotationIdRef = useRef<string | null>(null)
  focusedAnnotationIdRef.current = focusedAnnotationId
  const composeDraftsRef = useRef<SelectionAnchorDraft[]>([])
  composeDraftsRef.current = composeDrafts
  const selectionActionLockRef = useRef(false)

  const doc = docQuery.data
  const title = doc ? documentTitle(doc) : ''
  const blocks = useMemo(() => (doc ? documentBlocks(doc) : []), [doc])
  const hasContent = blocks.length > 0
  const revisions = useMemo(() => revisionsQuery.data ?? [], [revisionsQuery.data])
  const annotations = useMemo(
    () => annotationsQuery.data ?? [],
    [annotationsQuery.data],
  )
  const closedRoundIds = useMemo(
    () => closedRoundsQuery.data ?? new Set<string>(),
    [closedRoundsQuery.data],
  )
  const conversations = useMemo(
    () => conversationsQuery.data ?? [],
    [conversationsQuery.data],
  )
  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeConvId) ?? null,
    [conversations, activeConvId],
  )
  const contextAnnIdSet = useMemo(
    () => new Set(contextAnnotationIds),
    [contextAnnotationIds],
  )
  const orderedBlockIds = useMemo(() => blocks.map((b) => b.id), [blocks])

  const project = useMemo(() => {
    if (!doc?.project_id) return null
    return (projectsQuery.data ?? []).find((p) => p.id === doc.project_id) ?? null
  }, [doc?.project_id, projectsQuery.data])

  const annotationById = useMemo(() => {
    const map = new Map<string, Annotation>()
    for (const a of annotations) map.set(a.id, a)
    return map
  }, [annotations])

  const visibleAnnotations = useMemo(() => {
    const { active, collapsed } = partitionAnnotations(annotations, closedRoundIds)
    return [...active, ...collapsed]
  }, [annotations, closedRoundIds])

  const marksByBlock = useMemo(() => {
    const map = new Map<string, TextMarkSpec[]>()

    if ((actionMenuOpen || composerOpen) && composeDrafts.length > 0) {
      for (const d of composeDrafts) {
        if (!d.selected_text?.trim()) continue
        const list = map.get(d.block_id) ?? []
        list.push({
          needle: d.selected_text,
          className: annotationMarkClass('comment', 'focus'),
          annotationId: 'compose',
        })
        map.set(d.block_id, list)
      }
      return map
    }

    type SpanEntry = {
      id: string
      kind: AnnotationKind
      tone: 'idle' | 'focus' | 'preview'
      needle: string
    }
    const grouped = new Map<string, Map<string, SpanEntry[]>>()

    for (const ann of visibleAnnotations) {
      let tone: 'idle' | 'focus' | 'preview' = 'idle'
      if (ann.id === focusedAnnotationId || contextAnnIdSet.has(ann.id)) {
        tone = 'focus'
      } else if (ann.id === hoveredAnnotationId) tone = 'preview'
      else if (!showAnnMarks) continue

      for (const a of ann.anchors) {
        if (a.stale || !a.selected_text?.trim()) continue
        const needle = a.selected_text
        let byNeedle = grouped.get(a.block_id)
        if (!byNeedle) {
          byNeedle = new Map()
          grouped.set(a.block_id, byNeedle)
        }
        const list = byNeedle.get(needle) ?? []
        list.push({ id: ann.id, kind: ann.kind, tone, needle })
        byNeedle.set(needle, list)
      }
    }

    for (const [blockId, byNeedle] of grouped) {
      const specs: TextMarkSpec[] = []
      for (const [, entries] of byNeedle) {
        if (entries.length === 0) continue
        const focused = entries.find((e) => e.tone === 'focus')
        const preview = entries.find((e) => e.tone === 'preview')
        const winner = focused ?? preview ?? entries[0]
        const tone = focused ? 'focus' : preview ? 'preview' : 'idle'
        const kind =
          focused?.kind ??
          preview?.kind ??
          pickMarkKind(entries.map((e) => e.kind))
        const ids = entries.map((e) => e.id)
        specs.push({
          needle: winner.needle,
          className: annotationMarkClass(kind, tone),
          annotationId: winner.id,
          annotationIds: ids.length > 1 ? ids : undefined,
        })
      }
      if (specs.length > 0) map.set(blockId, specs)
    }

    return map
  }, [
    visibleAnnotations,
    showAnnMarks,
    focusedAnnotationId,
    contextAnnIdSet,
    hoveredAnnotationId,
    actionMenuOpen,
    composerOpen,
    composeDrafts,
  ])

  /** 段旁 gutter：按 block 聚合协作态色点 */
  const blockCollabGutter = useMemo((): Map<string, BlockCollabCluster> => {
    if (!showAnnMarks) return new Map()
    return clusterCollabByBlock(visibleAnnotations, conversations)
  }, [visibleAnnotations, conversations, showAnnMarks])

  const syncGutterTops = useCallback(() => {
    const col = docColumnRef.current
    if (!col) return
    const colTop = col.getBoundingClientRect().top
    const next: Record<string, number> = {}
    for (const [id, el] of blockElRefs.current) {
      // 相对文档列顶部，使外侧轨与段首对齐
      next[id] = el.getBoundingClientRect().top - colTop + col.scrollTop
    }
    setGutterTops((prev) => {
      const keys = Object.keys(next)
      if (
        keys.length === Object.keys(prev).length &&
        keys.every((k) => Math.abs((prev[k] ?? 0) - next[k]) < 0.5)
      ) {
        return prev
      }
      return next
    })
  }, [])

  useLayoutEffect(() => {
    if (!showAnnMarks) return
    syncGutterTops()
    const col = docColumnRef.current
    const article = articleRef.current
    if (!col) return
    const ro = new ResizeObserver(() => syncGutterTops())
    ro.observe(col)
    if (article) ro.observe(article)
    for (const el of blockElRefs.current.values()) ro.observe(el)
    window.addEventListener('resize', syncGutterTops)
    // 字体/图片异步撑高后再对齐一次
    const t1 = window.setTimeout(syncGutterTops, 120)
    const t2 = window.setTimeout(syncGutterTops, 400)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', syncGutterTops)
      window.clearTimeout(t1)
      window.clearTimeout(t2)
    }
  }, [
    showAnnMarks,
    syncGutterTops,
    blocks,
    marksByBlock,
    blockCollabGutter,
    settings,
  ])

  const clearComposeSelection = useCallback(() => {
    setComposeDrafts([])
    setSelectionRect(null)
    setActionMenuOpen(false)
    setComposerOpen(false)
    setMenuBusy(false)
    window.getSelection()?.removeAllRanges()
  }, [])

  const clearFocusedAnnotation = useCallback(() => {
    setFocusedAnnotationId(null)
    setFocusToolbarRect(null)
    setHoveredAnnotationId(null)
  }, [])

  useEffect(() => {
    if (mode !== 'read') {
      clearComposeSelection()
      setFocusedAnnotationId(null)
      setHoveredAnnotationId(null)
    }
  }, [mode, clearComposeSelection])

  useEffect(() => {
    if (mode !== 'read') return

    const onMouseUp = (event: MouseEvent) => {
      const root = articleRef.current
      if (!root) return
      const target = event.target as HTMLElement | null
      if (target?.closest?.('[data-ann-composer]')) return

      requestAnimationFrame(() => {
        const sel = window.getSelection()
        if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
          if (overlayOpenRef.current && !target?.closest?.('[data-ann-composer]')) {
            clearComposeSelection()
          }
          return
        }
        if (!root.contains(sel.anchorNode) || !root.contains(sel.focusNode)) {
          return
        }
        const drafts = orderDrafts(anchorsFromSelection(root, sel), orderedBlockIds)
        if (drafts.length === 0) return
        const range = sel.getRangeAt(0)
        setFocusedAnnotationId(null)
        setFocusToolbarRect(null)
        setHoveredAnnotationId(null)
        setComposeDrafts(drafts)
        setSelectionRect(range.getBoundingClientRect())
        setComposerOpen(false)
        setActionMenuOpen(true)
      })
    }

    document.addEventListener('mouseup', onMouseUp)
    return () => document.removeEventListener('mouseup', onMouseUp)
  }, [mode, orderedBlockIds, clearComposeSelection])

  const measureFocusToolbar = useCallback((annId: string | null) => {
    if (!annId) {
      setFocusToolbarRect(null)
      return
    }
    const root = articleRef.current
    if (!root) return
    const mark = findAnnotationMark(root, annId)
    if (!mark) {
      setFocusToolbarRect(null)
      return
    }
    setFocusToolbarRect(mark.getBoundingClientRect())
  }, [])

  useEffect(() => {
    if (!focusedAnnotationId) {
      setFocusToolbarRect(null)
      return
    }
    const update = () => measureFocusToolbar(focusedAnnotationId)
    update()
    window.addEventListener('scroll', update, true)
    window.addEventListener('resize', update)
    return () => {
      window.removeEventListener('scroll', update, true)
      window.removeEventListener('resize', update)
    }
  }, [focusedAnnotationId, measureFocusToolbar, marksByBlock])

  function draftsAsAnchors(drafts: SelectionAnchorDraft[] = composeDraftsRef.current) {
    return drafts.map((d) => ({
      block_id: d.block_id,
      selected_text: d.selected_text || null,
    }))
  }

  function draftsFromAnnotation(ann: Annotation): SelectionAnchorDraft[] {
    return ann.anchors
      .filter((a) => !a.stale)
      .map((a) => ({
        block_id: a.block_id,
        selected_text: a.selected_text?.trim() ?? '',
      }))
  }

  const focusAnnotation = useCallback(
    (ann: Annotation | null) => {
      if (!ann) {
        clearFocusedAnnotation()
        return
      }
      if (focusedAnnotationIdRef.current === ann.id) {
        clearFocusedAnnotation()
        return
      }
      setActionMenuOpen(false)
      setComposerOpen(false)
      setComposeDrafts([])
      setFocusedAnnotationId(ann.id)

      const liveIds = ann.anchors.filter((a) => !a.stale).map((a) => a.block_id)
      if (liveIds.length > 0) {
        const el = articleRef.current?.querySelector(
          `[data-block-id="${liveIds[0]}"]`,
        )
        el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }
      requestAnimationFrame(() => {
        requestAnimationFrame(() => measureFocusToolbar(ann.id))
      })
    },
    [measureFocusToolbar, clearFocusedAnnotation],
  )

  async function handleSelectionAction(kind: AnnotationKind) {
    if (selectionActionLockRef.current) return

    let drafts = composeDraftsRef.current.slice()
    let fromFocusedId: string | null = null
    let rect = selectionRect
    let restoreFocusMenu = false

    if (drafts.length === 0 && focusedAnnotationIdRef.current) {
      const focused = annotationById.get(focusedAnnotationIdRef.current)
      if (!focused) return
      fromFocusedId = focused.id
      drafts = draftsFromAnnotation(focused)
      rect = focusToolbarRect
      restoreFocusMenu = true
    } else if (drafts.length === 0) {
      return
    }

    if (kind === 'comment') {
      setComposeDrafts(drafts)
      composeDraftsRef.current = drafts
      setSelectionRect(rect)
      setActionMenuOpen(false)
      if (fromFocusedId) clearFocusedAnnotation()
      setComposerOpen(true)
      return
    }

    selectionActionLockRef.current = true
    setMenuBusy(true)
    setActionError(null)
    setActionMenuOpen(false)
    if (fromFocusedId) clearFocusedAnnotation()
    setSelectionRect(null)
    window.getSelection()?.removeAllRanges()

    try {
      const created = await createAnnotation(docId, {
        kind,
        body: t(`ann.kind.${kind}.defaultBody`),
        anchors: draftsAsAnchors(drafts),
      })
      setComposeDrafts([])
      composeDraftsRef.current = []
      setComposerOpen(false)
      await annotationsQuery.reload()
      setFocusedAnnotationId(created.data.id)
      requestAnimationFrame(() => {
        requestAnimationFrame(() => measureFocusToolbar(created.data.id))
      })
    } catch (err) {
      if (restoreFocusMenu && fromFocusedId) {
        setFocusedAnnotationId(fromFocusedId)
        setFocusToolbarRect(rect)
        setComposeDrafts([])
        composeDraftsRef.current = []
      } else {
        setComposeDrafts(drafts)
        composeDraftsRef.current = drafts
        setSelectionRect(rect)
        setActionMenuOpen(true)
      }
      setActionError(err instanceof Error ? err.message : t('common.saveFailed'))
    } finally {
      setMenuBusy(false)
      selectionActionLockRef.current = false
    }
  }

  async function handleInlineCreate(body: string) {
    const drafts = composeDraftsRef.current.slice()
    setActionError(null)
    try {
      const created = await createAnnotation(docId, {
        kind: 'comment',
        body,
        anchors: draftsAsAnchors(drafts),
      })
      clearComposeSelection()
      await annotationsQuery.reload()
      setFocusedAnnotationId(created.data.id)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : t('common.saveFailed'))
      throw err
    }
  }

  async function handleDocLevelCreate(body: string) {
    setActionError(null)
    try {
      const created = await createAnnotation(docId, {
        kind: 'comment',
        body,
        anchors: [],
      })
      await annotationsQuery.reload()
      setFocusedAnnotationId(created.data.id)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : t('common.saveFailed'))
      throw err
    }
  }

  async function handleResolve(ann: Annotation) {
    setBusyId(ann.id)
    setActionError(null)
    try {
      await resolveAnnotation(ann.id)
      await annotationsQuery.reload()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : t('common.saveFailed'))
    } finally {
      setBusyId(null)
    }
  }

  async function handleDelete(ann: Annotation) {
    setBusyId(ann.id)
    setActionError(null)
    try {
      await deleteAnnotation(ann.id)
      if (focusedAnnotationId === ann.id) {
        setFocusedAnnotationId(null)
        setFocusToolbarRect(null)
      }
      await annotationsQuery.reload()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : t('common.deleteFailed'))
    } finally {
      setBusyId(null)
    }
  }

  async function handleReject(ann: Annotation) {
    setBusyId(ann.id)
    setActionError(null)
    try {
      await rejectAnnotation(ann.id)
      await annotationsQuery.reload()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : t('common.saveFailed'))
    } finally {
      setBusyId(null)
    }
  }

  async function handleReply(ann: Annotation, body: string) {
    setBusyId(ann.id)
    setActionError(null)
    try {
      await replyAnnotation(ann.id, { body })
      await annotationsQuery.reload()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : t('common.saveFailed'))
      throw err
    } finally {
      setBusyId(null)
    }
  }

  async function handleDeleteReply(ann: Annotation, replyId: string) {
    setBusyId(ann.id)
    setActionError(null)
    try {
      await deleteAnnotationReply(ann.id, replyId)
      await annotationsQuery.reload()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : t('common.deleteFailed'))
    } finally {
      setBusyId(null)
    }
  }

  function toggleAnnSelect(id: string) {
    setSelectedAnnIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  async function openConversation(id: string, seed?: Conversation) {
    const conv = seed ?? conversations.find((c) => c.id === id)
    if (!conv) return
    setActiveConvId(id)
    setSidebarView('detail')
    setContextAnnotationIds(conv.annotation_ids)
    setSendError(null)
    setShowAnnMarks(true)

    if (conv.status === 'cold') {
      setRestoringConv(true)
      try {
        await new Promise((r) => window.setTimeout(r, 1200))
        await restoreConversation(id)
        await conversationsQuery.reload()
      } catch (err) {
        setActionError(err instanceof Error ? err.message : t('common.loadFailed'))
      } finally {
        setRestoringConv(false)
      }
    } else if (conv.status === 'unread') {
      try {
        await markConversationRead(id)
        await conversationsQuery.reload()
      } catch {
        /* ignore */
      }
    }

    // 滚动到第一条关联批注
    const firstAnn = conv.annotation_ids
      .map((aid) => annotationById.get(aid))
      .find(Boolean)
    if (firstAnn) {
      const live = firstAnn.anchors.find((a) => !a.stale)
      if (live) {
        articleRef.current
          ?.querySelector(`[data-block-id="${live.block_id}"]`)
          ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }
    }
  }

  async function startTopicFromSelection() {
    const ids = [...selectedAnnIds]
    try {
      const labels: Record<string, string> = {}
      for (const id of ids) {
        const ann = annotationById.get(id)
        if (ann) labels[id] = ann.body
      }
      const created = await createConversation({
        document_id: docId,
        annotation_ids: ids,
        annotation_labels: labels,
      })
      setSelectedAnnIds(new Set())
      await conversationsQuery.reload()
      await openConversation(created.data.id, created.data)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : t('common.saveFailed'))
    }
  }

  async function handleNewConversation() {
    try {
      const created = await createConversation({ document_id: docId, annotation_ids: [] })
      await conversationsQuery.reload()
      await openConversation(created.data.id, created.data)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : t('common.saveFailed'))
    }
  }

  async function handleSendMessage(body: string) {
    if (!activeConvId) return
    try {
      setSendError(null)
      await sendConversationMessage(activeConvId, { body })
      await conversationsQuery.reload()
      // 轮询 running → unread
      const convId = activeConvId
      const tick = window.setInterval(() => {
        void refreshConversation(convId).then(async (res) => {
          if (!res) return
          if (res.data.status !== 'running') {
            window.clearInterval(tick)
            await conversationsQuery.reload()
          }
        })
      }, 600)
      window.setTimeout(() => window.clearInterval(tick), 5000)
    } catch (err) {
      const e = err as Error & { code?: string; refId?: string; refLabel?: string }
      if (e.code === 'REF_INVALID' && e.refId) {
        setSendError({ refId: e.refId, label: e.refLabel ?? e.message })
        throw err
      }
      setActionError(err instanceof Error ? err.message : t('common.saveFailed'))
      throw err
    }
  }

  async function handleAnswerQuestion(messageId: string, answer: string) {
    if (!activeConvId) return
    try {
      await answerConversationQuestion(activeConvId, {
        message_id: messageId,
        answer,
      })
      await conversationsQuery.reload()
      const convId = activeConvId
      const tick = window.setInterval(() => {
        void refreshConversation(convId).then(async (res) => {
          if (!res) return
          if (res.data.status !== 'running') {
            window.clearInterval(tick)
            await conversationsQuery.reload()
          }
        })
      }, 600)
      window.setTimeout(() => window.clearInterval(tick), 5000)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : t('common.saveFailed'))
    }
  }

  async function handleDeleteEmptyConversation() {
    if (!activeConvId) return
    try {
      await deleteConversation(activeConvId)
      setActiveConvId(null)
      setContextAnnotationIds([])
      setSidebarView('conversations')
      await conversationsQuery.reload()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : t('common.deleteFailed'))
    }
  }

  async function handleRemoveRef(refId: string) {
    if (!activeConvId) return
    try {
      await removeConversationRef(activeConvId, refId)
      setSendError(null)
      await conversationsQuery.reload()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : t('common.saveFailed'))
    }
  }

  async function handleSimulateInvalidRef() {
    if (!activeConvId) return
    try {
      await invalidateConversationRefDemo(activeConvId)
      await conversationsQuery.reload()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : t('common.saveFailed'))
    }
  }

  function handleSidebarViewChange(next: SidebarView) {
    setSidebarView(next)
    if (next !== 'detail') {
      setActiveConvId(null)
      setContextAnnotationIds([])
      setSendError(null)
      setRestoringConv(false)
    }
  }

  if (docQuery.status === 'loading' && !doc) {
    return (
      <div className="flex flex-col gap-5">
        <Spinner />
      </div>
    )
  }

  if ((docQuery.error && !doc) || !doc) {
    return (
      <Alert variant="error" title={t('common.loadFailed')}>
        {docQuery.error?.summary}
        <div className="mt-2 flex gap-2">
          <Link to="/documents" className="underline">
            {t('common.backToList')}
          </Link>
        </div>
      </Alert>
    )
  }

  const readerStyle = {
    '--doc-font-body': getFontOption(settings.body).stack ?? undefined,
    '--doc-font-heading': getFontOption(settings.heading).stack ?? undefined,
    '--doc-font-size': `${settings.size}px`,
    '--doc-heading-size': `${settings.headingSize}px`,
  } as CSSProperties

  const openCount = annotations.filter((a) => a.status === 'open').length
  const archived = isDocumentArchived(doc)

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        crumbs={
          <>
            {isDemo ? (
              <>
                <Link to="/">{t('nav.home')}</Link>
                <span>/</span>
                <span>{t('demo.ann.crumb')}</span>
              </>
            ) : (
              <>
                <Link to="/documents">{t('docs.title')}</Link>
                <span>/</span>
                {project ? (
                  <>
                    <Link to={`/projects/${project.slug}`}>{project.name}</Link>
                    <span>/</span>
                  </>
                ) : null}
                <span>{title}</span>
              </>
            )}
          </>
        }
        title={title}
        description={
          <div className="flex flex-wrap items-center gap-2">
            {isDemo ? <Badge variant="accent">{t('demo.ann.badge')}</Badge> : null}
            {archived ? (
              <Badge variant="muted">{t('docs.reader.archived')}</Badge>
            ) : null}
            {!isDemo && project ? (
              <Badge variant="accent">{project.name}</Badge>
            ) : null}
            {!isDemo && !project ? (
              <Badge variant="muted">{t('docs.reader.noProject')}</Badge>
            ) : null}
            {revisions.length > 0 ? (
              <span className="text-[0.88rem] text-muted-foreground">
                {t('docs.reader.revisions', { n: revisions.length })}
              </span>
            ) : null}
            {openCount > 0 ? (
              <Badge variant="accent">{t('ann.openCount', { n: openCount })}</Badge>
            ) : null}
          </div>
        }
        actions={
          <div className="flex items-center gap-2">
            <div
              className="flex rounded-full border border-border bg-card p-0.5"
              role="tablist"
              aria-label={t('doc.mode.label')}
            >
              {(
                [
                  { id: 'read' as const, label: t('doc.mode.read'), icon: BookOpenText },
                  { id: 'history' as const, label: t('doc.mode.history'), icon: History },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={mode === item.id}
                  onClick={() => setMode(item.id)}
                  className={cn(
                    'flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[0.88rem] transition-colors',
                    mode === item.id
                      ? 'bg-primary-soft font-semibold text-primary'
                      : 'text-muted-foreground hover:text-heading',
                  )}
                >
                  <item.icon className="size-4" />
                  {item.label}
                </button>
              ))}
            </div>
            {mode === 'read' && hasContent ? (
              <button
                type="button"
                title={t('ann.marks.toggle')}
                aria-pressed={showAnnMarks}
                onClick={() =>
                  setShowAnnMarks((v) => {
                    if (v) clearFocusedAnnotation()
                    return !v
                  })
                }
                className={cn(
                  'flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-[0.84rem] transition-colors',
                  showAnnMarks
                    ? 'border-primary/30 bg-primary-soft font-semibold text-primary'
                    : 'border-border bg-card text-muted-foreground hover:text-heading',
                )}
              >
                <Highlighter className="size-3.5" />
                {t('ann.marks.label')}
              </button>
            ) : null}
            <ReaderSettings value={settings} onChange={updateSettings} />
          </div>
        }
      />

      {isDemo ? (
        <Alert variant="info" title={t('demo.ann.bannerTitle')}>
          {t('demo.ann.bannerDesc')}
        </Alert>
      ) : null}

      {actionError ? (
        <Alert variant="error" title={t('common.saveFailed')}>
          {actionError}
        </Alert>
      ) : null}

      {mode === 'history' ? (
        <section className="rounded-lg border border-border bg-card">
          {revisionsQuery.status === 'loading' && revisions.length === 0 ? (
            <div className="p-5">
              <Spinner />
            </div>
          ) : revisions.length === 0 ? (
            <div className="p-5">
              <EmptyState
                title={t('doc.version.none')}
                description={t('doc.empty.desc')}
              />
            </div>
          ) : (
            <ul className="flex flex-col divide-y divide-border">
              {revisions.map((rev, index) => (
                <li key={rev.id} className="flex flex-col gap-1 px-5 py-3.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-heading">{rev.title}</span>
                    {index === 0 ? (
                      <Badge variant="accent">{t('docs.reader.latest')}</Badge>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap gap-3 text-[0.85rem] text-muted-foreground">
                    <span>{formatDateTime(rev.inserted_at, locale)}</span>
                    {rev.change_summary ? <span>{rev.change_summary}</span> : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : !hasContent ? (
        <section className="rounded-lg border border-border bg-card px-5 py-8">
          <EmptyState
            title={t('doc.empty.title')}
            description={t('doc.empty.desc')}
          />
        </section>
      ) : (
        /*
         * 右侧 gutter：文档卡片与侧栏之间，完全在卡片外、不挤正文。
         * [ 文档卡片 | gutter | 侧栏 ]
         */
        <div
          ref={docColumnRef}
          className={cn(
            'grid grid-cols-1 gap-4 xl:items-start',
            showAnnMarks
              ? 'xl:grid-cols-[minmax(0,1fr)_1.75rem_22rem]'
              : 'xl:grid-cols-1',
          )}
        >
          <article
            ref={articleRef}
            className="doc-reader min-w-0 rounded-lg border border-border bg-card px-5 py-5 sm:px-7 xl:col-start-1"
            style={readerStyle}
            onClick={(e) => {
              const target = e.target as HTMLElement | null
              if (
                target?.closest?.(
                  '[data-ann-gutter], [data-slot="popover-content"]',
                )
              ) {
                return
              }
              const mark = target?.closest?.(
                'mark[data-ann-mark]',
              ) as HTMLElement | null
              if (!mark) return
              const ids = annotationIdsFromMark(mark).filter(
                (id) => id !== 'compose',
              )
              if (ids.length === 0) return
              e.preventDefault()
              e.stopPropagation()

              const current = focusedAnnotationIdRef.current
              let nextId: string | null
              if (current && ids.includes(current)) {
                if (ids.length === 1) {
                  clearFocusedAnnotation()
                  return
                }
                const idx = ids.indexOf(current)
                nextId = ids[(idx + 1) % ids.length] ?? null
              } else {
                nextId = ids[0] ?? null
              }
              if (!nextId) return
              const ann = annotationById.get(nextId)
              if (!ann) return
              focusAnnotation(ann)
              document
                .getElementById(`annotation-${ann.id}`)
                ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
            }}
          >
            <p className="mb-4 text-[0.8rem] text-muted-foreground">
              {t('ann.reader.hint')}
            </p>
            {blocks.map((block) => {
              const marks = marksByBlock.get(block.id) ?? []
              const gutter = blockCollabGutter.get(block.id)
              const focusedHere =
                Boolean(focusedAnnotationId) &&
                (marks.some(
                  (m) =>
                    m.annotationId === focusedAnnotationId ||
                    m.annotationIds?.includes(focusedAnnotationId!),
                ) ||
                  gutter?.items.some(
                    (it) => it.annotation.id === focusedAnnotationId,
                  ))
              return (
                <div
                  key={block.id}
                  data-block-id={block.id}
                  ref={(el) => {
                    if (el) blockElRefs.current.set(block.id, el)
                    else blockElRefs.current.delete(block.id)
                  }}
                  className={cn(
                    'doc-ann-block rounded-sm',
                    focusedHere && 'doc-ann-block--context',
                  )}
                >
                  <TextHighlight
                    marks={marks}
                    contentKey={`${block.id}:${block.content}:${marks.map((m) => `${m.annotationId}:${m.className}`).join('|')}`}
                  >
                    <BlockView block={block} />
                  </TextHighlight>
                </div>
              )
            })}
          </article>

          {showAnnMarks ? (
            <div
              className="doc-ann-gutter-rail relative hidden self-stretch xl:block"
              data-ann-gutter="1"
              aria-hidden={blockCollabGutter.size === 0}
            >
              {[...blockCollabGutter.entries()].map(([blockId, cluster]) => (
                <div
                  key={blockId}
                  className="doc-ann-gutter-rail__item absolute left-1/2 -translate-x-1/2"
                  style={{ top: gutterTops[blockId] ?? 0 }}
                >
                  <BlockCollabGutter
                    cluster={cluster}
                    onSelect={(ann) => {
                      focusAnnotation(ann)
                      document
                        .getElementById(`annotation-${ann.id}`)
                        ?.scrollIntoView({
                          block: 'nearest',
                          behavior: 'smooth',
                        })
                    }}
                  />
                </div>
              ))}
            </div>
          ) : null}

          {showAnnMarks ? (
            <AnnotationSidebar
                    annotations={annotations}
                    closedRoundIds={closedRoundIds}
                    conversations={conversations}
                    loading={
                      annotationsQuery.status === 'loading' &&
                      !annotationsQuery.data
                    }
                    activeId={focusedAnnotationId}
                    highlightedIds={contextAnnIdSet}
                    selectedIds={selectedAnnIds}
                    onToggleSelect={toggleAnnSelect}
                    onClearSelection={() => setSelectedAnnIds(new Set())}
                    onSelectAnnotation={focusAnnotation}
                    onHoverAnnotation={(ann) =>
                      setHoveredAnnotationId(ann?.id ?? null)
                    }
                    onCreateDocLevel={handleDocLevelCreate}
                    onResolve={(a) => void handleResolve(a)}
                    onReject={(a) => void handleReject(a)}
                    onReply={handleReply}
                    onDeleteReply={handleDeleteReply}
                    onDelete={(a) => void handleDelete(a)}
                    busyId={busyId}
                    view={sidebarView}
                    onViewChange={handleSidebarViewChange}
                    activeConversationId={activeConvId}
                    activeConversation={activeConversation}
                    restoringConversation={restoringConv}
                    onOpenConversation={(id) => void openConversation(id)}
                    onNewConversation={() => void handleNewConversation()}
                    onStartTopicFromSelection={() =>
                      void startTopicFromSelection()
                    }
                    onSendMessage={handleSendMessage}
                    onAnswerQuestion={handleAnswerQuestion}
                    onDeleteEmptyConversation={() =>
                      void handleDeleteEmptyConversation()
                    }
                    onRemoveRef={handleRemoveRef}
                    onSimulateInvalidRef={() => void handleSimulateInvalidRef()}
                    sendError={sendError}
                    onClearSendError={() => setSendError(null)}
                    className="xl:sticky xl:top-4 xl:max-h-[calc(100vh-6rem)]"
                  />
                ) : null}

          <SelectionActionMenu
            visible={
              (actionMenuOpen && composeDrafts.length > 0 && !composerOpen) ||
              (Boolean(focusedAnnotationId) && !actionMenuOpen && !composerOpen)
            }
            anchorRect={
              actionMenuOpen || composerOpen ? selectionRect : focusToolbarRect
            }
            busy={
              menuBusy ||
              (Boolean(focusedAnnotationId) && busyId === focusedAnnotationId)
            }
            onAction={(kind) => void handleSelectionAction(kind)}
            onClear={
              actionMenuOpen || composerOpen
                ? clearComposeSelection
                : clearFocusedAnnotation
            }
            onDelete={
              focusedAnnotationId && !actionMenuOpen && !composerOpen
                ? () => {
                    const ann = annotationById.get(focusedAnnotationId)
                    if (ann) void handleDelete(ann)
                  }
                : undefined
            }
          />

          <SelectionComposer
            visible={composerOpen}
            anchorRect={selectionRect}
            onSubmit={handleInlineCreate}
            onClear={clearComposeSelection}
          />
        </div>
      )}
    </div>
  )
}


