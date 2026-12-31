import {
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Link, useBlocker, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  ChevronDown,
  GitCompareArrows,
  MessageSquare,
  PackageCheck,
  Stamp,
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
import { findHumanProfile, listActors } from '@/api/actors'
import {
  fileRequirementBreakdown,
  formalizeRequirementDocument,
  getDocument,
  getRevision,
  listRevisions,
} from '@/api/documents'
import { ApiError } from '@/api/errors'
import { getProposal, listScopedProposals } from '@/api/proposals'
import { createRevisionAnnotation } from '@/api/revisionDiscussion'
import { isDemoAnnotationDoc } from '@/api/mock/documents'
import { ReferenceCopyMenu } from '@/components/ReferenceCopyMenu'
import { AnnotationSidebar } from '@/components/docs/AnnotationSidebar'
import { ConnectedRevisionReader } from '@/components/docs/ConnectedRevisionReader'
import type { RevisionReaderChatTarget } from '@/components/docs/RevisionReader'
import { DocumentAnnotationRail } from '@/components/docs/DocumentAnnotationRail'
import { ConversationDock } from '@/components/chat/ConversationDock'
import { WorkbenchContext } from '@/components/layout/WorkbenchContext'
import { WorkbenchLocation, WorkbenchPanel, WorkbenchStatus, WorkbenchStatusEnd } from '@/components/layout/WorkbenchNavigation'
import { workbenchListReturn } from '@/components/layout/workbenchListReturn'
import { ConversationChatPanel, type ConversationChatPanelHandle } from '@/components/chat/ConversationChatPanel'
import type { ComposerResourceRef } from '@/components/chat/ResourceMentionMenu'
import { MarkdownSummary } from '@/components/docs/MarkdownContent'
import { BlockView } from '@/components/docs/BlockView'
import { BacklinksDialog } from '@/components/docs/BacklinksDialog'
import { DiffView } from '@/components/docs/DiffView'
import { ReferenceResolutionProvider } from '@/components/docs/ReferenceResolution'
import { DocumentToc } from '@/components/docs/DocumentToc'
import {
  DocumentInfo,
  DocumentInfoCount,
  DOCUMENT_INFO_ACTION_CLASS_NAME,
  DOCUMENT_INFO_ROW_CLASS_NAME,
} from '@/components/docs/DocumentInfo'
import {
  DOCUMENT_READER_SURFACE_CLASS_NAME,
  getDocumentReaderStyle,
} from '@/components/docs/documentReaderStyles'
import { ReaderSettings } from '@/components/docs/ReaderSettings'
import { BlockReviewPreview } from '@/components/docs/BlockReviewPreview'
import { DiscussionSnapshot, ProposalDiscussionComposer } from '@/components/docs/DiscussionTarget'
import { Button } from '@/components/ui/button'
import { ResolutionRecord } from '@/components/docs/ResolutionDetails'
import { ResolutionHistory, ResolutionNotice } from '@/components/docs/ResolutionHistory'
import { useResolutionAccess } from '@/components/docs/useResolutionAccess'
import { restrictedDocumentAccess } from '@/lib/documentPolicy'
import { NativeDocumentControls } from '@/components/docs/NativeDocumentControls'
import { matchesDocument, nativeStatusKey, projectionOf, proposalCounts } from '@/components/docs/documentProjection'
import { RevisionLocation } from '@/components/docs/RevisionLocation'
import { DocumentContentEditor } from '@/components/docs/DocumentContentEditor'
import { DocumentReviewPanel } from '@/components/docs/DocumentReviewPanel'
import { SelectionActionMenu, type SelectionAction } from '@/components/docs/SelectionActionMenu'
import { QuoteReview, SourceQuote, type QuoteReviewRequest } from '@/components/docs/QuoteReview'
import { SelectionComposer } from '@/components/docs/SelectionComposer'
import { TextHighlight } from '@/components/docs/TextHighlight'
import { DocumentClassification, DocumentRequirement } from '@/components/docs/DocumentClassification'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { useFlash } from '@/components/ui/flashContext'
import { Spinner } from '@/components/ui/spinner'
import { EmptyState } from '@/components/ui/empty-state'
import { ResourceLabels } from '@/components/labels/ResourceLabels'
import { useDraftBookCredentialLoss } from '@/hooks/draftBookWorkspace'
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
import { uniqueIds } from '@/lib/conversations'
import { computeDocDiff } from '@/lib/docDiff'
import { requirementPrecondition } from '@/lib/documentPolicy'
import { discussionIsHistorical, proposalsAtBlocks, renderedQuoteSegments, revisionQuoteTargets, type ExactQuote } from '@/lib/documentReview'
import { formatDateTime } from '@/lib/format'
import {
  documentTocHeadings,
  tocHeadingIdsByBlock,
} from '@/lib/documentToc'
import { cn } from '@/lib/utils'
import type { MessageRefInput } from '@/types/conversations'
import type { RequirementHead } from '@/types/documentPolicy'
import type {
  Annotation,
  AnnotationKind,
  AnnotationTarget,
  DocumentProposal,
} from '@/types/docs'
import {
  documentBlocks,
  documentTitle,
  isDocumentArchived,
  revisionBlocks,
} from '@/types/docs'

type Mode = 'read' | 'history' | 'edit'
type BodyDraft = SelectionAnchorDraft & { selection?: ExactQuote; source?: string }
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
  const docId = forcedDocId || routeDocId
  return <DocumentAccess key={docId} docId={docId} reviewMode={reviewMode} />
}

function DocumentAccess(props: { docId: string; reviewMode: boolean }) {
  const channel = useDraftBookCredentialLoss()
  const { t } = useI18n()
  const [lost, setLost] = useState(false)
  useLayoutEffect(() => channel?.subscribe(() => setLost(true)), [channel])
  if (lost) return <div className="p-6"><Alert>{t('draftBusiness.accessLost')}</Alert>
    <Button onClick={() => setLost(false)}>{t('common.retry')}</Button></div>
  return <DocumentReader {...props} />
}

