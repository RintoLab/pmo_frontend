import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  FilePenLine,
  Folder,
  GitCommitHorizontal,
  GitCompareArrows,
  Highlighter,
  History,
  MessageSquareWarning,
} from 'lucide-react'
import {
  confirmAnnotation,
  createAnnotation,
  deleteAnnotation,
  deleteAnnotationReply,
  listAnnotations,
  replyAnnotation,
  unconfirmAnnotation,
} from '@/api/annotations'
import { listActors } from '@/api/actors'
import { listAnnotationConversations, listConversations } from '@/api/conversations'
import {
  fileBreakdownDocument,
  formalizeDocument,
  getDocument,
  getRevision,
  listRevisions,
} from '@/api/documents'
import { ApiError } from '@/api/errors'
import {
  adoptProposal,
  commitProposalSelection,
  listContentions,
  listProposals,
  rejectProposal,
  unadoptProposal,
  updateProposalStaged,
} from '@/api/proposals'
import { isDemoAnnotationDoc } from '@/api/mock/documents'
import { listProjects } from '@/api/projects'
import { AnnotationSidebar } from '@/components/docs/AnnotationSidebar'
import { DocumentActionsMenu } from '@/components/docs/DocumentActionsMenu'
import { WorkingSetReviewDialog } from '@/components/docs/WorkingSetReviewDialog'
import { ConversationDock } from '@/components/chat/ConversationDock'
import { WorkbenchLocation } from '@/components/layout/WorkbenchNavigation'
import { ConversationChatPanel, type ConversationChatPanelHandle } from '@/components/chat/ConversationChatPanel'
import type { ComposerResourceRef } from '@/components/chat/ResourceMentionMenu'
import { BlockView } from '@/components/docs/BlockView'
import { BacklinksDialog } from '@/components/docs/BacklinksDialog'
import { DiffView } from '@/components/docs/DiffView'
import { ReferenceResolutionProvider } from '@/components/docs/ReferenceResolution'
import { DocumentToc } from '@/components/docs/DocumentToc'
import { DOCUMENT_METADATA_PILL_CLASS_NAME, DOCUMENT_TOOLBAR_TRIGGER_CLASS_NAME } from '@/components/docs/documentToolbarStyles'
import {
  DOCUMENT_READER_SURFACE_CLASS_NAME,
  getDocumentReaderStyle,
} from '@/components/docs/documentReaderStyles'
import { ReaderSettings } from '@/components/docs/ReaderSettings'
import {
  ProposalReviewDialog,
  type ProposalCommitDraft,
} from '@/components/docs/ProposalReviewDialog'
import { SelectionActionMenu, type SelectionAction } from '@/components/docs/SelectionActionMenu'
import { SelectionComposer } from '@/components/docs/SelectionComposer'
import { TextHighlight } from '@/components/docs/TextHighlight'
import { PageHeader } from '@/components/PageHeader'
import { DocumentClassification, DocumentRequirement } from '@/components/docs/DocumentClassification'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { useFlash } from '@/components/ui/flashContext'
import { Spinner } from '@/components/ui/spinner'
import { EmptyState } from '@/components/ui/empty-state'
import { useAsync } from '@/hooks/useAsync'
import { useDocReaderSettings } from '@/hooks/DocReaderSettingsContext'
import { useI18n } from '@/i18n/context'
import {
  anchorsFromSelection,
  annotationIdsFromMark,
  annotationMarkClass,
  findAnnotationMark,
  focusQuote,
  hasLocatableSelection,
  orderDrafts,
  partitionAnnotations,
  pickMarkKind,
  sortByDocumentOrder,
  type SelectionAnchorDraft,
  type TextMarkSpec,
} from '@/lib/annotations'
import { writeAnnotationDrag } from '@/lib/annotationDrag'
import { buildConvAnnotationMap, resolveActors, toListItem, uniqueIds } from '@/lib/conversations'
import { computeDocDiff } from '@/lib/docDiff'
import { formatDateTime } from '@/lib/format'
import {
  documentTocHeadings,
  tocHeadingIdsByBlock,
} from '@/lib/documentToc'
import { cn } from '@/lib/utils'
import type { MessageRefInput } from '@/types/conversations'
import type {
  Annotation,
  AnnotationKind,
  BlockProposal,
} from '@/types/docs'
import {
  documentBlocks,
  documentTitle,
  isDocumentArchived,
  revisionBlocks,
} from '@/types/docs'

type Mode = 'read' | 'history'
type HistoryDisplay = 'snapshot' | 'diff'

/**
 * 一次通读的终态。补查 GET /jobs/{id} 时没有条数，
 * 用 null 表示「条数未知，按差集算」。
 */
type DocumentPageProps = {
  /** 固定文档 id（临时体验页用，不走路由参数） */
  forcedDocId?: string
  /** 独立的提案审阅 / 提交页面 */
  reviewMode?: boolean
}

function detailString(details: unknown, key: string): string | null {
  if (!details || typeof details !== 'object' || Array.isArray(details)) return null
  const value = (details as Record<string, unknown>)[key]
  return typeof value === 'string' ? value : null
}