function DocumentReader({ docId, reviewMode }: { docId: string; reviewMode: boolean }) {
  const [searchParams] = useSearchParams()
  const { key: locationKey, state: listState } = useLocation()
  const listBack = workbenchListReturn('/documents', listState)
  const isDemo = isDemoAnnotationDoc(docId)
  const { t, locale } = useI18n()
  const flash = useFlash()
  const dismissMobilePanel = useContext(WorkbenchContext)?.dismissMobilePanel
  const navigationTitleId = useId()
  const annotationRailId = useId()
  const navigate = useNavigate()
  const linkedRevisionId = reviewMode ? null : searchParams.get('revision')
  const linkedBlock = linkedRevisionId ? searchParams.get('block') : null
  const linkedProposalDiscussion = searchParams.get('discussion')
  const deepLinkBlockId = reviewMode || linkedRevisionId ? null : searchParams.get('block')
  const deepLinkAnnotationId = reviewMode ? null : searchParams.get('annotation')
  // 深链接指的是**一条提案**，不是一个段落：同一段可以同时挂着改写和移动，
  // 说「去看第 3 段」并没有说去看哪一条。
  const reviewProposalId = reviewMode ? searchParams.get('proposal') : null

  function openProposalReview(proposalId?: string | null) {
    const query = proposalId ? `?proposal=${encodeURIComponent(proposalId)}` : ''
    setMode('read')
    navigate(`/documents/${encodeURIComponent(docId)}/review${query}`, { state: listState })
  }

  const docQuery = useAsync(
    async (signal) => (await getDocument(docId, signal)).data,
    [docId],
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
  const actorsQuery = useAsync(
    async (signal) => (await listActors(signal)).data,
    [],
  )
  const proposalsQuery = useAsync(
    async (signal) =>
      isDemo
        ? null
        : await listScopedProposals(docId, undefined, signal),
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
  const reloadDocument = docQuery.reload
  const reloadRevisions = revisionsQuery.reload
  const reloadReview = useCallback(async () => {
    await Promise.all([reloadDocument(), reloadRevisions(), reloadProposals(), reloadAnnotations()])
  }, [reloadDocument, reloadRevisions, reloadProposals, reloadAnnotations])

  useEffect(() => {
    if (isDemo) return
    const refresh = () => {
      if (document.visibilityState === 'visible') void reloadReview()
    }
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [isDemo, reloadReview])

  const { settings, updateSettings } = useDocReaderSettings()
  const [mode, setMode] = useState<Mode>(linkedRevisionId ? 'history' : 'read')
  const editorGuard = useRef<(() => boolean) | null>(null)
  // Links, programmatic search navigation and history POP all go through the data router.
  const dismissResolution = useRef<(() => void) | null>(null)
  useBlocker(() => {
    if (dismissResolution.current) {
      dismissResolution.current()
      return true
    }
    return editorGuard.current?.() === false
  })
  function canLeave() {
    if (editorGuard.current?.() === false) return false
    // A local mode switch may also remove an edit query param. Confirm only once.
    editorGuard.current = null
    return true
  }
  const [selectedRevisionId, setSelectedRevisionId] = useState<string | null>(linkedRevisionId)
  const [discussionScope, setDiscussionScope] = useState<{ blockId?: string | null; proposal?: DocumentProposal } | null>(null)
  const [proposalComposerOpen, setProposalComposerOpen] = useState(false)
  const [revealDiscussion, setRevealDiscussion] = useState<{ id: string; key: number } | null>(null)
  const [previewReset, setPreviewReset] = useState<{ id: string; key: number } | null>(null)
  const [historyDisplay, setHistoryDisplay] = useState<HistoryDisplay>('snapshot')

  const [composeDrafts, setComposeDrafts] = useState<BodyDraft[]>([])
  const [quoteReview, setQuoteReview] = useState<QuoteReviewRequest | null>(null)
  const [focusedAnnotationId, setFocusedAnnotationId] = useState<string | null>(null)
  const [contextAnnotationIds, setContextAnnotationIds] = useState<string[]>([])
  const [hoveredAnnotationId, setHoveredAnnotationId] = useState<string | null>(null)
  const [topicPanelOpen, setTopicPanelOpen] = useState(false)
  const [topicPanelExpanded, setTopicPanelExpanded] = useState(false)
  const [reviewTopicProposalIds, setReviewTopicProposalIds] = useState<string[]>([])
  const chatPanel = useRef<ConversationChatPanelHandle>(null)
  const [selectionRect, setSelectionRect] = useState<DOMRect | null>(null)
  const [actionMenuOpen, setActionMenuOpen] = useState(false)
  const [composerOpen, setComposerOpen] = useState(false)
  const overlayOpenRef = useRef(false)
  overlayOpenRef.current = actionMenuOpen || composerOpen
  const [showAnnMarks, setShowAnnMarks] = useState(isDemo)
  const [outlineTarget, setOutlineTarget] = useState<HTMLDivElement | null>(null)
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
  const composeDraftsRef = useRef<BodyDraft[]>([])
  composeDraftsRef.current = composeDrafts
  const selectedTextRef = useRef('')
  const selectionTargetRef = useRef<AnnotationTarget | null>(null)
  const selectionActionLockRef = useRef(false)
  useEffect(() => {
    setDeleteAnnotationTarget(null)
    setUnconfirmAnnotationTarget(null)
  }, [docId, isDemo])

  const doc = docQuery.data
  const projection = doc?.id === docId && !docQuery.error ? projectionOf(doc) : null
  const readOnly = !isDemo && (!projection || !!projection.archived_at || projection.publish_mode === 'read_only')
  const title = !doc ? '' : projection?.scope === 'native' ? doc.latest_revision.title || t('pub.untitled') : documentTitle(doc)
  const titleBlock = doc?.latest_revision.blocks?.find(b => 'role' in b && b.role === 'title')
  const titleBlockId = titleBlock && 'block_id' in titleBlock && typeof titleBlock.block_id === 'string' ? titleBlock.block_id : null
  const linkedEdit = searchParams.get('edit') === 'me'
  useEffect(() => {
    if (linkedEdit && !readOnly && !isDemo) setMode('edit')
  }, [linkedEdit, readOnly, isDemo])
  const blocks = useMemo(() => (doc ? documentBlocks(doc) : []), [doc])
  const tocHeadings = useMemo(() => documentTocHeadings(blocks), [blocks])
  const headingIdsByBlock = useMemo(
    () => tocHeadingIdsByBlock(tocHeadings),
    [tocHeadings],
  )
  const hasContent = blocks.length > 0
  const linkedDocumentReady = doc?.id === docId
  // Following a new link to this same reader can happen while history is open.
  useEffect(() => {
    if (linkedRevisionId) {
      setSelectedRevisionId(linkedRevisionId)
      setHistoryDisplay('snapshot')
      setMode('history')
    } else if (deepLinkBlockId || deepLinkAnnotationId) setMode('read')
    else if (!linkedEdit) setMode(previous => previous === 'edit' ? 'read' : previous)
  }, [locationKey, deepLinkBlockId, deepLinkAnnotationId, linkedRevisionId, linkedEdit])
  const orderedBlockIds = useMemo(() => blocks.map((b) => b.id), [blocks])

  useEffect(() => {
    if (!deepLinkBlockId || !linkedDocumentReady || mode !== 'read') return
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
      container.scrollTo({ top: centeredTop, behavior: 'instant' })
      block.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [deepLinkBlockId, linkedDocumentReady, locationKey, mode, orderedBlockIds])

  const [formalizeBusy, setFormalizeBusy] = useState(false)
  const [formalizeTarget, setFormalizeTarget] = useState<RequirementHead | null>(null)
  const draftTriggerRef = useRef<HTMLButtonElement>(null)
  const infoHeaderRef = useRef<HTMLButtonElement>(null)
  const [fileBusy, setFileBusy] = useState(false)
  const [fileTarget, setFileTarget] = useState<RequirementHead | null>(null)
  const [fileError, setFileError] = useState<
    | 'not_formal'
    | 'already_applied'
    | 'no_chunks'
    | 'task_before_chunk'
    | { code: 'validation_error'; chunk: string | null }
    | null
  >(null)
  const handleFormalize = useCallback(async () => {
    if (!docId || formalizeBusy || isDemo || !formalizeTarget) return
    setFormalizeBusy(true)
    try {
      await formalizeRequirementDocument(docId, formalizeTarget)
      setFormalizeTarget(null)
      flash.success(t('docs.formalize.success'))
      await reloadReview()
    } catch (err) {
      flash.error(
        err instanceof ApiError ? err.summary : t('docs.formalize.failed'),
      )
    } finally {
      setFormalizeBusy(false)
    }
  }, [docId, formalizeTarget, formalizeBusy, isDemo, reloadReview, flash, t])

  const handleFileBreakdown = useCallback(async () => {
    if (!docId || fileBusy || isDemo || !fileTarget) return
    setFileBusy(true)
    setFileError(null)
    try {
      const res = await fileRequirementBreakdown(docId, fileTarget)
      setFileTarget(null)
      flash.success(t('docs.file.success', { n: res.data.length }))
      await docQuery.reload()
      navigate('/planning')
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
  }, [docId, fileTarget, fileBusy, isDemo, docQuery, flash, t, navigate])

  const currentRevisionId = doc?.latest_revision.id ?? ''
  const proposalReviewRevisionId = proposalsQuery.data?.meta.current_revision_id ?? ''
  const meta = proposalsQuery.data?.meta
  const reviewContext = useMemo(() => {
    if (!projection || !meta || proposalsQuery.error) return null
    const row = { document_id: docId, ...meta }
    return matchesDocument(projection, row) ? row : null
  }, [projection, docId, meta, proposalsQuery.error])
  const { access, fallback, restricted } = useResolutionAccess(isDemo || doc?.id !== docId ? null : projectionOf(doc), doc, reloadReview,
    restrictedDocumentAccess(docQuery.error) || restrictedDocumentAccess(proposalsQuery.error), dismissResolution)
  const counts = reviewContext && meta ? proposalCounts(meta) : null
  const liveProposals = useMemo(() => {
    if (!reviewContext || proposalReviewRevisionId !== currentRevisionId) return []
    return (proposalsQuery.data?.data ?? []).filter((p) => p.document_id === docId && p.base_revision_id === currentRevisionId)
  }, [docId, reviewContext, currentRevisionId, proposalReviewRevisionId, proposalsQuery.data])
  const proposalsByBlock = useMemo(() => proposalsAtBlocks(blocks, liveProposals), [blocks, liveProposals])
  const activeProposals = useMemo(() => new Set(liveProposals.map((p) => p.id)), [liveProposals])
  const isHistorical = useCallback((ann: Annotation) => !isDemo && discussionIsHistorical(ann, currentRevisionId, activeProposals),
    [activeProposals, currentRevisionId, isDemo])
  const actorIndex = useMemo(() => new Map((actorsQuery.data ?? []).map((actor) => [actor.id, actor])), [actorsQuery.data])
  const snapshotDiscussionQuery = useAsync(async (signal) =>
    linkedProposalDiscussion ? (await getProposal(docId, linkedProposalDiscussion, signal)).data : null,
    [docId, linkedProposalDiscussion],
  )
  useEffect(() => {
    const proposal = snapshotDiscussionQuery.data
    if (!linkedProposalDiscussion || proposal?.id !== linkedProposalDiscussion) return
    setDiscussionScope({ proposal })
    setShowAnnMarks(true)
  }, [linkedProposalDiscussion, snapshotDiscussionQuery.data])

  const revisions = useMemo(() => revisionsQuery.data ?? [], [revisionsQuery.data])
  const selectedRevisionSummary = useMemo(
    () =>
      selectedRevisionId
        ? revisions.find((revision) => revision.id === selectedRevisionId) ?? null
        : revisions[0] ?? null,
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
        ? await getRevision(docId, selectedRevisionSummary.id, signal).then(({ data }) => {
            if (data.id !== selectedRevisionSummary.id || data.document_id !== docId) throw new Error(t('docReview.missingRevision'))
            return data
          })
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
  const annotationCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const annotation of annotations) {
      if (annotation.block_id) counts.set(annotation.block_id, (counts.get(annotation.block_id) ?? 0) + 1)
    }
    return counts
  }, [annotations])
  const human = findHumanProfile(actorsQuery.data ?? [])
  const contextAnnIdSet = useMemo(() => new Set(contextAnnotationIds), [contextAnnotationIds])
  const pageChatResources: ComposerResourceRef[] = doc?.id === docId && !isDemo ? [
    {
      key: `document:${doc.id}`, type: 'document', id: doc.id, title: documentTitle(doc),
      href: `/documents/${encodeURIComponent(doc.id)}`, ref: { type: 'document', id: doc.id },
    },
    ...(reviewMode ? reviewTopicProposalIds.map((id): ComposerResourceRef => ({
      key: `proposal:${id}`, type: 'proposal', id,
      title: t('conv.ref.proposal'),
      href: `/documents/${encodeURIComponent(doc.id)}/proposals/${encodeURIComponent(id)}`,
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
    () => partitionAnnotations(annotations).unconfirmed.filter((ann) => !ann.proposal_id && !isHistorical(ann)),
    [annotations, isHistorical],
  )

  const marksByBlock = useMemo(() => {
    const map = new Map<string, TextMarkSpec[]>()

    if ((actionMenuOpen || composerOpen) && composeDrafts.length > 0) {
      for (const d of composeDrafts) {
        if (!d.selected_text?.trim() || (d.source !== undefined && !d.selection)) continue
        const list = map.get(d.block_id) ?? []
        list.push({
          needle: d.selected_text,
          sourceRange: d.selection && d.source !== undefined ? { source: d.source, ...d.selection } : undefined,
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
      sourceRange?: TextMarkSpec['sourceRange']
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
        const sourceRange = ann.selection ? { source: a.anchor_quote, ...ann.selection } : undefined
        const key = JSON.stringify([needle, sourceRange?.start, sourceRange?.end])
        const list = byNeedle.get(key) ?? []
        list.push({ id: ann.id, kind: ann.kind, tone, needle, sourceRange })
        byNeedle.set(key, list)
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
          sourceRange: winner.sourceRange,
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
    selectionTargetRef.current = null
    setQuoteReview(null)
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
    if (mode !== 'read' || readOnly || (quoteReview && quoteReview.revision !== currentRevisionId)) clearComposeSelection()
    if (mode === 'edit') {
      setFocusedAnnotationId(null)
      setHoveredAnnotationId(null)
    }
  }, [mode, readOnly, quoteReview, currentRevisionId, clearComposeSelection])

  useEffect(() => {
    if (mode !== 'read') return

    const onMouseUp = (event: MouseEvent) => {
      const root = articleRef.current
      if (!root) return
      const target = event.target as HTMLElement | null
      if (target?.closest?.('[data-ann-composer], [data-review-preview], [data-review-controls]')) return

      // Capture the range at release, before an async mark redraw can move its boundaries.
      const sel = window.getSelection()
      const selected = sel?.toString()
      const firstNode = sel?.anchorNode
      const lastNode = sel?.focusNode
      const start = sel?.anchorOffset
      const end = sel?.focusOffset
      requestAnimationFrame(() => {
        if (articleRef.current !== root || sel?.anchorNode !== firstNode || sel?.focusNode !== lastNode ||
            sel?.anchorOffset !== start || sel?.focusOffset !== end || sel?.toString() !== selected) return
        if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
          if (overlayOpenRef.current && !target?.closest?.('[data-ann-composer]')) {
            clearComposeSelection()
          }
          return
        }
        if (!root.contains(sel.anchorNode) || !root.contains(sel.focusNode)) {
          return
        }
        const range = sel.getRangeAt(0)
        if (Array.from(root.querySelectorAll('[data-review-preview]')).some((el) => range.intersectsNode(el))) return
        const sources = new Map(blocks.map(b => [b.id, b.content]))
        const drafts: BodyDraft[] = isDemo ? orderDrafts(anchorsFromSelection(root, sel), orderedBlockIds)
          : renderedQuoteSegments(range, Array.from(root.querySelectorAll<HTMLElement>('[data-block-content]')).flatMap(element => {
            const block_id = element.closest<HTMLElement>('[data-block-id]')?.dataset.blockId
            const source = block_id && sources.get(block_id)
            return block_id && source ? [{ block_id, source, element }] : []
          })).map(part => ({ ...part, source: sources.get(part.block_id), selected_text: part.selection?.quote ?? '' }))
        if (!drafts.length) return
        // Pin the read revision, not a writable block target. An unmapped DOM
        // range must survive as a draft so the user can reselect in the source.
        selectionTargetRef.current = { revision_id: currentRevisionId }
        // Copy keeps the visible selection; posts use the verified source range.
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
  }, [mode, isDemo, orderedBlockIds, blocks, currentRevisionId, clearComposeSelection])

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

  function bodyTarget(): AnnotationTarget | undefined {
    if (isDemo) return undefined
    const target = selectionTargetRef.current
    if (!target || !('revision_id' in target) || target.revision_id !== currentRevisionId || !target.selection) throw new Error(t('docReview.unlocatableSelection'))
    return target
  }

  function draftsAsAnchors(drafts: SelectionAnchorDraft[] = composeDraftsRef.current) {
    return drafts.map((d) => ({
      block_id: d.block_id,
      selected_text: d.selected_text || null,
      block_text: blocks.find((b) => b.id === d.block_id)?.content ?? null,
    }))
  }

  async function requireHumanActorId(): Promise<string | null> {
    if (!human?.enabled) {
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
    (ann: Annotation | null, { toggle = true, scroll = true } = {}) => {
      if (!ann) {
        clearFocusedAnnotation()
        return
      }
      if (toggle && focusedAnnotationIdRef.current === ann.id) {
        clearFocusedAnnotation()
        return
      }
      setActionMenuOpen(false)
      setComposerOpen(false)
      setComposeDrafts([])
      setFocusedAnnotationId(ann.id)
      if (ann.proposal_id || isHistorical(ann)) return

      const liveIds = ann.anchors.filter((a) => !a.stale).map((a) => a.block_id)
      if (scroll && liveIds.length > 0) {
        const el = articleRef.current?.querySelector(
          `[data-block-id="${CSS.escape(liveIds[0])}"]`,
        )
        el?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'center' })
      }
      if (liveIds[0]) setPreviewReset((old) => ({ id: liveIds[0], key: (old?.key ?? 0) + 1 }))
      requestAnimationFrame(() => {
        requestAnimationFrame(() => measureFocusToolbar(ann.id))
      })
    },
    [measureFocusToolbar, clearFocusedAnnotation, isHistorical],
  )

  useEffect(() => {
    if (!deepLinkAnnotationId) {
      handledAnnotationDeepLinkRef.current = null
      return
    }
    if (!linkedDocumentReady || (mode !== 'read' && mode !== 'history')) return
    const deepLinkKey = `${locationKey}:${docId}:${deepLinkAnnotationId}`
    if (handledAnnotationDeepLinkRef.current === deepLinkKey) return
    const annotation = annotationById.get(deepLinkAnnotationId)
    if (annotation?.document_id !== docId || (linkedRevisionId && annotation.revision_id !== linkedRevisionId)) return

    handledAnnotationDeepLinkRef.current = deepLinkKey
    if (chatPanel.current?.showList() !== false) setTopicPanelOpen(false)
    setShowAnnMarks(true)
    focusAnnotation(annotation, { toggle: false, scroll: false })
    if (annotation.revision_id && !annotation.proposal_id && isHistorical(annotation)) {
      setSelectedRevisionId(annotation.revision_id)
      setHistoryDisplay('snapshot')
      setMode('history')
    }

    setRevealDiscussion((old) => ({ id: annotation.id, key: (old?.key ?? 0) + 1 }))
    const blockId = !annotation.proposal_id && !isHistorical(annotation)
      ? annotation.anchors.find((anchor) => !anchor.stale)?.block_id : undefined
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
          container.scrollTo({ top: centeredTop, behavior: 'instant' })
        }
      }
      measureFrame = requestAnimationFrame(() => measureFocusToolbar(annotation.id))
    })
    return () => {
      cancelAnimationFrame(frame)
      cancelAnimationFrame(measureFrame)
    }
  }, [
    annotationById,
    deepLinkAnnotationId,
    linkedRevisionId,
    docId,
    focusAnnotation,
    isHistorical,
    linkedDocumentReady,
    locationKey,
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
      if (focused.revision_id && focused.block_id && !focused.proposal_id) {
        const selection = focused.selection && focused.selected_text
          ? { ...focused.selection, quote: focused.selected_text } : undefined
        selectionTargetRef.current = { revision_id: focused.revision_id, block_id: focused.block_id, selection }
      }
      rect = focusToolbarRect
      restoreFocusMenu = true
    } else if (drafts.length === 0) {
      return
    }

    if (!isDemo && !fromFocusedId) {
      const target = selectionTargetRef.current
      if (!target || !('revision_id' in target) || target.revision_id !== currentRevisionId) {
        flash.error(t('docReview.unlocatableSelection'))
        return
      }
      const parts = drafts.map(({ block_id, source, selection }) => ({ block_id, source: source ?? '', selection }))
      const direct = parts.length === 1 && revisionQuoteTargets(target.revision_id, parts)?.[0]
      if (!direct) {
        setQuoteReview({ revision: target.revision_id, action: kind, parts })
        setActionMenuOpen(false)
        window.getSelection()?.removeAllRanges()
        return
      }
      selectionTargetRef.current = direct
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
        target: bodyTarget(),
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
        target: bodyTarget(),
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

  async function handleDiscussionCreate(body: string, target?: AnnotationTarget) {
    try {
      const actorId = await requireHumanActorId()
      if (!actorId) throw new Error(t('conv.needActors'))
      const created = await createAnnotation(docId, {
        kind: 'comment', body, anchors: [], actor_id: actorId,
        target: isDemo ? undefined : target ?? {
          revision_id: currentRevisionId, block_id: discussionScope?.blockId ?? undefined,
        },
      })
      await reloadAnnotations()
      setFocusedAnnotationId(created.data.id)
      setRevealDiscussion((old) => ({ id: created.data.id, key: (old?.key ?? 0) + 1 }))
    } catch (err) {
      flash.error(err instanceof ApiError ? err.summary : err instanceof Error ? err.message : t('common.saveFailed'))
      if (err instanceof ApiError && err.code === 'proposal_expired') void reloadReview()
      throw err
    }
  }

  async function handleConfirm(ann: Annotation) {
    setBusyId(ann.id)
    try {
      // 直接确认批注，不关联发版 revision。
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

  function selectDiscussion(ann: Annotation | null, revealCard = false) {
    if (revealCard && ann) {
      setDiscussionScope(null)
      setProposalComposerOpen(false)
      setShowAnnMarks(true)
      setRevealDiscussion((old) => ({ id: ann.id, key: (old?.key ?? 0) + 1 }))
    } else {
      setRevealDiscussion(null)
    }
    focusAnnotation(ann, { toggle: !revealCard })
    if (!ann || ann.proposal_id) return
    const historical = ann.revision_id && isHistorical(ann)
    if (historical) {
      setSelectedRevisionId(ann.revision_id!)
      setHistoryDisplay('snapshot')
      if (!reviewMode) setMode('history')
    }
    if (reviewMode || (mode === 'history' && !historical)) {
      const params = new URLSearchParams({ annotation: ann.id })
      if (historical) params.set('revision', ann.revision_id!)
      navigate(`/documents/${encodeURIComponent(docId)}?${params}`, { state: listState })
    }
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

  if (docQuery.status === 'loading' && !doc) {
    return (
      <div className="flex min-h-0 w-full flex-1 items-center justify-center">
        {!isDemo && <WorkbenchLocation ancestors={[{ label: t('nav.documents'), to: listBack }]} current={docId} />}
        <Spinner />
      </div>
    )
  }

  if ((docQuery.error && mode !== 'edit') || !doc || doc.id !== docId) {
    return (
      <div className="mx-auto w-full max-w-[1360px] px-5 pt-7">
        {!isDemo && <WorkbenchLocation ancestors={[{ label: t('nav.documents'), to: listBack }]} current={docId} />}
        {access && <ResolutionNotice access={access} fresh={false} />}
        <Alert variant="error" title={t('common.loadFailed')}>
          {docQuery.error?.summary}
          <div className="mt-2 flex gap-2">
            <Link to={listBack} className="underline">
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
  const statusText = projection?.scope === 'native' ? t(nativeStatusKey(projection))
    : doc.status ? t(`docs.status.${doc.status}`) : t('pub.readOnly')
  const canReview = !isDemo && !!projection && (projection.publish_mode !== 'direct' || !!counts?.pending || !!counts?.proposals)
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

  const pagePath = `/documents/${encodeURIComponent(docId)}`
  const activePage = reviewMode ? 'review' : mode
  const pageNavClass = 'workbench-filter aria-[current=page]:shadow-[inset_2px_0_var(--accent)]'
  const ancestor = doc.requirement_id && typeof listBack === 'string'
    ? { label: t('docs.classification.requirement'), to: `/requirements/${encodeURIComponent(doc.requirement_id)}` }
    : { label: t('nav.documents'), to: listBack }

  function returnToRead() {
    if (!canLeave()) return
    setMode('read')
    dismissMobilePanel?.()
    if (reviewMode || linkedRevisionId || linkedEdit) navigate(pagePath, { state: listState })
  }

  function openAllDiscussions() {
    if (!canLeave()) return
    setDiscussionScope(null)
    setProposalComposerOpen(false)
    setShowAnnMarks(true)
    if (mode !== 'read') setMode('read')
    if (linkedRevisionId) navigate(pagePath, { state: listState })
    dismissMobilePanel?.()
  }

  function showDiscussions(blockId?: string | null, proposal?: DocumentProposal) {
    setDiscussionScope({ blockId, proposal })
    setShowAnnMarks(true)
    setProposalComposerOpen(!!proposal)
    setRevealDiscussion(null)
    clearFocusedAnnotation()
  }

  const scopedAnnotations = discussionScope?.proposal
    ? annotations.filter((ann) => ann.proposal_id === discussionScope.proposal?.id)
    : discussionScope?.blockId ? annotations.filter((ann) => ann.block_id === discussionScope.blockId) : annotations
  const selectedDiscussion = focusedAnnotationId ? annotationById.get(focusedAnnotationId) : undefined
  const revisionName = (id: string) => {
    const index = revisions.findIndex((rev) => rev.id === id)
    return index >= 0 ? `v${revisions.length - index}` : id.slice(0, 8)
  }
  const proposalAuthor = (id: string) => {
    const p = liveProposals.find((row) => row.id === id) ?? (discussionScope?.proposal?.id === id ? discussionScope.proposal : undefined)
    return p ? actorIndex.get(p.actor_id)?.name ?? p.actor_id.slice(0, 8) : id.slice(0, 8)
  }
  const discussionTools = <>
    {discussionScope && <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
      <span>{discussionScope.proposal ? t('docReview.discussChange') : t('docReview.thisBlock')}</span>
      <button type="button" className="min-h-8 text-primary underline" onClick={openAllDiscussions}>{t('docReview.allDiscussions')}</button>
    </div>}
    {selectedDiscussion?.selection && <SourceQuote annotation={selectedDiscussion} />}
    {selectedDiscussion?.proposal_id && <DiscussionSnapshot docId={docId} annotation={selectedDiscussion} />}
    {!readOnly && discussionScope?.proposal && !proposalComposerOpen && (
      <button type="button" className="min-h-8 text-sm text-primary underline" onClick={() => setProposalComposerOpen(true)}>
        {t('docReview.discussChange')}
      </button>
    )}
    {!readOnly && proposalComposerOpen && discussionScope?.proposal && (
      <ProposalDiscussionComposer key={discussionScope.proposal.id} proposal={discussionScope.proposal}
        onCreate={handleDiscussionCreate} onClose={() => setProposalComposerOpen(false)} />
    )}
  </>

  const isUnifiedRead = !isDemo && !reviewMode && mode === 'read' && !discussionScope?.proposal && Boolean(currentRevisionId)
  const isUnifiedHistorySnapshot =
    !isDemo &&
    !reviewMode &&
    mode === 'history' &&
    historyDisplay === 'snapshot' &&
    Boolean(selectedRevisionQuery.data && selectedRevisionQuery.data.id === selectedRevisionSummary?.id)
  async function handleUnifiedOpenChat(target: RevisionReaderChatTarget) {
    if (target.kind === 'annotation') {
      await handleNewConversation([
        { type: 'annotation', id: target.annotation.id, document_id: docId },
      ])
      return
    }
    const targetRevId = isUnifiedHistorySnapshot ? selectedRevisionQuery.data?.id : currentRevisionId
    if (!targetRevId) return
    const res = await createRevisionAnnotation(
      { documentId: docId, revisionId: targetRevId },
      target.anchor,
      target.text.trim() || t('ann.menu.chat'),
    )
    if (res.kind === 'ok') {
      await reloadAnnotations()
      await handleNewConversation(
        [{ type: 'annotation', id: res.data.id, document_id: docId }],
        { fresh: true },
      )
    }
  }
  const statusEndReferenceMenu =
    !isDemo && linkedDocumentReady ? (
      <ReferenceCopyMenu
        type="document"
        id={doc.id}
        className="workbench-status-action h-full rounded-none text-white hover:bg-black/20 hover:text-white"
      />
    ) : undefined

  const discussionRail = (
          <DocumentAnnotationRail id={annotationRailId} open={showAnnMarks} count={scopedAnnotations.length} onToggle={() => {
            if (showAnnMarks) {
              clearFocusedAnnotation()
              setHoveredAnnotationId(null)
            }
            setShowAnnMarks(!showAnnMarks)
          }}>
              <AnnotationSidebar
                presentation="rail"
                key={discussionScope?.proposal?.id ?? discussionScope?.blockId ?? 'all'}
                annotations={scopedAnnotations}
                error={annotationsQuery.error?.summary ?? null}
                isHistorical={isDemo ? undefined : isHistorical}
                describeThread={isDemo ? undefined : (ann) => ann.proposal_id
                  ? <>{t(isHistorical(ann) ? 'docReview.fixedDiscussion' : 'docReview.currentDiscussion')} · {proposalAuthor(ann.proposal_id)}{ann.side && ` · ${t(`docReview.${ann.side}`)}`}</>
                  : ann.revision_id ? t('docReview.bodyDiscussion', { version: revisionName(ann.revision_id) })
                    : t('docReview.legacyDiscussion')}
                composeLabel={discussionScope?.blockId ? t('docReview.addBlockNote', { version: revisionName(currentRevisionId) })
                  : isDemo ? undefined : t('docReview.addRevisionNote')}
                tools={discussionTools}
                loading={
                  annotationsQuery.status === 'loading' && !annotationsQuery.data
                }
                activeId={focusedAnnotationId}
                revealId={revealDiscussion?.id}
                revealKey={revealDiscussion ? `${locationKey}:${revealDiscussion.key}` : undefined}
                showCopyLinks={!isDemo && linkedDocumentReady}
                highlightedIds={contextAnnIdSet}
                onSelectAnnotation={selectDiscussion}
                onHoverAnnotation={(ann) =>
                  setHoveredAnnotationId(ann?.id ?? null)
                }
                onCreateDocLevel={readOnly || discussionScope?.proposal || mode !== 'read' ? undefined : handleDiscussionCreate}
                onConfirm={readOnly ? undefined : (annotation) => void handleConfirm(annotation)}
                onUnconfirm={readOnly ? undefined : setUnconfirmAnnotationTarget}
                onReply={readOnly ? undefined : handleReply}
                onOpenChat={(annotation) =>
                  handleNewConversation([
                    {
                      type: 'annotation',
                      id: annotation.id,
                      document_id: annotation.document_id,
                    },
                  ])
                }
                onDeleteReply={readOnly ? undefined : handleDeleteReply}
                onDelete={readOnly ? undefined : setDeleteAnnotationTarget}
                busyId={busyId}
                onRequestReview={discussionScope || mode !== 'read' ? undefined : () => { void handleNewConversation([], { shortcutLabel: '通读文档' }) }}
                className="h-full"
              />
          </DocumentAnnotationRail>
  )

  return (
    <div className="flex min-h-0 w-full flex-1 flex-col">
      <WorkbenchPanel>
        <div className="flex min-h-0 flex-col">
          <nav aria-labelledby={navigationTitleId} className="space-y-0.5 border-b border-border p-2">
            <h2 id={navigationTitleId} className="px-2.5 py-1 font-sans text-[13px] font-semibold text-heading">{t('docs.info.navigation')}</h2>
            <button type="button" aria-current={activePage === 'read' ? 'page' : undefined} className={pageNavClass} onClick={returnToRead}>
              {t('docReview.read')}
            </button>
            {!isDemo && !readOnly && (activePage === 'read' || activePage === 'edit') && (
              <button type="button" aria-current={activePage === 'edit' ? 'page' : undefined} className={pageNavClass}
                onClick={() => { setMode('edit'); dismissMobilePanel?.() }}>
                {t('docReview.edit')}
              </button>
            )}
            <button type="button" aria-controls={annotationRailId} aria-expanded={showAnnMarks}
              className="workbench-filter" onClick={openAllDiscussions}>
              <DocumentInfoCount label={t('ann.sidebar.title')} count={annotations.length} />
              <MessageSquare aria-hidden />
            </button>
            {revisions.length > 0 && (
              <button type="button" aria-current={activePage === 'history' ? 'page' : undefined}
                aria-label={t('docs.reader.revisions', { n: revisions.length })}
                className={pageNavClass}
                onClick={() => {
                  if (!canLeave()) return
                  setMode('history')
                  setHistoryDisplay('snapshot')
                  dismissMobilePanel?.()
                  if (reviewMode) navigate(pagePath, { state: listState })
                }}>
                <DocumentInfoCount label={t('docs.info.revisions')} count={revisions.length} />
              </button>
            )}
            {access?.canRead && <button type="button" className={pageNavClass}
              onClick={() => { dismissMobilePanel?.(); access.showHistory() }}>{t('resolve.history')}</button>}
            {canReview && (
              <button type="button" aria-current={reviewMode ? 'page' : undefined} className={pageNavClass}
                onClick={() => {
                  dismissMobilePanel?.()
                  if (!reviewMode && canLeave()) openProposalReview()
                }}>
                <DocumentInfoCount label={counts ? t('docs.info.changes') : t('docs.changes.unknown')} count={counts?.proposals} />
                {!!counts?.pending && <Badge variant="warning">{t('pub.pending', { n: counts.pending })}</Badge>}
              </button>
            )}
          </nav>
          <DocumentInfo key={docId} toggleRef={infoHeaderRef}>
            <div className="flex flex-wrap items-center gap-1.5 border-b border-border px-1.5 pb-2">
              {isDemo && <Badge variant="accent">{t('demo.ann.badge')}</Badge>}
              {requirementPrecondition(doc) && doc.status === 'draft' && !isDemo && !readOnly && activePage === 'read' ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button ref={draftTriggerRef} type="button" disabled={formalizeBusy}
                      className="inline-flex min-h-7 cursor-pointer items-center gap-1.5 rounded-sm border border-primary/15 bg-primary-soft px-2 font-semibold text-primary hover:border-primary/45 focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-wait">
                      {t('docs.status.draft')}<ChevronDown className="size-3.5" aria-hidden />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start">
                    <DropdownMenuItem onSelect={() => setFormalizeTarget(requirementPrecondition(doc))}>
                      <Stamp aria-hidden />{t('docs.formalize.action')}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : (
                <Badge variant={projection?.publish_mode === 'manual' ? 'accent' : 'muted'}>
                  {statusText}
                </Badge>
              )}
              {projection?.scope === 'native' ? <NativeDocumentControls key={access?.key ?? docId} access={access} doc={projection} reload={reloadReview}
                disabled={readOnly || activePage !== 'read' || docQuery.status !== 'success'} />
                : (isDemo || projection?.scope === 'requirement') && <DocumentClassification document={doc}
                  readOnly={isDemo || readOnly || activePage !== 'read' || docQuery.status !== 'success'} onUpdated={reloadReview} />}
              {projection && <p className="w-full text-xs text-muted-foreground [overflow-wrap:anywhere]">
                {t('pub.creator')}: {actorIndex.get(projection.creator_id ?? '')?.name ?? projection.creator_id ?? '—'}<br />
                {t('pub.updatedBy')}: {actorIndex.get(projection.last_updated_by_id ?? '')?.name ?? projection.last_updated_by_id ?? '—'}
              </p>}
              {archived && <Badge variant="muted">{t('docs.reader.archived')}</Badge>}
            </div>
            {!isDemo && projection &&
              <ResourceLabels kind="documents" id={doc.id} title={title} editable={!archived && activePage === 'read'} history={activePage === 'history'}
                recheckHost={async signal => {
                  const { data: current } = await getDocument(doc.id, signal)
                  return current?.id === doc.id && !current.archived_at
                }} />}
            <div className="py-1">
              {!isDemo && <BacklinksDialog documentId={docId} />}
              {unconfirmedCount > 0 && (
                <div className={DOCUMENT_INFO_ROW_CLASS_NAME}>
                  <DocumentInfoCount label={t('docs.info.unconfirmed')} count={unconfirmedCount} />
                </div>
              )}
              {!isDemo && doc.requirement_id && (
                <div className={DOCUMENT_INFO_ROW_CLASS_NAME}>
                  <DocumentRequirement document={doc} />
                </div>
              )}
              {!reviewMode && mode === 'read' && !isDemo && !readOnly && doc.status === 'formal' && requirementPrecondition(doc) && (
                <button type="button" disabled={fileBusy} aria-haspopup="dialog" title={t('docs.file.hint')}
                  className={DOCUMENT_INFO_ACTION_CLASS_NAME} onClick={() => setFileTarget(requirementPrecondition(doc))}>
                  <PackageCheck className="size-3.5 shrink-0" aria-hidden />
                  <DocumentInfoCount label={t('docs.file.action')} action />
                </button>
              )}
            </div>
          </DocumentInfo>
          {activePage === 'read' && (
            isUnifiedRead ? (
              <div ref={setOutlineTarget} className="empty:hidden" />
            ) : (
              <DocumentToc headings={tocHeadings} scrollContainerRef={docColumnRef} onJump={dismissMobilePanel} />
            )
          )}
        </div>
      </WorkbenchPanel>
      <WorkbenchLocation ancestors={isDemo ? [] : [
        ancestor,
        ...(reviewMode ? [{ label: title, to: pagePath, state: listState }] : []),
      ]} current={reviewMode ? t('proposal.review.title') : title} />
      {!isDemo && !isUnifiedRead && !isUnifiedHistorySnapshot && <WorkbenchStatus>
        {statusText} · {revisionName(mode === 'history' ? selectedRevisionId ?? selectedRevisionSummary?.id ?? '' : currentRevisionId)}
      </WorkbenchStatus>}
      {(!reviewMode || isDemo) && !isUnifiedRead && !isUnifiedHistorySnapshot && (
        <WorkbenchStatusEnd>
          {statusEndReferenceMenu}
          <ReaderSettings value={settings} onChange={updateSettings} />
        </WorkbenchStatusEnd>
      )}
      <div className="mx-auto flex min-h-0 w-full flex-1 flex-col">
      {access?.canRead && access.history && <ResolutionHistory access={access} />}
      {fallback && <div role="status" className="max-h-[40dvh] overflow-auto p-3">
        {fallback.map(row => <ResolutionRecord key={row.pending_id} row={row} />)}
        {t('resolve.refresh')} <Button onClick={reloadReview}>{t('resolve.retryRead')}</Button>
      </div>}
      {access && <ResolutionNotice access={access} fresh={!!counts && docQuery.status === 'success' && proposalsQuery.status === 'success'} />}
      {reviewMode && !isDemo ? (
        <div className="flex min-h-0 flex-1 flex-col xl:flex-row">
          <DocumentReviewPanel access={access} docId={docId}
            proposals={liveProposals} base={proposalReviewRevisionId}
            visibleRevision={currentRevisionId} loading={proposalsQuery.status === 'loading' || docQuery.status === 'loading'}
            error={proposalsQuery.error?.summary ?? docQuery.error?.summary ?? null}
            context={reviewContext} counts={counts} generation={proposalsQuery.data} annotations={annotationsQuery.status === 'success' ? annotations : []}
            archived={readOnly} actors={actorIndex} blocks={blocks.filter(b => b.id !== titleBlockId)} initialProposalId={reviewProposalId}
            onCommit={reloadReview} onRefresh={reloadReview} onSelectionChange={setReviewTopicProposalIds}
            onDiscuss={(proposal) => showDiscussions(undefined, proposal)} />
          {discussionRail}
        </div>
      ) : (
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="empty:hidden">
      {linkedDocumentReady && mode === 'read' && (
        (deepLinkBlockId && !orderedBlockIds.includes(deepLinkBlockId)) ||
        (deepLinkAnnotationId && (annotationsQuery.error ||
          (annotationsQuery.status === 'success' && annotationById.get(deepLinkAnnotationId)?.document_id !== docId)))
      ) ? (
        <Alert variant="warning" className="m-3">
          {t(deepLinkBlockId ? 'reference.target.blockUnavailable' : 'reference.target.annotationUnavailable')}
        </Alert>
      ) : null}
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

      {mode === 'edit' && !isDemo ? (
        <DocumentContentEditor restrictedAccess={restricted} access={access} key={locationKey} leaveGuard={editorGuard} docId={docId} refreshDocument={reloadReview} document={projection} refreshing={docQuery.status === 'loading'}
          onClose={() => { editorGuard.current = null; setMode('read'); if (linkedEdit) navigate(pagePath, { replace: true, state: listState }) }}
          onSaved={async (result, resolved) => {
            if (resolved && result.outcome === 'working_copy_saved' && result.pending_resolutions?.length) {
              access?.report({ kind: 'success', rows: result.pending_resolutions })
              flash.success(t('resolve.saved_by_author'))
            } else flash.success(result.outcome === 'unchanged' ? t('pub.unchanged') : result.outcome === 'published'
              ? t('docReview.draftSaved') + ' · ' + result.revision.id
              : result.working_copy.id ? t('docReview.copySaved') + ' · v' + result.working_copy.version : t('pub.cleared'))
            await reloadReview()
          }} />
      ) : mode === 'history' ? (
        <div className="flex min-h-0 flex-1 flex-col xl:flex-row">
        <section
          aria-label={t('docs.reader.historyRegion')}
          className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)_minmax(0,2fr)] overflow-hidden bg-card lg:grid-cols-[minmax(11rem,19rem)_minmax(0,1fr)] lg:grid-rows-1"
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
                              {revision.change_summary ? <MarkdownSummary text={revision.change_summary} /> : t('docs.history.noSummary')}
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
                  className={cn(
                    'min-h-0 flex-1 bg-background outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary',
                    isUnifiedHistorySnapshot ? 'flex flex-col overflow-hidden' : 'overflow-y-auto',
                  )}
                >
                  {selectedRevisionId && revisionsQuery.status === 'success' && !selectedRevisionSummary ? (
                    <Alert variant="warning">{t('docReview.missingRevision')}</Alert>
                  ) : selectedRevisionQuery.status === 'loading' &&
                  selectedRevisionQuery.data?.id !== selectedRevisionSummary?.id ? (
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
                  ) : selectedRevisionQuery.data && selectedRevisionQuery.data.id === selectedRevisionSummary?.id ? (
                    isUnifiedHistorySnapshot ? (
                      <ConnectedRevisionReader
                        key={`${docId}:${selectedRevisionQuery.data.id}`}
                        revisionRef={{ documentId: docId, revisionId: selectedRevisionQuery.data.id }}
                        blocks={selectedRevisionBlocks}
                        title={selectedRevisionQuery.data.title || t('pub.untitled')}
                        enableReferenceResolution={true}
                        readOnly={readOnly}
                        readOnlyReason={archived ? t('docs.reader.archived') : null}
                        initialAnnotationId={linkedRevisionId === selectedRevisionQuery.data.id ? deepLinkAnnotationId : undefined}
                        showCopyLinks={linkedDocumentReady}
                        railOpen={showAnnMarks}
                        onRailOpenChange={setShowAnnMarks}
                        onAccessLost={() => void reloadReview()}
                        onMutation={() => void reloadAnnotations()}
                        onOpenChat={handleUnifiedOpenChat}
                        statusLabel={`${statusText} · ${revisionName(selectedRevisionQuery.data.id)}`}
                        statusEndExtra={statusEndReferenceMenu}
                        emptyBody={<EmptyState title={t('doc.empty.title')} description={t('doc.empty.desc')} />}
                        bannerSlot={
                          <>
                            {linkedRevisionId === selectedRevisionQuery.data.id && linkedBlock && !selectedRevisionBlocks.some(b => b.id === linkedBlock) &&
                              <Alert variant="warning" className="mb-3">{t('reference.target.blockUnavailable')}</Alert>}
                          </>
                        }
                        renderBlockOverlay={(block, children) => (
                          <>
                            {linkedRevisionId === selectedRevisionQuery.data?.id && block.id === linkedBlock &&
                              <RevisionLocation revision={linkedRevisionId} block={{ ...block, position: block.position ?? 0 }} />}
                            {children}
                          </>
                        )}
                      />
                    ) : (
                    <ReferenceResolutionProvider sources={selectedRevisionBlocks}>
                      <article
                        className={cn(
                          DOCUMENT_READER_SURFACE_CLASS_NAME,
                          'min-h-full',
                        )}
                        style={readerStyle}
                      >
                        {linkedRevisionId === selectedRevisionQuery.data.id && linkedBlock && !selectedRevisionBlocks.some(b => b.id === linkedBlock) &&
                          <Alert variant="warning">{t('reference.target.blockUnavailable')}</Alert>}
                        {linkedRevisionId === selectedRevisionQuery.data.id && deepLinkAnnotationId && annotationsQuery.status !== 'loading' &&
                          (annotationsQuery.error || annotationById.get(deepLinkAnnotationId)?.revision_id !== linkedRevisionId) &&
                          <Alert variant="warning">{t('reference.target.annotationUnavailable')}</Alert>}
                        {!selectedRevisionQuery.data.blocks.some(b => 'role' in b && b.role === 'title') &&
                          <h2 className="mb-9 font-serif text-[1.75rem] font-bold text-heading">
                            {selectedRevisionQuery.data.title || t('pub.untitled')}
                          </h2>}
                        {selectedRevisionBlocks.length > 0 ? (
                          selectedRevisionBlocks.map((block) => (
                            <div key={block.id} data-block-id={block.id} ref={(el) => {
                              if (el && selectedDiscussion?.revision_id === selectedRevisionQuery.data?.id &&
                                  selectedDiscussion?.block_id === block.id) {
                                const target = el.querySelector('mark[data-ann-mark]') ?? el
                                target.scrollIntoView({ block: 'center' })
                              }
                            }}>
                              {linkedRevisionId === selectedRevisionQuery.data?.id && block.id === linkedBlock &&
                                <RevisionLocation revision={linkedRevisionId} block={block} />}
                              <TextHighlight marks={selectedDiscussion?.revision_id === selectedRevisionQuery.data?.id &&
                                selectedDiscussion?.block_id === block.id && selectedDiscussion.selected_text ? [{
                                  needle: selectedDiscussion.selected_text, annotationId: selectedDiscussion.id,
                                  sourceRange: selectedDiscussion.selection ? { source: block.content, ...selectedDiscussion.selection } : undefined,
                                  className: annotationMarkClass('comment', 'focus'),
                                }] : []} contentKey={`${selectedRevisionQuery.data?.id}:${block.id}:${selectedDiscussion?.id}`}>
                                {selectedRevisionQuery.data?.blocks.some(b => 'role' in b && b.role === 'title' && 'block_id' in b && b.block_id === block.id)
                                  ? <h2 className="mb-9 font-serif text-[1.75rem] font-bold text-heading">{block.content || t('pub.untitled')}</h2>
                                  : <BlockView block={block} />}
                              </TextHighlight>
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
                    )
                  ) : null}
                </div>
              </div>
            </>
          )}
        </section>
        {!isUnifiedHistorySnapshot && discussionRail}
        </div>
      ) : isUnifiedRead ? (
        <ConnectedRevisionReader
          key={`${docId}:${currentRevisionId}`}
          revisionRef={{ documentId: docId, revisionId: currentRevisionId }}
          blocks={blocks}
          title={title}
          enableReferenceResolution={true}
          readOnly={readOnly}
          readOnlyReason={archived ? t('docs.reader.archived') : null}
          initialAnnotationId={deepLinkAnnotationId}
          outlineTarget={outlineTarget}
          onOutlineJump={dismissMobilePanel}
          showCopyLinks={linkedDocumentReady}
          railOpen={showAnnMarks}
          onRailOpenChange={setShowAnnMarks}
          onAccessLost={() => void reloadReview()}
          onMutation={() => void reloadAnnotations()}
          onOpenChat={handleUnifiedOpenChat}
          statusLabel={`${statusText} · ${revisionName(currentRevisionId)}`}
          statusEndExtra={statusEndReferenceMenu}
          composeLabel={t('docReview.addRevisionNote')}
          emptyBody={liveProposals.length === 0 ? <EmptyState title={t('doc.empty.title')} description={t('doc.empty.desc')} /> : undefined}
          bannerSlot={
            <>
              {proposalsQuery.error && canReview && (
                <Alert variant="warning" className="mb-3">
                  {proposalsQuery.error.summary}{' '}
                  <button type="button" className="underline" onClick={() => void reloadReview()}>{t('docReview.refresh')}</button>
                </Alert>
              )}
              {linkedProposalDiscussion && snapshotDiscussionQuery.error && (
                <Alert variant="warning" className="mb-3">
                  {snapshotDiscussionQuery.error.code === 'proposal_expired' ? t('docReview.expiredLink') : snapshotDiscussionQuery.error.summary}
                </Alert>
              )}
              {(proposalsByBlock.get(null)?.length ?? 0) > 0 && (
                <BlockReviewPreview
                  proposals={proposalsByBlock.get(null) ?? []}
                  actors={actorIndex}
                  blocks={blocks}
                  version={revisionName(currentRevisionId)}
                  onDiscuss={(proposal) => showDiscussions(undefined, proposal)}
                />
              )}
            </>
          }
          renderBlockOverlay={(block, children) => {
            const blockProposals = proposalsByBlock.get(block.id) ?? []
            const discussionCount = annotationCounts.get(block.id) ?? 0
            return (
              <div
                className={cn(
                  'relative',
                  deepLinkBlockId === block.id && 'rounded-sm bg-primary-soft/30 ring-2 ring-primary/35 ring-inset',
                )}
              >
                {linkedDocumentReady ? (
                  <ReferenceCopyMenu
                    type="block"
                    id={block.id}
                    className="absolute top-0 -right-6 z-10 size-6 text-muted-foreground sm:-right-7 [@media(hover:hover)]:opacity-0 group-hover/block:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100"
                  />
                ) : null}
                <BlockReviewPreview
                  key={previewReset?.id === block.id ? previewReset.key : 0}
                  proposals={blockProposals}
                  actors={actorIndex}
                  blocks={blocks}
                  headingIds={headingIdsByBlock.get(block.id)}
                  version={revisionName(currentRevisionId)}
                  discussionCount={discussionCount}
                  onDiscuss={(proposal) => showDiscussions(block.id, proposal)}
                >
                  {children}
                </BlockReviewPreview>
              </div>
            )
          }}
        />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col xl:flex-row">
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
              className={cn(DOCUMENT_READER_SURFACE_CLASS_NAME, 'mx-auto max-w-[760px] px-6 py-6 sm:px-10 xl:py-9')}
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
              if (!isDemo) {
                setDiscussionScope(null)
                setProposalComposerOpen(false)
                setShowAnnMarks(true)
                setRevealDiscussion((old) => ({ id: ann.id, key: (old?.key ?? 0) + 1 }))
              }
              focusAnnotation(ann)
              document
                .getElementById(`annotation-${ann.id}`)
                ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
            }}
          >
            {proposalsQuery.error && canReview && <Alert variant="warning">
              {proposalsQuery.error.summary}{' '}
              <button type="button" className="underline" onClick={() => void reloadReview()}>{t('docReview.refresh')}</button>
            </Alert>}
            {linkedProposalDiscussion && snapshotDiscussionQuery.error && <Alert variant="warning">
              {snapshotDiscussionQuery.error.code === 'proposal_expired' ? t('docReview.expiredLink') : snapshotDiscussionQuery.error.summary}
            </Alert>}
            {!isDemo && !titleBlockId && <h1 className="mb-5 font-serif text-[1.85rem] font-medium text-heading">{title}</h1>}
            {(proposalsByBlock.get(null)?.length ?? 0) > 0 && <BlockReviewPreview proposals={proposalsByBlock.get(null) ?? []}
              actors={actorIndex} blocks={blocks} version={revisionName(currentRevisionId)}
              onDiscuss={(proposal) => showDiscussions(undefined, proposal)} />}
            {!hasContent && liveProposals.length === 0 && (
              <EmptyState title={t('doc.empty.title')} description={t('doc.empty.desc')} />
            )}
            {blocks.map((block) => {
              const marks = marksByBlock.get(block.id) ?? []
              const blockProposals = proposalsByBlock.get(block.id) ?? []
              const discussionCount = isDemo ? 0 : annotationCounts.get(block.id) ?? 0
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
                  tabIndex={deepLinkBlockId === block.id ? -1 : undefined}
                  aria-current={deepLinkBlockId === block.id ? 'location' : undefined}
                  className={cn(
                    'group/block doc-ann-block relative rounded-sm',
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
                  {!isDemo && linkedDocumentReady && (
                    <ReferenceCopyMenu type="block" id={block.id}
                      className="absolute top-0 -right-6 z-10 size-6 text-muted-foreground sm:-right-7 [@media(hover:hover)]:opacity-0 group-hover/block:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100" />
                  )}
                  <BlockReviewPreview key={previewReset?.id === block.id ? previewReset.key : 0}
                    proposals={blockProposals} actors={actorIndex} blocks={blocks}
                    headingIds={headingIdsByBlock.get(block.id)}
                    version={revisionName(currentRevisionId)} discussionCount={discussionCount}
                    onDiscuss={(proposal) => showDiscussions(block.id, proposal)}>
                  <TextHighlight
                    marks={marks}
                    contentKey={`${block.id}:${block.content}:${marks.map((m) => `${m.annotationId}:${m.className}`).join('|')}`}
                  >
                    {block.id === titleBlockId
                      ? <h1 className="mb-5 font-serif text-[1.85rem] font-medium text-heading">{block.content || t('pub.untitled')}</h1>
                      : <BlockView block={block} headingIds={headingIdsByBlock.get(block.id)} />}
                  </TextHighlight>
                  </BlockReviewPreview>
                </div>
              )
            })}
            </article>
            </ReferenceResolutionProvider>
          </div>

          {discussionRail}
        </div>
      )}
        </div>
      </div>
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
            selectDiscussion(annotationById.get(id) ?? null, true)
          }}
        />
      </ConversationDock>

      <SelectionActionMenu
        visible={!readOnly && (
          (actionMenuOpen && composeDrafts.length > 0 && !composerOpen) ||
          // 菜单的批注动作会「复用同一锚点新建同级批注」，只在能指到具体文字
          // 时才成立。整段锚定的批注造出来的还是整段锚定，正文里分不出是哪
          // 条；删除侧栏卡片上本来就有，所以这种情况整个菜单不出。
          (Boolean(focusedAnnotationId) &&
            visibleAnnotations.some((ann) => ann.id === focusedAnnotationId) &&
            hasLocatableSelection(annotationById.get(focusedAnnotationId!)) &&
            !actionMenuOpen &&
            !composerOpen)
        )}
        anchorRect={
          actionMenuOpen || composerOpen ? selectionRect : focusToolbarRect
        }
        busy={
          menuBusy ||
          (Boolean(focusedAnnotationId) && busyId === focusedAnnotationId)
        }
        authorLoading={actorsQuery.status === 'loading' && !human}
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

      {quoteReview && !readOnly && quoteReview.revision === currentRevisionId && <QuoteReview request={quoteReview}
        onClose={clearComposeSelection}
        onCreate={async (body, target) => {
          const actorId = await requireHumanActorId()
          if (!actorId) throw new Error(t('conv.needActors'))
          const { data } = await createAnnotation(docId, { actor_id: actorId, body, target, anchors: [],
            kind: quoteReview.action === 'chat' ? 'comment' : quoteReview.action })
          await reloadAnnotations()
          return data.id
        }}
        onComplete={ids => {
          clearComposeSelection()
          if (quoteReview.action === 'chat') {
            void handleNewConversation(ids.map(id => ({ type: 'annotation', id, document_id: docId })), { fresh: true })
          } else {
            setShowAnnMarks(true)
            setFocusedAnnotationId(ids[0])
            setRevealDiscussion(old => ({ id: ids[0], key: (old?.key ?? 0) + 1 }))
          }
        }} />}
      <SelectionComposer
        visible={!readOnly && composerOpen}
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
        open={fileTarget !== null && !readOnly && doc.status === 'formal'}
        title={t('docs.file.confirmTitle')}
        confirmLabel={t('docs.file.confirmAction')}
        danger={false}
        loading={fileBusy}
        onCancel={() => {
          if (!fileBusy) setFileTarget(null)
        }}
        onConfirm={() => void handleFileBreakdown()}
      >
        {t('docs.file.confirmBody')}
        <span className="block break-all">{title} · {fileTarget?.base_revision_id}</span>
      </ConfirmDialog>

      <ConfirmDialog
        open={formalizeTarget !== null && !readOnly && doc.status === 'draft'}
        title={t('docs.formalize.confirmTitle')}
        confirmLabel={t('docs.formalize.confirmAction')}
        danger={false}
        loading={formalizeBusy}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          const target = draftTriggerRef.current ?? infoHeaderRef.current
          target?.focus()
        }}
        onCancel={() => {
          if (!formalizeBusy) setFormalizeTarget(null)
        }}
        onConfirm={() => void handleFormalize()}
      >
        {t('docs.formalize.confirmBody')}
        <span className="block break-all">{title} · {formalizeTarget?.base_revision_id}</span>
      </ConfirmDialog>

      </div>
    </div>
  )
}