export function DocumentPage({ forcedDocId, reviewMode = false }: DocumentPageProps = {}) {
  const { docId: routeDocId = '' } = useParams()
  const [searchParams] = useSearchParams()
  const docId = forcedDocId || routeDocId
  const isDemo = isDemoAnnotationDoc(docId)
  const { t, locale } = useI18n()
  const flash = useFlash()
  const navigate = useNavigate()
  const deepLinkBlockId = reviewMode ? null : searchParams.get('block')
  const deepLinkAnnotationId = reviewMode ? null : searchParams.get('annotation')
  // 深链接指的是**一条提案**，不是一个段落：同一段可以同时挂着改写和移动，
  // 说「去看第 3 段」并没有说去看哪一条。
  const reviewProposalId = reviewMode ? searchParams.get('proposal') : null

  function openProposalReview(proposalId?: string | null) {
    const query = proposalId ? `?proposal=${encodeURIComponent(proposalId)}` : ''
    navigate(`/documents/${encodeURIComponent(docId)}/review${query}`)
  }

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
    async (signal) => (await listAnnotations(docId, {}, signal)).data,
    [docId],
  )
  const unconfirmedAnnotationsQuery = useAsync(
    async (signal) =>
      (await listAnnotations(docId, { confirmed: false }, signal)).data,
    [docId],
  )
  const conversationsQuery = useAsync(
    async (signal) =>
      (await listConversations({ document_id: docId }, signal)).data,
    [docId],
  )
  const actorsQuery = useAsync(
    async (signal) => (await listActors(signal)).data,
    [],
  )
  const proposalsQuery = useAsync(
    async (signal) =>
      isDemo
        ? { data: [] as BlockProposal[], meta: { current_revision_id: '' } }
        : await listProposals(docId, { status: 'live' }, signal),
    [docId, isDemo],
  )
  const reloadAnnotationList = annotationsQuery.reload
  const reloadUnconfirmedAnnotations = unconfirmedAnnotationsQuery.reload
  const reloadAnnotations = useCallback(
    async () => {
      await Promise.all([
        reloadAnnotationList(),
        reloadUnconfirmedAnnotations(),
      ])
    }, [reloadAnnotationList, reloadUnconfirmedAnnotations],
  )
  const reloadProposals = proposalsQuery.reload
  const contentionsQuery = useAsync(
    async (signal) =>
      isDemo ? [] : await listContentions(docId, signal),
    [docId, isDemo],
  )
  const reloadContentions = contentionsQuery.reload

  // Proposal creation has no document-channel event. Returning to this page is
  // therefore an explicit refresh boundary.
  useEffect(() => {
    if (isDemo) return
    const refresh = () => {
      if (document.visibilityState !== 'visible') return
      void Promise.all([reloadProposals(), reloadContentions()])
    }
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [isDemo, reloadProposals, reloadContentions])

  /** 本篇批注 → 话题反查（派生 annotation_ids / 文档级过滤） */
  const annotationIdKey = useMemo(
    () =>
      (annotationsQuery.data ?? [])
        .map((a) => a.id)
        .slice()
        .sort()
        .join(','),
    [annotationsQuery.data],
  )
  const convLinksQuery = useAsync(async (signal) => {
    const anns = annotationsQuery.data ?? []
    if (!docId || anns.length === 0) {
      return buildConvAnnotationMap([])
    }
    const pairs = await Promise.all(
      anns.map(async (a) => {
        try {
          const res = await listAnnotationConversations(docId, a.id, signal)
          return {
            annotationId: a.id,
            conversationIds: res.data.map((c) => c.id),
          }
        } catch {
          return { annotationId: a.id, conversationIds: [] as string[] }
        }
      }),
    )
    return buildConvAnnotationMap(pairs)
  }, [docId, annotationIdKey, annotationsQuery.data])

  const { settings, updateSettings } = useDocReaderSettings()
  const [mode, setMode] = useState<Mode>('read')
  const [selectedRevisionId, setSelectedRevisionId] = useState<string | null>(null)
  const [historyDisplay, setHistoryDisplay] = useState<HistoryDisplay>('snapshot')

  const [composeDrafts, setComposeDrafts] = useState<SelectionAnchorDraft[]>([])
  const [focusedAnnotationId, setFocusedAnnotationId] = useState<string | null>(null)
  const [contextAnnotationIds, setContextAnnotationIds] = useState<string[]>([])
  const [hoveredAnnotationId, setHoveredAnnotationId] = useState<string | null>(null)
  const [topicPanelOpen, setTopicPanelOpen] = useState(false)
  const [topicPanelExpanded, setTopicPanelExpanded] = useState(false)
  const [reviewTopicProposalIds, setReviewTopicProposalIds] = useState<string[]>([])
  const [provenanceConversationId, setProvenanceConversationId] = useState<string | null>(null)
  const chatPanel = useRef<ConversationChatPanelHandle>(null)
  const [selectionRect, setSelectionRect] = useState<DOMRect | null>(null)
  const [actionMenuOpen, setActionMenuOpen] = useState(false)
  const [composerOpen, setComposerOpen] = useState(false)
  const overlayOpenRef = useRef(false)
  overlayOpenRef.current = actionMenuOpen || composerOpen
  const [showAnnMarks, setShowAnnMarks] = useState(true)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [deleteAnnotationTarget, setDeleteAnnotationTarget] =
    useState<Annotation | null>(null)
  const [unconfirmAnnotationTarget, setUnconfirmAnnotationTarget] =
    useState<Annotation | null>(null)
  const [menuBusy, setMenuBusy] = useState(false)
  const [focusToolbarRect, setFocusToolbarRect] = useState<DOMRect | null>(null)
  const articleRef = useRef<HTMLElement | null>(null)
  /** 文档列：独立滚动容器，侧栏不跟着滚 */
  const docColumnRef = useRef<HTMLDivElement | null>(null)
  const focusedAnnotationIdRef = useRef<string | null>(null)
  const handledAnnotationDeepLinkRef = useRef<string | null>(null)
  focusedAnnotationIdRef.current = focusedAnnotationId
  const composeDraftsRef = useRef<SelectionAnchorDraft[]>([])
  composeDraftsRef.current = composeDrafts
  const selectedTextRef = useRef('')
  const selectionActionLockRef = useRef(false)
  useEffect(() => {
    setDeleteAnnotationTarget(null)
    setUnconfirmAnnotationTarget(null)
    setProvenanceConversationId(null)
  }, [docId, isDemo])

  const doc = docQuery.data
  const title = doc ? documentTitle(doc) : ''
  const blocks = useMemo(() => (doc ? documentBlocks(doc) : []), [doc])
  const tocHeadings = useMemo(() => documentTocHeadings(blocks), [blocks])
  const headingIdsByBlock = useMemo(
    () => tocHeadingIdsByBlock(tocHeadings),
    [tocHeadings],
  )
  const hasContent = blocks.length > 0
  const orderedBlockIds = useMemo(() => blocks.map((b) => b.id), [blocks])

  useEffect(() => {
    if (!deepLinkBlockId || mode !== 'read') return
    const frame = requestAnimationFrame(() => {
      const container = docColumnRef.current
      const block = articleRef.current?.querySelector<HTMLElement>(
        `[data-block-id="${CSS.escape(deepLinkBlockId)}"]`,
      )
      if (!container || !block) return
      const containerRect = container.getBoundingClientRect()
      const blockRect = block.getBoundingClientRect()
      const centeredTop =
        container.scrollTop +
        blockRect.top -
        containerRect.top -
        Math.max(0, (container.clientHeight - blockRect.height) / 2)
      container.scrollTo({ top: centeredTop, behavior: 'smooth' })
    })
    return () => cancelAnimationFrame(frame)
  }, [deepLinkBlockId, mode, orderedBlockIds])

  const [formalizeBusy, setFormalizeBusy] = useState(false)
  const [formalizeConfirmOpen, setFormalizeConfirmOpen] = useState(false)
  const [fileBusy, setFileBusy] = useState(false)
  const [fileConfirmOpen, setFileConfirmOpen] = useState(false)
  const [fileError, setFileError] = useState<
    | 'not_formal'
    | 'already_applied'
    | 'no_chunks'
    | 'task_before_chunk'
    | { code: 'validation_error'; chunk: string | null }
    | null
  >(null)
  const handleFormalize = useCallback(async () => {
    if (!docId || formalizeBusy || isDemo) return
    setFormalizeBusy(true)
    try {
      await formalizeDocument(docId)
      setFormalizeConfirmOpen(false)
      flash.success(t('docs.formalize.success'))
      await docQuery.reload()
    } catch (err) {
      flash.error(
        err instanceof ApiError ? err.summary : t('docs.formalize.failed'),
      )
    } finally {
      setFormalizeBusy(false)
    }
  }, [docId, formalizeBusy, isDemo, docQuery, flash, t])

  const handleFileBreakdown = useCallback(async () => {
    if (!docId || fileBusy || isDemo) return
    setFileBusy(true)
    setFileError(null)
    const knownProjectId = docQuery.data?.project_id ?? null
    try {
      const res = await fileBreakdownDocument(docId)
      setFileConfirmOpen(false)
      flash.success(t('docs.file.success', { n: res.data.length }))
      await docQuery.reload()
      const projectId = knownProjectId ?? res.data[0]?.project_id ?? null
      const slug = projectId
        ? (projectsQuery.data ?? []).find((p) => p.id === projectId)?.slug
        : null
      if (slug) navigate(`/projects/${slug}?tab=tasks`)
    } catch (err) {
      if (!(err instanceof ApiError)) {
        flash.error(t('docs.file.failed'))
        return
      }
      if (err.code === 'document_not_formal') {
        const status = detailString(err.details, 'status')
        if (status === 'applied') {
          setFileError('already_applied')
          flash.warning(t('docs.file.alreadyApplied'))
          await docQuery.reload()
        } else {
          setFileError('not_formal')
          flash.warning(t('docs.file.notFormal'))
        }
        return
      }
      if (err.code === 'no_chunks') {
        setFileError('no_chunks')
        flash.warning(t('docs.file.noChunks'))
        return
      }
      if (err.code === 'task_before_chunk') {
        setFileError('task_before_chunk')
        flash.warning(t('docs.file.taskBeforeChunk'))
        return
      }
      if (err.code === 'validation_error') {
        const chunk = detailString(err.details, 'chunk')
        setFileError({ code: 'validation_error', chunk })
        flash.warning(
          chunk
            ? t('docs.file.validation', { chunk })
            : t('docs.file.validationNoChunk'),
        )
        return
      }
      flash.error(err.summary || t('docs.file.failed'))
    } finally {
      setFileBusy(false)
    }
  }, [docId, fileBusy, isDemo, docQuery, projectsQuery.data, flash, t, navigate])

  const liveProposals = useMemo(
    () => proposalsQuery.data?.data ?? [],
    [proposalsQuery.data],
  )
  const proposalReviewRevisionId =
    proposalsQuery.data?.meta.current_revision_id || doc?.latest_revision.id || ''
  const contentions = useMemo(() => contentionsQuery.data ?? [], [contentionsQuery.data])
  /**
   * 每一段上有几条改动、其中有没有还没人选的争用。
   *
   * 争用是两两关系，所以「这一段有冲突」的意思是：挂在这一段上的某条改动，和
   * 另一条 live 的改动抢同一件事，而且还没有人在其中选过。
   */
  const contendedProposalIds = useMemo(
    () =>
      new Set(
        contentions
          .flatMap((contention) => contention.proposal_ids)
          .filter((proposalId) => {
            const proposal = liveProposals.find((item) => item.id === proposalId)
            return proposal ? !proposal.adopted : false
          }),
      ),
    [contentions, liveProposals],
  )
  const proposalsByBlock = useMemo(() => {
    const map = new Map<string, BlockProposal[]>()
    for (const proposal of liveProposals) {
      if (proposal.scope !== 'block' || !proposal.block_id) continue
      const list = map.get(proposal.block_id) ?? []
      list.push(proposal)
      map.set(proposal.block_id, list)
    }
    return map
  }, [liveProposals])
  // 一条提案就是一处改动。段落数早就不是数量了：同一段可以同时挂着改写和移动。
  const proposalSlotCount = liveProposals.length
  const revisions = useMemo(() => revisionsQuery.data ?? [], [revisionsQuery.data])
  const selectedRevisionSummary = useMemo(
    () =>
      revisions.find((revision) => revision.id === selectedRevisionId) ??
      revisions[0] ??
      null,
    [revisions, selectedRevisionId],
  )
  const previousRevisionSummary = useMemo(
    () =>
      selectedRevisionSummary?.parent_id
        ? revisions.find(
            (revision) => revision.id === selectedRevisionSummary.parent_id,
          ) ?? null
        : null,
    [revisions, selectedRevisionSummary],
  )
  const selectedRevisionQuery = useAsync(
    async (signal) =>
      selectedRevisionSummary
        ? (await getRevision(docId, selectedRevisionSummary.id, signal)).data
        : null,
    [docId, selectedRevisionSummary?.id],
  )
  const previousRevisionQuery = useAsync(
    async (signal) =>
      historyDisplay === 'diff' && previousRevisionSummary
        ? (await getRevision(docId, previousRevisionSummary.id, signal)).data
        : null,
    [docId, historyDisplay, previousRevisionSummary?.id],
  )
  const selectedRevisionBlocks = useMemo(
    () =>
      selectedRevisionQuery.data
        ? revisionBlocks(selectedRevisionQuery.data)
        : [],
    [selectedRevisionQuery.data],
  )
  const previousRevisionBlocks = useMemo(
    () =>
      previousRevisionQuery.data
        ? revisionBlocks(previousRevisionQuery.data)
        : [],
    [previousRevisionQuery.data],
  )
  const revisionDiff = useMemo(() => {
    if (
      historyDisplay !== 'diff' ||
      !selectedRevisionSummary ||
      !previousRevisionSummary ||
      !selectedRevisionQuery.data ||
      !previousRevisionQuery.data
    ) {
      return null
    }
    const fromIndex = revisions.findIndex(
      (revision) => revision.id === previousRevisionSummary.id,
    )
    const toIndex = revisions.findIndex(
      (revision) => revision.id === selectedRevisionSummary.id,
    )
    return {
      from: fromIndex < 0 ? 0 : revisions.length - fromIndex,
      to: toIndex < 0 ? 0 : revisions.length - toIndex,
      changes: computeDocDiff(previousRevisionBlocks, selectedRevisionBlocks),
    }
  }, [
    historyDisplay,
    previousRevisionBlocks,
    previousRevisionQuery.data,
    previousRevisionSummary,
    revisions,
    selectedRevisionBlocks,
    selectedRevisionQuery.data,
    selectedRevisionSummary,
  ])
  // 后端按写入时间返回；侧栏要顺着文章从上往下读，在这里统一重排，
  // 下游（侧栏分组、批次过滤、正文 mark）都跟着走同一个顺序。
  const annotations = useMemo(
    () => sortByDocumentOrder(annotationsQuery.data ?? [], orderedBlockIds),
    [annotationsQuery.data, orderedBlockIds],
  )
  const defaultActors = useMemo(
    () => resolveActors((actorsQuery.data ?? []).filter((a) => a.enabled)),
    [actorsQuery.data],
  )
  // Local topics remain provenance for annotations and proposals, never chat history.
  const conversations = useMemo(() => (conversationsQuery.data ?? []).map((conversation) =>
    toListItem(conversation, { annotation_ids: convLinksQuery.data?.get(conversation.id) ?? [] }),
  ), [conversationsQuery.data, convLinksQuery.data])
  const contextAnnIdSet = useMemo(() => new Set(contextAnnotationIds), [contextAnnotationIds])
  const project = useMemo(() => {
    if (!doc?.project_id) return null
    return (projectsQuery.data ?? []).find((p) => p.id === doc.project_id) ?? null
  }, [doc?.project_id, projectsQuery.data])
  const pageChatResources: ComposerResourceRef[] = doc?.id === docId && !isDemo ? [
    {
      key: `document:${doc.id}`, type: 'document', id: doc.id, title: documentTitle(doc),
      href: `/documents/${encodeURIComponent(doc.id)}`, ref: { type: 'document', id: doc.id },
    },
    ...(reviewMode ? reviewTopicProposalIds.map((id): ComposerResourceRef => ({
      key: `proposal:${id}`, type: 'proposal', id,
      title: liveProposals.find((proposal) => proposal.id === id)?.change_summary || t('conv.ref.proposal'),
      href: `/documents/${encodeURIComponent(doc.id)}/review?proposal=${encodeURIComponent(id)}`,
      ref: { type: 'proposal', id, document_id: doc.id },
    })) : []),
  ] : []
  const annotationById = useMemo(() => {
    const map = new Map<string, Annotation>()
    for (const a of annotations) map.set(a.id, a)
    return map
  }, [annotations])
  /** measureFocusToolbar 挂着 scroll/resize 监听，不能因批注变化重订阅 */
  const annotationByIdRef = useRef(annotationById)
  annotationByIdRef.current = annotationById

  const visibleAnnotations = useMemo(
    () => partitionAnnotations(annotations).unconfirmed,
    [annotations],
  )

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

  /**
   * 整段锚定（无 selected_text）与失效锚点在正文里都没有 mark 可挂，
   * 退而把整个 block 标出来 —— 否则这类批注在正文中完全没有痕迹，
   * 侧栏点了也不知道它在说哪一段。
   */
  const blockToneByBlock = useMemo(() => {
    const map = new Map<string, 'idle' | 'preview' | 'focus'>()
    // 正在划选新建时，正文让位给待建批注的预览
    if ((actionMenuOpen || composerOpen) && composeDrafts.length > 0) return map

    const rank = { idle: 0, preview: 1, focus: 2 } as const
    const liveBlockIds = new Set(blocks.map((b) => b.id))

    for (const ann of visibleAnnotations) {
      let tone: 'idle' | 'preview' | 'focus' = 'idle'
      if (ann.id === focusedAnnotationId || contextAnnIdSet.has(ann.id)) {
        tone = 'focus'
      } else if (ann.id === hoveredAnnotationId) tone = 'preview'
      else if (!showAnnMarks) continue

      for (const a of ann.anchors) {
        // 锚点还能定位到文字 → 由 mark 表现，不在这里画整段
        if (!a.stale && a.selected_text?.trim()) continue
        if (!liveBlockIds.has(a.block_id)) continue
        const prev = map.get(a.block_id)
        if (!prev || rank[tone] > rank[prev]) map.set(a.block_id, tone)
      }
    }
    return map
  }, [
    visibleAnnotations,
    blocks,
    showAnnMarks,
    focusedAnnotationId,
    contextAnnIdSet,
    hoveredAnnotationId,
    actionMenuOpen,
    composerOpen,
    composeDrafts,
  ])

  const setAnnotationDragMode = useCallback((active: boolean) => {
    // 不能通过 state 重渲染：浏览器在 mousedown 时就决定能否开始原生拖拽，
    // 此时替换 mark DOM 会让已识别的拖拽源失效。直接同步切属性才稳定。
    const article = articleRef.current
    article?.classList.toggle('doc-reader--annotation-drag', active)
    article
      ?.querySelectorAll<HTMLElement>('mark[data-ann-mark]')
      .forEach((mark) => {
        mark.draggable = active && mark.dataset.annId !== 'compose'
      })
  }, [])

  useEffect(() => {
    const activate = (event: KeyboardEvent) => {
      if (event.key === 'Shift') setAnnotationDragMode(true)
    }
    const deactivate = (event: KeyboardEvent) => {
      if (event.key === 'Shift') setAnnotationDragMode(false)
    }
    const deactivateOnBlur = () => setAnnotationDragMode(false)
    window.addEventListener('keydown', activate)
    window.addEventListener('keyup', deactivate)
    window.addEventListener('blur', deactivateOnBlur)
    return () => {
      window.removeEventListener('keydown', activate)
      window.removeEventListener('keyup', deactivate)
      window.removeEventListener('blur', deactivateOnBlur)
    }
  }, [setAnnotationDragMode])

  const clearComposeSelection = useCallback(() => {
    selectedTextRef.current = ''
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
        // 批注锚点会折叠空白；复制保留原始换行，并避开菜单持焦/高亮重绘导致的选区丢失。
        selectedTextRef.current = sel.toString()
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
    if (mark) {
      setFocusToolbarRect(mark.getBoundingClientRect())
      return
    }
    // 整段锚定或锚点失效时正文里没有 mark：退到 block 本身。不退的话
    // anchorRect 为 null，菜单会掉进「视口居中」的兜底位，飘得跟正文无关。
    const ann = annotationByIdRef.current.get(annId)
    const blockEl = ann
      ? ann.anchors.reduce<HTMLElement | null>(
          (found, a) =>
            found ??
            root.querySelector<HTMLElement>(
              `[data-block-id="${CSS.escape(a.block_id)}"]`,
            ),
          null,
        )
      : null
    setFocusToolbarRect(blockEl ? blockEl.getBoundingClientRect() : null)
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
      block_text: blocks.find((b) => b.id === d.block_id)?.content ?? null,
    }))
  }

  async function requireHumanActorId(): Promise<string | null> {
    const human = defaultActors.human
    if (!human) {
      flash.error(t('conv.needActors'))
      return null
    }
    return human.id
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

  useEffect(() => {
    if (!deepLinkAnnotationId) {
      handledAnnotationDeepLinkRef.current = null
      return
    }
    if (mode !== 'read') return
    const deepLinkKey = `${docId}:${deepLinkAnnotationId}`
    if (handledAnnotationDeepLinkRef.current === deepLinkKey) return
    const annotation = annotationById.get(deepLinkAnnotationId)
    if (!annotation) return

    handledAnnotationDeepLinkRef.current = deepLinkKey
    if (chatPanel.current?.showList() !== false) setTopicPanelOpen(false)
    setShowAnnMarks(true)
    focusAnnotation(annotation)

    const blockId = annotation.anchors.find((anchor) => !anchor.stale)?.block_id
    let measureFrame = 0
    const frame = requestAnimationFrame(() => {
      if (blockId) {
        const container = docColumnRef.current
        const block = articleRef.current?.querySelector<HTMLElement>(
          `[data-block-id="${CSS.escape(blockId)}"]`,
        )
        if (container && block) {
          const containerRect = container.getBoundingClientRect()
          const blockRect = block.getBoundingClientRect()
          const centeredTop =
            container.scrollTop +
            blockRect.top -
            containerRect.top -
            Math.max(0, (container.clientHeight - blockRect.height) / 2)
          container.scrollTo({ top: centeredTop, behavior: 'smooth' })
        }
      }
      document
        .getElementById(`annotation-${annotation.id}`)
        ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
      measureFrame = requestAnimationFrame(() => measureFocusToolbar(annotation.id))
    })
    return () => {
      cancelAnimationFrame(frame)
      cancelAnimationFrame(measureFrame)
    }
  }, [
    annotationById,
    deepLinkAnnotationId,
    docId,
    focusAnnotation,
    measureFocusToolbar,
    mode,
  ])

  async function handleCopySelection() {
    const focused = focusedAnnotationIdRef.current
      ? annotationById.get(focusedAnnotationIdRef.current)
      : null
    const text = focused
      ? orderDrafts(draftsFromAnnotation(focused), orderedBlockIds)
          .map((draft) => draft.selected_text)
          .filter(Boolean)
          .join('\n\n')
      : selectedTextRef.current
    if (!text) return

    try {
      await navigator.clipboard.writeText(text)
      flash.success(t('ann.menu.copySuccess'), { duration: 2_000 })
    } catch {
      flash.error(t('ann.menu.copyFailed'))
    }
  }

  async function handleSelectionAction(kind: SelectionAction) {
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
    setActionMenuOpen(false)
    if (fromFocusedId) clearFocusedAnnotation()
    setSelectionRect(null)
    window.getSelection()?.removeAllRanges()

    try {
      const actorId = await requireHumanActorId()
      if (!actorId) return
      const created = await createAnnotation(docId, {
        kind: kind === 'chat' ? 'comment' : kind,
        body: kind === 'chat' ? '' : t(`ann.kind.${kind}.defaultBody`) || t(`ann.kind.${kind}`),
        anchors: draftsAsAnchors(drafts),
        actor_id: actorId,
      })
      setComposeDrafts([])
      composeDraftsRef.current = []
      setComposerOpen(false)
      await reloadAnnotations()
      if (kind === 'chat') {
        handleNewConversation(
          [{ type: 'annotation', id: created.data.id, document_id: created.data.document_id }],
          { fresh: true },
        )
        return
      }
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
      flash.error(
        err instanceof ApiError ? err.summary : err instanceof Error ? err.message : t('common.saveFailed'),
      )
    } finally {
      setMenuBusy(false)
      selectionActionLockRef.current = false
    }
  }

  async function handleInlineCreate(body: string) {
    const drafts = composeDraftsRef.current.slice()
    try {
      const actorId = await requireHumanActorId()
      if (!actorId) throw new Error(t('conv.needActors'))
      const created = await createAnnotation(docId, {
        kind: 'comment',
        body,
        anchors: draftsAsAnchors(drafts),
        actor_id: actorId,
      })
      clearComposeSelection()
      await reloadAnnotations()
      setFocusedAnnotationId(created.data.id)
    } catch (err) {
      flash.error(
        err instanceof ApiError ? err.summary : err instanceof Error ? err.message : t('common.saveFailed'),
      )
      throw err
    }
  }

  async function handleDocLevelCreate(body: string) {
    try {
      const actorId = await requireHumanActorId()
      if (!actorId) throw new Error(t('conv.needActors'))
      const created = await createAnnotation(docId, {
        kind: 'comment',
        body,
        anchors: [],
        actor_id: actorId,
      })
      await reloadAnnotations()
      setFocusedAnnotationId(created.data.id)
    } catch (err) {
      flash.error(
        err instanceof ApiError ? err.summary : err instanceof Error ? err.message : t('common.saveFailed'),
      )
      throw err
    }
  }

  async function handleConfirm(ann: Annotation) {
    setBusyId(ann.id)
    try {
      // 人直接确认时不带 revision 指针；提交勾选由 commit 事务写入指针。
      await confirmAnnotation(docId, ann.id)
      if (focusedAnnotationId === ann.id) clearFocusedAnnotation()
      await reloadAnnotations()
    } catch (err) {
      flash.error(
        err instanceof ApiError ? err.summary : err instanceof Error ? err.message : t('common.saveFailed'),
      )
    } finally {
      setBusyId(null)
    }
  }

  async function handleUnconfirm(ann: Annotation) {
    setBusyId(ann.id)
    try {
      await unconfirmAnnotation(docId, ann.id)
      setUnconfirmAnnotationTarget(null)
      await reloadAnnotations()
    } catch (err) {
      flash.error(
        err instanceof ApiError ? err.summary : err instanceof Error ? err.message : t('common.saveFailed'),
      )
    } finally {
      setBusyId(null)
    }
  }

  async function handleDelete(ann: Annotation) {
    setBusyId(ann.id)
    try {
      await deleteAnnotation(docId, ann.id)
      setDeleteAnnotationTarget(null)
      if (focusedAnnotationId === ann.id) clearFocusedAnnotation()
      await reloadAnnotations()
    } catch (err) {
      flash.error(
        err instanceof ApiError ? err.summary : err instanceof Error ? err.message : t('common.deleteFailed'),
      )
    } finally {
      setBusyId(null)
    }
  }

  async function handleReply(ann: Annotation, body: string) {
    setBusyId(ann.id)
    try {
      const actorId = await requireHumanActorId()
      if (!actorId) throw new Error(t('conv.needActors'))
      await replyAnnotation(docId, ann.id, { body, actor_id: actorId })
      await reloadAnnotations()
    } catch (err) {
      flash.error(
        err instanceof ApiError ? err.summary : err instanceof Error ? err.message : t('common.saveFailed'),
      )
      throw err
    } finally {
      setBusyId(null)
    }
  }

  async function handleDeleteReply(ann: Annotation, replyId: string) {
    setBusyId(ann.id)
    try {
      await deleteAnnotationReply(docId, ann.id, replyId)
      await reloadAnnotations()
    } catch (err) {
      flash.error(
        err instanceof ApiError ? err.summary : err instanceof Error ? err.message : t('common.deleteFailed'),
      )
    } finally {
      setBusyId(null)
    }
  }

  function revealAnnotationInMarks(annId: string) {
    const ann = annotationById.get(annId)
    if (!ann) return
    setFocusedAnnotationId(ann.id)
    const liveIds = ann.anchors.filter((a) => !a.stale).map((a) => a.block_id)
    if (liveIds.length > 0) {
      const el = articleRef.current?.querySelector(
        `[data-block-id="${liveIds[0]}"]`,
      )
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
    requestAnimationFrame(() => {
      document
        .getElementById(`annotation-${ann.id}`)
        ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
      requestAnimationFrame(() => measureFocusToolbar(ann.id))
    })
  }

  function setChatOpen(open: boolean) {
    if (!open) {
      if (chatPanel.current?.showList() === false) return
      setContextAnnotationIds([])
    } else {
      chatPanel.current?.refreshList()
    }
    setTopicPanelOpen(open)
  }

  async function handleNewConversation(
    refs: MessageRefInput[] = [],
    options?: { fresh?: boolean; shortcutLabel?: string },
  ) {
    const resources = refs.flatMap((ref): ComposerResourceRef[] => {
      if (ref.type !== 'annotation' || typeof ref.id !== 'string') return []
      const annotation = annotationById.get(ref.id)
      return [{
        key: `annotation:${ref.id}`, type: 'annotation', id: ref.id,
        title: (annotation?.body || annotation?.content || '').trim() || ref.id,
        ref,
      }]
    })
    if (!await chatPanel.current?.startConversation(resources, undefined, options)) return
    setContextAnnotationIds((current) => uniqueIds([
      ...(options?.fresh ? [] : current),
      ...resources.map((resource) => resource.id),
    ]))
    clearFocusedAnnotation()
    setTopicPanelOpen(true)
  }

  /**
   * 存勾选框，仅此而已。
   *
   * 它不解决冲突，也不决定发布内容 —— 发布送的是那一刻明确选中的 id。所以存不上
   * 最多是少一个勾，不会让发布的内容变成别的。
   */
  async function handleStageProposal(proposalId: string, staged: boolean) {
    await updateProposalStaged(docId, proposalId, staged)
    await proposalsQuery.reload()
  }

  /** 在互相竞争的候选里选这一条。落选的仍然 live，只是掉了勾选。 */
  async function handleAdoptProposal(proposalId: string) {
    if (!proposalReviewRevisionId) return
    try {
      await adoptProposal(docId, proposalId, proposalReviewRevisionId)
      await Promise.all([proposalsQuery.reload(), contentionsQuery.reload()])
    } catch (err) {
      flash.error(
        err instanceof ApiError
          ? err.summary
          : err instanceof Error
            ? err.message
            : t('proposal.adoptFailed'),
      )
      throw err
    }
  }

  /** 收回选择。不恢复拒绝，也不恢复别人当初的勾选 —— 只是把这场争论重新打开。 */
  async function handleUnadoptProposal(proposalId: string) {
    try {
      await unadoptProposal(docId, proposalId)
      await Promise.all([proposalsQuery.reload(), contentionsQuery.reload()])
    } catch (err) {
      flash.error(
        err instanceof ApiError
          ? err.summary
          : err instanceof Error
            ? err.message
            : t('proposal.adopt.failed'),
      )
      throw err
    }
  }

  async function handleRejectProposal(proposalId: string) {
    try {
      await rejectProposal(docId, proposalId)
      await Promise.all([
        proposalsQuery.reload(),
        contentionsQuery.reload(),
      ])
      flash.success(t('proposal.reject.success'))
    } catch (err) {
      flash.error(
        err instanceof ApiError
          ? err.summary
          : err instanceof Error
            ? err.message
            : t('proposal.reject.failed'),
      )
      throw err
    }
  }

  async function handleCommitProposals(input: ProposalCommitDraft) {
    const count = input.proposal_ids.length
    try {
      const { meta } = await commitProposalSelection(docId, input)
      await Promise.all([
        docQuery.reload(),
        revisionsQuery.reload(),
        reloadAnnotations(),
        proposalsQuery.reload(),
        contentionsQuery.reload(),
      ])
      // 全都已经生效时什么也没写 —— 说清楚，而不是报告「发布了 3 处改动」。
      if (meta.result === 'already_applied') {
        flash.success(
          t('proposal.review.alreadyApplied', {
            n: meta.already_applied_proposal_ids.length,
          }),
        )
      } else {
        flash.success(
          t('proposal.review.success', { n: meta.accepted_proposal_ids.length || count }),
        )
      }
    } catch (err) {
      // 正文在这期间变了：重新读一遍，让人看到新的对比，而不是把同一份选择换个
      // 更新的 id 再发一次。
      if (err instanceof ApiError && err.code === 'stale_document') {
        await Promise.all([
          docQuery.reload(),
          revisionsQuery.reload(),
          proposalsQuery.reload(),
          contentionsQuery.reload(),
        ])
      }
      flash.error(
        err instanceof ApiError
          ? err.summary
          : err instanceof Error
            ? err.message
            : t('proposal.review.failed'),
      )
      throw err
    }
  }

  if (docQuery.status === 'loading' && !doc) {
    return (
      <div className="flex min-h-0 w-full flex-1 items-center justify-center">
        <Spinner />
      </div>
    )
  }

  if ((docQuery.error && !doc) || !doc) {
    return (
      <div className="mx-auto w-full max-w-[1360px] px-5 pt-7">
        <Alert variant="error" title={t('common.loadFailed')}>
          {docQuery.error?.summary}
          <div className="mt-2 flex gap-2">
            <Link to="/documents" className="underline">
              {t('common.backToList')}
            </Link>
          </div>
        </Alert>
      </div>
    )
  }

  const readerStyle = getDocumentReaderStyle(settings)

  const unconfirmedCount =
    unconfirmedAnnotationsQuery.data?.length ??
    annotations.filter((annotation) => annotation.confirmed_at === null).length
  const archived = isDocumentArchived(doc)
  const selectedRevisionIndex = selectedRevisionSummary
    ? revisions.findIndex((revision) => revision.id === selectedRevisionSummary.id)
    : -1
  const selectedRevisionNumber =
    selectedRevisionIndex < 0 ? 0 : revisions.length - selectedRevisionIndex
  const previousRevisionIndex = previousRevisionSummary
    ? revisions.findIndex((revision) => revision.id === previousRevisionSummary.id)
    : -1
  const previousRevisionNumber =
    previousRevisionIndex < 0 ? 0 : revisions.length - previousRevisionIndex
  const selectedRevisionLabel =
    selectedRevisionIndex === 0
      ? t('docs.history.currentVersion')
      : selectedRevisionIndex === revisions.length - 1
        ? t('docs.history.initialVersion')
        : t('docs.history.revisionNumber', { n: selectedRevisionNumber })
  const previousRevisionLabel =
    previousRevisionIndex === revisions.length - 1
      ? t('docs.history.initialVersion')
      : t('docs.history.revisionNumber', { n: previousRevisionNumber })

  return (
    <div className="flex min-h-0 w-full flex-1 flex-col">
      {!isDemo && <WorkbenchLocation title={title} depth={1} ancestors={[
        { label: t('nav.documents'), to: '/documents' },
        ...(reviewMode ? [{ label: title, to: `/documents/${docId}` }] : []),
      ]} current={reviewMode ? t('proposal.review.title') : title} />}
      <div
        className={cn(
          'mx-auto flex min-h-0 w-full flex-1 flex-col',
          reviewMode && !isDemo ? null : 'px-5 pt-5 pb-3',
        )}
      >
      {reviewMode && !isDemo ? (
        <ProposalReviewDialog
          presentation="page"
          open
          initialProposalId={reviewProposalId}
          proposals={liveProposals}
          blocks={blocks}
          actors={actorsQuery.data ?? []}
          conversations={conversationsQuery.data ?? []}
          annotations={annotations}
          baseRevisionId={proposalReviewRevisionId}
          documentTitle={title}
          onOpenChange={(open) => {
            if (!open) navigate(`/documents/${encodeURIComponent(docId)}`)
          }}
          onStage={handleStageProposal}
          onAdopt={handleAdoptProposal}
          onUnadopt={handleUnadoptProposal}
          onReject={handleRejectProposal}
          onTopicProposalIdsChange={setReviewTopicProposalIds}
          onCommit={handleCommitProposals}
        />
      ) : (
        <>
      <div className="shrink-0 space-y-3">
      <PageHeader
        title={title}
        fullWidthDescription
        description={
          <div className="flex max-w-full flex-wrap items-center gap-2">
            <div className={cn(DOCUMENT_METADATA_PILL_CLASS_NAME, 'shrink-0 whitespace-nowrap')}>
              <div className="flex items-center gap-x-3">
              {isDemo ? (
                <Badge variant="accent">{t('demo.ann.badge')}</Badge>
              ) : null}
              {doc.status === 'draft' && !isDemo && !archived ? (
                <button
                  type="button"
                  title={t('docs.formalize.action')}
                  aria-haspopup="dialog"
                  onClick={() => setFormalizeConfirmOpen(true)}
                  className="inline-flex cursor-pointer items-center gap-2 text-muted-foreground transition-colors hover:text-primary focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                  <FilePenLine className="size-3.5" aria-hidden="true" />
                  {t('docs.status.draft')}
                </button>
              ) : (
                <span className="inline-flex items-center gap-2 font-semibold text-heading">
                  <span
                    aria-hidden="true"
                    className={cn(
                      'size-1.5 rounded-full ring-[3px]',
                      doc.status === 'draft' &&
                        'bg-warning ring-[color-mix(in_srgb,var(--warning)_12%,transparent)]',
                      doc.status === 'formal' &&
                        'bg-primary ring-[color-mix(in_srgb,var(--accent)_12%,transparent)]',
                      doc.status === 'applied' &&
                        'bg-muted-foreground ring-[color-mix(in_srgb,var(--text-muted)_12%,transparent)]',
                    )}
                  />
                  {doc.status === 'draft' ? t('docs.status.draft') : null}
                  {doc.status === 'formal' ? t('docs.status.formal') : null}
                  {doc.status === 'applied' ? t('docs.status.applied') : null}
                </span>
              )}
              <div className="inline-flex items-center gap-2 border-l border-border pl-3">
                <DocumentClassification document={doc} readOnly={isDemo} onUpdated={docQuery.reload} />
              </div>
              {archived ? (
                <span className="border-l border-border pl-3">
                  {t('docs.reader.archived')}
                </span>
              ) : null}
              {!isDemo && project ? doc.requirement_id ? (
                <div className="inline-flex items-center border-l border-border pl-3">
                  <DocumentRequirement document={doc} project={project} />
                </div>
              ) : (
                <Link
                  to={`/projects/${project.slug}`}
                  className="inline-flex items-center gap-1.5 border-l border-border pl-3 text-muted-foreground transition-colors hover:text-primary focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                  <Folder className="size-3.5" aria-hidden="true" />
                  {project.name}
                </Link>
              ) : null}
              {!isDemo && !project ? (
                <span className="inline-flex items-center gap-1.5 border-l border-border pl-3">
                  <Folder className="size-3.5" aria-hidden="true" />
                  {t('docs.reader.noProject')}
                </span>
              ) : null}
              {revisions.length > 0 ? (
                <button
                  type="button"
                  aria-pressed={mode === 'history'}
                  onClick={() => {
                    setMode('history')
                    setHistoryDisplay('snapshot')
                  }}
                  className="inline-flex cursor-pointer items-center gap-1.5 border-l border-border pl-3 transition-colors hover:text-primary focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                  <History className="size-3.5" aria-hidden="true" />
                  {t('docs.reader.revisions', { n: revisions.length })}
                </button>
              ) : null}
              {unconfirmedCount > 0 ? (
                <span className="inline-flex items-center gap-1.5 border-l border-border pl-3">
                  <MessageSquareWarning className="size-3.5" aria-hidden="true" />
                  {t('ann.unconfirmedCount', { n: unconfirmedCount })}
                </span>
              ) : null}
              {!isDemo ? <BacklinksDialog documentId={docId} /> : null}
              {!isDemo && liveProposals.length > 0 ? (
                <button
                  type="button"
                  onClick={() =>
                    navigate(`/documents/${encodeURIComponent(docId)}/review`)
                  }
                  aria-label={t('proposal.bar.review')}
                  className="inline-flex cursor-pointer items-center gap-1.5 border-l border-border pl-3 text-muted-foreground transition-colors hover:text-primary focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                  <GitCommitHorizontal className="size-3.5" aria-hidden="true" />
                  {t('proposal.bar.changes', { n: proposalSlotCount })}
                </button>
              ) : null}
              </div>
            </div>
            <div className="ml-auto flex shrink-0 items-center gap-0.5 rounded-[10px] border border-border bg-card/70 p-0.5">
              {mode === 'read' && hasContent ? (
                <button
                  type="button"
                  title={t('ann.marks.toggle')}
                  aria-pressed={showAnnMarks}
                  onClick={() => {
                    if (showAnnMarks) {
                      clearFocusedAnnotation()
                      setShowAnnMarks(false)
                      return
                    }
                    setShowAnnMarks(true)
                  }}
                  className={cn(
                    DOCUMENT_TOOLBAR_TRIGGER_CLASS_NAME,
                    showAnnMarks &&
                      'bg-primary-soft/65 text-primary hover:bg-primary-soft/85',
                  )}
                >
                  <Highlighter className="size-3.5" />
                  {t('ann.marks.label')}
                </button>
              ) : null}
              <ReaderSettings value={settings} onChange={updateSettings} />
              {mode === 'read' && !isDemo && !archived && (doc.status === 'draft' || (doc.status === 'formal' && doc.requirement_id)) ? (
                <DocumentActionsMenu
                  fileBusy={fileBusy}
                  formalizeBusy={formalizeBusy}
                  onFormalize={doc.status === 'draft' ? () => setFormalizeConfirmOpen(true) : undefined}
                  onFile={doc.status === 'formal' && doc.requirement_id ? () => setFileConfirmOpen(true) : undefined}
                />
              ) : null}
            </div>
          </div>
        }
        actions={
          mode === 'history' ? (
            <button
              type="button"
              onClick={() => setMode('read')}
              className="flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-[0.88rem] font-semibold text-muted-foreground transition-colors hover:text-heading"
            >
              <ArrowLeft className="size-3.5" />
              {t('docs.history.backToReading')}
            </button>
          ) : undefined
        }
      />

      {isDemo ? (
        <Alert variant="info" title={t('demo.ann.bannerTitle')}>
          {t('demo.ann.bannerDesc')}
        </Alert>
      ) : null}

      {!isDemo && !archived && doc.status === 'formal' && fileError ? (
        <div className="space-y-2">
          {fileError === 'not_formal' ? (
            <Alert variant="warning" title={t('docs.file.notFormal')}>
              {t('docs.formalize.hint')}
            </Alert>
          ) : null}
          {fileError === 'already_applied' ? (
            <Alert variant="info" title={t('docs.status.applied')}>
              {t('docs.file.alreadyApplied')}
            </Alert>
          ) : null}
          {fileError === 'no_chunks' ? (
            <Alert variant="warning" title={t('docs.file.failed')}>
              {t('docs.file.noChunks')}
            </Alert>
          ) : null}
          {fileError === 'task_before_chunk' ? (
            <Alert variant="warning" title={t('docs.file.failed')}>
              {t('docs.file.taskBeforeChunk')}
            </Alert>
          ) : null}
          {fileError && typeof fileError === 'object' ? (
            <Alert variant="warning" title={t('docs.file.failed')}>
              {fileError.chunk
                ? t('docs.file.validation', { chunk: fileError.chunk })
                : t('docs.file.validationNoChunk')}
            </Alert>
          ) : null}
        </div>
      ) : null}
      </div>

      {mode === 'history' ? (
        <section
          aria-label={t('docs.reader.historyRegion')}
          className="mt-4 grid min-h-0 flex-1 overflow-hidden rounded-xl border border-border bg-card shadow-sm lg:grid-cols-[19rem_minmax(0,1fr)]"
        >
          {revisionsQuery.status === 'loading' && revisions.length === 0 ? (
            <div className="p-5 lg:col-span-2">
              <Spinner />
            </div>
          ) : revisions.length === 0 ? (
            <div className="p-5 lg:col-span-2">
              <EmptyState
                title={t('doc.version.none')}
                description={t('doc.empty.desc')}
              />
            </div>
          ) : (
            <>
              <aside className="min-h-0 overflow-y-auto border-b border-border bg-muted/35 lg:border-r lg:border-b-0">
                <div className="sticky top-0 z-10 flex items-center justify-between border-b border-border bg-muted/90 px-5 py-3.5 backdrop-blur-sm lg:h-[4.5rem]">
                  <h2 className="text-[0.92rem] font-semibold text-heading">
                    {t('docs.reader.historyRegion')}
                  </h2>
                  <span className="text-[0.72rem] text-muted-foreground">
                    {t('docs.history.latestFirst')}
                  </span>
                </div>
                <ol className="divide-y divide-border/70">
                  {revisions.map((revision, index) => {
                    const active = revision.id === selectedRevisionSummary?.id
                    const number = revisions.length - index
                    const label =
                      index === 0
                        ? t('docs.history.currentVersion')
                        : index === revisions.length - 1
                          ? t('docs.history.initialVersion')
                          : t('docs.history.revisionNumber', { n: number })
                    return (
                      <li key={revision.id}>
                        <button
                          type="button"
                          aria-pressed={active}
                          onClick={() => {
                            setSelectedRevisionId(revision.id)
                            setHistoryDisplay('snapshot')
                          }}
                          className={cn(
                            'group relative flex w-full cursor-pointer gap-3 border-l-[3px] px-4 py-3.5 text-left transition-colors',
                            active
                              ? 'border-primary bg-primary-soft/70'
                              : 'border-transparent hover:bg-muted',
                          )}
                        >
                          <span
                            aria-hidden="true"
                            className={cn(
                              'mt-1.5 size-2.5 shrink-0 rounded-full border-2 bg-card ring-4 ring-muted',
                              active
                                ? 'border-primary bg-primary ring-primary-soft'
                                : 'border-muted-foreground/60 group-hover:border-primary/70',
                            )}
                          />
                          <span className="flex min-w-0 flex-1 flex-col gap-1">
                            <span className="flex items-center justify-between gap-2">
                              <strong className="text-[0.88rem] font-semibold text-heading">
                                {label}
                              </strong>
                              <span className="text-[0.7rem] text-muted-foreground">
                                v{number}
                              </span>
                            </span>
                            <time className="text-[0.75rem] text-muted-foreground">
                              {formatDateTime(revision.inserted_at, locale)}
                            </time>
                            <span
                              className={cn(
                                'mt-0.5 line-clamp-2 text-[0.78rem] leading-relaxed',
                                revision.change_summary
                                  ? 'text-muted-foreground'
                                  : 'italic text-muted-foreground/65',
                              )}
                            >
                              {revision.change_summary ?? t('docs.history.noSummary')}
                            </span>
                          </span>
                        </button>
                      </li>
                    )
                  })}
                </ol>
              </aside>

              <div className="flex min-h-0 min-w-0 flex-col">
                <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border bg-background px-5 py-3.5 sm:px-6 lg:h-[4.5rem]">
                  <div className="min-w-0">
                    <p className="text-[0.68rem] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
                      {historyDisplay === 'diff'
                        ? t('docs.history.diffRegion')
                        : t('docs.history.viewingSnapshot')}
                    </p>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2">
                      <strong className="text-[0.95rem] text-heading">
                        {historyDisplay === 'diff'
                          ? t('docs.history.compareHeading', {
                              from: previousRevisionLabel,
                              to: selectedRevisionLabel,
                            })
                          : selectedRevisionLabel}
                      </strong>
                      {selectedRevisionIndex === 0 ? (
                        <Badge variant="accent">{t('docs.reader.latest')}</Badge>
                      ) : null}
                    </div>
                  </div>
                  {historyDisplay === 'diff' ? (
                    <button
                      type="button"
                      onClick={() => setHistoryDisplay('snapshot')}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border bg-card px-3 py-2 text-[0.82rem] font-semibold text-muted-foreground transition-colors hover:text-heading"
                    >
                      <ArrowLeft className="size-3.5" />
                      {t('docs.history.backToSnapshot')}
                    </button>
                  ) : previousRevisionSummary ? (
                    <button
                      type="button"
                      onClick={() => setHistoryDisplay('diff')}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border bg-card px-3 py-2 text-[0.82rem] font-semibold text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary"
                    >
                      <GitCompareArrows className="size-3.5" />
                      {t('docs.history.comparePrevious')}
                    </button>
                  ) : null}
                </div>

                <div
                  tabIndex={0}
                  role="region"
                  aria-label={
                    historyDisplay === 'diff'
                      ? t('docs.history.diffRegion')
                      : t('docs.history.snapshotRegion')
                  }
                  className="min-h-0 flex-1 overflow-y-auto bg-background outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
                >
                  {selectedRevisionQuery.status === 'loading' &&
                  !selectedRevisionQuery.data ? (
                    <div className="flex justify-center py-10">
                      <Spinner />
                    </div>
                  ) : selectedRevisionQuery.error ? (
                    <Alert variant="error" title={t('common.loadFailed')}>
                      {selectedRevisionQuery.error.summary}
                    </Alert>
                  ) : historyDisplay === 'diff' ? (
                    previousRevisionQuery.status === 'loading' || !revisionDiff ? (
                      previousRevisionQuery.error ? (
                        <Alert variant="error" title={t('common.loadFailed')}>
                          {previousRevisionQuery.error.summary}
                        </Alert>
                      ) : (
                        <div className="flex justify-center py-10">
                          <Spinner />
                        </div>
                      )
                    ) : (
                      <div
                        className={cn(
                          DOCUMENT_READER_SURFACE_CLASS_NAME,
                          'mx-auto max-w-[860px]',
                        )}
                        style={readerStyle}
                      >
                        <DiffView diff={revisionDiff} />
                      </div>
                    )
                  ) : selectedRevisionQuery.data ? (
                    <ReferenceResolutionProvider sources={selectedRevisionBlocks}>
                      <article
                        className={cn(
                          DOCUMENT_READER_SURFACE_CLASS_NAME,
                          'min-h-full',
                        )}
                        style={readerStyle}
                      >
                        <h2 className="mb-9 font-serif text-[1.75rem] font-bold text-heading">
                          {selectedRevisionQuery.data.title}
                        </h2>
                        {selectedRevisionBlocks.length > 0 ? (
                          selectedRevisionBlocks.map((block) => (
                            <div key={block.id} data-block-id={block.id}>
                              <BlockView block={block} />
                            </div>
                          ))
                        ) : (
                          <EmptyState
                            title={t('doc.empty.title')}
                            description={t('doc.empty.desc')}
                          />
                        )}
                      </article>
                    </ReferenceResolutionProvider>
                  ) : null}
                </div>
              </div>
            </>
          )}
        </section>
      ) : !hasContent && liveProposals.length === 0 ? (
        <section className="mt-4 rounded-lg border border-border bg-card px-5 py-8">
          <EmptyState
            title={t('doc.empty.title')}
            description={t('doc.empty.desc')}
          />
        </section>
      ) : (
        /*
         * 视口填满：正文列独立滚动，侧栏 h-full 钉在剩余高度内
         *（避免 sticky + max-height 在页头下方时底栏按钮掉出可视区）。
         * xl: [ 文档 | 侧栏 ]
         */
        <div className="mt-4 flex min-h-0 flex-1 flex-col gap-4 border-t border-border xl:flex-row xl:gap-6 2xl:gap-8">
          <DocumentToc
            headings={tocHeadings}
            scrollContainerRef={docColumnRef}
          />
          <div
            ref={docColumnRef}
            tabIndex={0}
            role="region"
            aria-label={t('docs.reader.bodyRegion')}
            className="min-h-0 min-w-0 flex-1 overflow-y-auto outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
            onClick={(event) => {
              const target = event.target
              if (!(target instanceof Element) || !event.currentTarget.contains(target)) return
              if (
                target.closest(
                  'mark[data-ann-mark], [data-ann-composer], [data-slot="popover-content"], button, a, input, textarea, select, [contenteditable="true"], [role="button"]',
                )
              ) return
              clearFocusedAnnotation()
            }}
          >
            <ReferenceResolutionProvider sources={blocks}>
            <article
              ref={articleRef}
              className={DOCUMENT_READER_SURFACE_CLASS_NAME}
              style={readerStyle}
              onPointerDownCapture={(event) => {
              // keydown 可能与按鼠标发生在同一帧；在浏览器判定 drag source 前再同步兜底。
              setAnnotationDragMode(event.shiftKey)
            }}
            onDragStart={(event) => {
              const target = event.target as HTMLElement | null
              const pointedMark = document
                .elementsFromPoint(event.clientX, event.clientY)
                .find(
                  (element): element is HTMLElement =>
                    element instanceof HTMLElement &&
                    element.matches('mark[data-ann-mark]') &&
                    Boolean(articleRef.current?.contains(element)),
                )
              const mark =
                pointedMark ??
                (target?.closest?.('mark[data-ann-mark]') as HTMLElement | null)
              if (!mark) return
              const dragModeActive = articleRef.current?.classList.contains(
                'doc-reader--annotation-drag',
              )
              if (!dragModeActive) {
                event.preventDefault()
                mark.draggable = false
                return
              }
              const items = annotationIdsFromMark(mark)
                .filter((id) => id !== 'compose')
                .flatMap((id) => {
                  const ann = annotationById.get(id)
                  return ann
                    ? [
                        {
                          type: 'annotation' as const,
                          id: ann.id,
                          document_id: ann.document_id,
                          preview: focusQuote(ann).text || ann.body,
                        },
                      ]
                    : []
                })
              if (items.length === 0) return
              writeAnnotationDrag(event.dataTransfer, items)
            }}
            onClick={(e) => {
              const target = e.target as HTMLElement | null
              if (target?.closest?.('[data-slot="popover-content"]')) {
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
            {blocks.map((block) => {
              const marks = marksByBlock.get(block.id) ?? []
              const blockProposals = proposalsByBlock.get(block.id) ?? []
              const proposalCount = blockProposals.length
              // 这一段上有没有还没人选过的争用。数量不是判据：同一段的改写和移动
              // 是两条不冲突的改动。
              const proposalContended = blockProposals.some((proposal) =>
                contendedProposalIds.has(proposal.id),
              )
              const focusedHere =
                Boolean(focusedAnnotationId) &&
                marks.some(
                  (m) =>
                    m.annotationId === focusedAnnotationId ||
                    m.annotationIds?.includes(focusedAnnotationId!),
                )
              const blockTone = blockToneByBlock.get(block.id)
              return (
                <div
                  key={block.id}
                  data-block-id={block.id}
                  className={cn(
                    'doc-ann-block relative rounded-sm',
                    deepLinkBlockId === block.id &&
                      'bg-primary-soft/30 ring-2 ring-primary/35 ring-inset',
                    focusedHere && 'doc-ann-block--context',
                    blockTone === 'focus' && 'doc-ann-block--focus',
                    // 块内已有聚焦的 mark 时，别用整段的弱色把它压下去
                    blockTone === 'preview' &&
                      !focusedHere &&
                      'doc-ann-block--preview',
                    blockTone === 'idle' && !focusedHere && 'doc-ann-block--has',
                  )}
                >
                  {proposalCount > 0 ? (
                    <button
                      type="button"
                      aria-label={
                        proposalContended
                          ? t('proposal.marker.contention', { n: proposalCount })
                          : t('proposal.marker.change')
                      }
                      title={
                        proposalContended
                          ? t('proposal.marker.contention', { n: proposalCount })
                          : t('proposal.marker.change')
                      }
                      onClick={() => openProposalReview(blockProposals[0]?.id ?? null)}
                      className={cn(
                        'absolute top-1 -left-8 z-10 inline-flex size-6 cursor-pointer items-center justify-center rounded-full border bg-card text-[0.65rem] font-bold shadow-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
                        proposalContended
                          ? 'border-destructive/45 text-destructive hover:bg-destructive-soft'
                          : 'border-primary/35 text-primary hover:bg-primary-soft',
                      )}
                    >
                      {proposalCount}
                    </button>
                  ) : null}
                  <TextHighlight
                    marks={marks}
                    contentKey={`${block.id}:${block.content}:${marks.map((m) => `${m.annotationId}:${m.className}`).join('|')}`}
                  >
                    <BlockView
                      block={block}
                      headingIds={headingIdsByBlock.get(block.id)}
                    />
                  </TextHighlight>
                </div>
              )
            })}
            </article>
            </ReferenceResolutionProvider>

          </div>

          {/* 批注固定留在文档侧栏；话题统一使用右下角浮动窗口。 */}
          {showAnnMarks ? (
            <div
              className={cn(
                'flex min-h-0 w-full shrink-0 flex-col',
                'h-[min(26rem,46vh)] xl:h-full xl:w-[22rem]',
              )}
            >
              <AnnotationSidebar
                presentation="rail"
                annotations={annotations}
                conversations={conversations}
                loading={
                  annotationsQuery.status === 'loading' && !annotationsQuery.data
                }
                activeId={focusedAnnotationId}
                highlightedIds={contextAnnIdSet}
                onSelectAnnotation={focusAnnotation}
                onHoverAnnotation={(ann) =>
                  setHoveredAnnotationId(ann?.id ?? null)
                }
                onCreateDocLevel={handleDocLevelCreate}
                onConfirm={(annotation) => void handleConfirm(annotation)}
                onUnconfirm={setUnconfirmAnnotationTarget}
                onReply={handleReply}
                onOpenChat={(annotation) =>
                  handleNewConversation([
                    {
                      type: 'annotation',
                      id: annotation.id,
                      document_id: annotation.document_id,
                    },
                  ])
                }
                onDeleteReply={handleDeleteReply}
                onDelete={setDeleteAnnotationTarget}
                busyId={busyId}
                onOpenConversation={(id) => setProvenanceConversationId(id)}
                onRequestReview={() => { void handleNewConversation([], { shortcutLabel: '通读文档' }) }}
                className="min-h-0 flex-1"
              />
            </div>
          ) : null}
        </div>
      )}
        </>
      )}

      <ConversationDock
        open={topicPanelOpen}
        expanded={topicPanelExpanded}
        onOpenChange={setChatOpen}
        onExpandedChange={setTopicPanelExpanded}
        onStart={() => { void handleNewConversation() }}
        onStartFresh={() => { void handleNewConversation([], { fresh: true }) }}
        onDropRefs={mode === 'read' && hasContent ? (refs) => {
          void handleNewConversation(refs.map(({ id, document_id }) => ({ type: 'annotation', id, document_id })))
        } : undefined}
      >
        <ConversationChatPanel
          ref={chatPanel}
          showFooterNewAction={false}
          mentionContext={isDemo ? { kind: 'global' } : { kind: 'document', documentId: docId, annotations }}
          pageResources={pageChatResources}
          expanded={topicPanelExpanded}
          onToggleExpanded={() => setTopicPanelExpanded((value) => !value)}
          onClosePanel={() => setChatOpen(false)}
          onOpenAnnotation={(id) => {
            setChatOpen(false)
            setShowAnnMarks(true)
            revealAnnotationInMarks(id)
          }}
        />
      </ConversationDock>
      {provenanceConversationId && !isDemo ? (
        <WorkingSetReviewDialog
          key={provenanceConversationId}
          open
          conversationId={provenanceConversationId}
          conversationTitle={conversations.find((item) => item.id === provenanceConversationId)?.title || t('conv.untitled')}
          onOpenChange={(open) => { if (!open) setProvenanceConversationId(null) }}
          onCommitted={(result) => {
            flash.success(t('proposal.workingSet.success', { n: result.proposals, docs: result.documents }))
            void Promise.all([docQuery.reload(), revisionsQuery.reload(), reloadAnnotations(), reloadProposals(), reloadContentions()])
          }}
          onResolveContention={(targetDocId, proposal) => {
            if (targetDocId === docId) openProposalReview(proposal.id)
            else navigate(`/documents/${encodeURIComponent(targetDocId)}/review?proposal=${encodeURIComponent(proposal.id)}`)
          }}
        />
      ) : null}

      <SelectionActionMenu
        visible={
          (actionMenuOpen && composeDrafts.length > 0 && !composerOpen) ||
          // 菜单的批注动作会「复用同一锚点新建同级批注」，只在能指到具体文字
          // 时才成立。整段锚定的批注造出来的还是整段锚定，正文里分不出是哪
          // 条；删除侧栏卡片上本来就有，所以这种情况整个菜单不出。
          (Boolean(focusedAnnotationId) &&
            hasLocatableSelection(annotationById.get(focusedAnnotationId!)) &&
            !actionMenuOpen &&
            !composerOpen)
        }
        anchorRect={
          actionMenuOpen || composerOpen ? selectionRect : focusToolbarRect
        }
        busy={
          menuBusy ||
          (Boolean(focusedAnnotationId) && busyId === focusedAnnotationId)
        }
        onAction={(kind) => void handleSelectionAction(kind)}
        onCopy={() => void handleCopySelection()}
        onClear={
          actionMenuOpen || composerOpen
            ? clearComposeSelection
            : clearFocusedAnnotation
        }
        onDelete={
          focusedAnnotationId && !actionMenuOpen && !composerOpen
            ? () => {
                const ann = annotationById.get(focusedAnnotationId)
                if (ann) setDeleteAnnotationTarget(ann)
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

      <ConfirmDialog
        open={unconfirmAnnotationTarget !== null}
        title={t('ann.unconfirmConfirmTitle')}
        confirmLabel={t('ann.unconfirm')}
        danger={false}
        loading={
          unconfirmAnnotationTarget !== null &&
          busyId === unconfirmAnnotationTarget.id
        }
        onCancel={() => {
          if (
            unconfirmAnnotationTarget &&
            busyId !== unconfirmAnnotationTarget.id
          ) {
            setUnconfirmAnnotationTarget(null)
          }
        }}
        onConfirm={() => {
          if (unconfirmAnnotationTarget) {
            void handleUnconfirm(unconfirmAnnotationTarget)
          }
        }}
      >
        {t('ann.unconfirmConfirmBody')}
      </ConfirmDialog>

      <ConfirmDialog
        open={deleteAnnotationTarget !== null}
        title={t('ann.deleteConfirmTitle')}
        confirmLabel={t('ann.delete')}
        loading={
          deleteAnnotationTarget !== null && busyId === deleteAnnotationTarget.id
        }
        onCancel={() => {
          if (deleteAnnotationTarget && busyId !== deleteAnnotationTarget.id) {
            setDeleteAnnotationTarget(null)
          }
        }}
        onConfirm={() => {
          if (deleteAnnotationTarget) void handleDelete(deleteAnnotationTarget)
        }}
      >
        {t('ann.deleteConfirmBody')}
      </ConfirmDialog>

      <ConfirmDialog
        open={fileConfirmOpen}
        title={t('docs.file.confirmTitle')}
        confirmLabel={t('docs.file.confirmAction')}
        danger={false}
        loading={fileBusy}
        onCancel={() => {
          if (!fileBusy) setFileConfirmOpen(false)
        }}
        onConfirm={() => void handleFileBreakdown()}
      >
        {t('docs.file.confirmBody')}
      </ConfirmDialog>

      <ConfirmDialog
        open={formalizeConfirmOpen}
        title={t('docs.formalize.confirmTitle')}
        confirmLabel={t('docs.formalize.confirmAction')}
        danger={false}
        loading={formalizeBusy}
        onCancel={() => {
          if (!formalizeBusy) setFormalizeConfirmOpen(false)
        }}
        onConfirm={() => void handleFormalize()}
      >
        {t('docs.formalize.confirmBody')}
      </ConfirmDialog>

      </div>
    </div>
  )
}
