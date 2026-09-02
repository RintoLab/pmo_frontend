import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  Folder,
  GitCommitHorizontal,
  GitCompareArrows,
  Highlighter,
  MessagesSquare,
} from 'lucide-react'
import {
  confirmAnnotation,
  createAnnotation,
  deleteAnnotation,
  deleteAnnotationReply,
  getAnnotation,
  listAnnotations,
  replyAnnotation,
  requestAnnotationReply,
  unconfirmAnnotation,
} from '@/api/annotations'
import { listActors } from '@/api/actors'
import { listAiModels } from '@/api/aiModels'
import { ConversationChannelClient } from '@/api/conversationChannel'
import {
  createConversation,
  getConversation,
  listAnnotationConversations,
  listCompletedTurnMessages,
  listConversations,
  listMessages,
  updateConversation,
} from '@/api/conversations'
import {
  decomposeDocument,
  fileBreakdownDocument,
  formalizeDocument,
  getDecomposition,
  getDocument,
  getRevision,
  listRevisions,
} from '@/api/documents'
import { DocumentChannelClient, type DocumentReviewEvent } from '@/api/documentChannel'
import { ApiError } from '@/api/errors'
import {
  commitDocument,
  decideProposal,
  getProposal,
  listContentions,
  listProposals,
  rebaseProposal,
} from '@/api/proposals'
import { isDemoAnnotationDoc } from '@/api/mock/documents'
import { lookupJob } from '@/api/jobs'
import { requestReview } from '@/api/reviews'
import { listProjects } from '@/api/projects'
import {
  AnnotationSidebar,
  type SidebarView,
} from '@/components/docs/AnnotationSidebar'
import { DocumentActionsMenu } from '@/components/docs/DecompositionPanel'
import { WorkingSetReviewButton } from '@/components/docs/WorkingSetReviewDialog'
import { FloatingConversationWindow } from '@/components/chat/FloatingConversationWindow'
import {
  ConversationDetail,
  ConversationList,
  ConversationPanelExpandButton,
  TabBadge,
} from '@/components/docs/ConversationPanel'
import type { TopicResourceRef } from '@/components/docs/conversationPanelTypes'
import { BlockView } from '@/components/docs/BlockView'
import { BacklinksDialog } from '@/components/docs/BacklinksDialog'
import { DiffView } from '@/components/docs/DiffView'
import { ReferenceResolutionProvider } from '@/components/docs/ReferenceResolution'
import { DocumentToc } from '@/components/docs/DocumentToc'
import { ReaderSettings } from '@/components/docs/ReaderSettings'
import {
  ProposalReviewDialog,
  type ProposalCommitDraft,
} from '@/components/docs/ProposalReviewDialog'
import { SelectionActionMenu } from '@/components/docs/SelectionActionMenu'
import { SelectionComposer } from '@/components/docs/SelectionComposer'
import { TextHighlight } from '@/components/docs/TextHighlight'
import { PageHeader } from '@/components/PageHeader'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { useFlash } from '@/components/ui/flashContext'
import { Spinner } from '@/components/ui/spinner'
import { EmptyState } from '@/components/ui/empty-state'
import { useAiModelSelection } from '@/hooks/useAiModelSelection'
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
import {
  chatConversationInput,
  conversationAiModelSelection,
  type AiModelSelection,
} from '@/lib/aiModelSelection'
import {
  annotationIdsFromMessages,
  annotationIdsFromRefInputs,
  buildConvAnnotationMap,
  conversationTitle,
  finalizeStreamingTurns,
  latestMessagePosition,
  mergeAnnotationIdMaps,
  mergeRuntimeErrorTurns,
  mergeTurnsFromHistoryDelta,
  messageRefsFromInputs,
  messagesToTurns,
  missingRefsFromDetails,
  patchTrailingAiTurn,
  resourceRefsFromTurns,
  resolveActors,
  toListItem,
  uniqueIds,
  uniqueRefInputs,
  withDocumentRef,
} from '@/lib/conversations'
import { getFontOption } from '@/lib/docFonts'
import { computeDocDiff } from '@/lib/docDiff'
import { conversationWaitingCount } from '@/lib/conversations'
import { formatDateTime } from '@/lib/format'
import { inlineRefToken } from '@/lib/inlineRefs'
import {
  documentTocHeadings,
  tocHeadingIdsByBlock,
} from '@/lib/documentToc'
import { parseMessagesPayload } from '@/lib/piChatMessages'
import {
  clearCachedReviewJob,
  getCachedReviewJob,
  setCachedReviewJob,
} from '@/lib/reviewJobCache'
import { cn } from '@/lib/utils'
import type {
  Conversation,
  ConversationListItem,
  ConversationTurn,
  MessageRefInput,
} from '@/types/conversations'
import type {
  Annotation,
  AnnotationKind,
  BlockProposal,
  Decomposition,
  ProposalScope,
} from '@/types/docs'
import type { PiAnswerPayload, PiEventFrame, PiUiRequest } from '@/types/piSession'
import {
  applyAssistantMessageEvent,
  extractTextContent,
  extractThinkingContent,
  getAssistantMessageEvent,
  mergeThinkingSegments,
  preferNonEmpty,
  type PiAgentMessage,
} from '@/types/piSession'
import {
  documentBlocks,
  documentTitle,
  isDocumentArchived,
  revisionBlocks,
} from '@/types/docs'

type Mode = 'read' | 'history'
type HistoryDisplay = 'snapshot' | 'diff'

/**
 * 一次通读的终态。频道事件带 count；补查 GET /jobs/{id} 拼出来的没有，
 * 用 null 表示「条数未知，按差集算」。
 */
type ReviewOutcome = Omit<DocumentReviewEvent, 'count'> & {
  count: number | null
}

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

function detailStrings(details: unknown, key: string): string[] {
  if (!details || typeof details !== 'object' || Array.isArray(details)) return []
  const value = (details as Record<string, unknown>)[key]
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
    ? value
    : []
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
  const reviewBlockId = reviewMode ? searchParams.get('block') : null
  const reviewScopeParam = reviewMode ? searchParams.get('scope') : null
  const reviewScope =
    reviewScopeParam === 'document' || reviewScopeParam === 'title'
      ? reviewScopeParam
      : null

  function openProposalReview(target?: {
    blockId?: string | null
    scope?: Exclude<ProposalScope, 'block'> | null
  }) {
    const params = new URLSearchParams()
    if (target?.blockId) params.set('block', target.blockId)
    if (target?.scope) params.set('scope', target.scope)
    const query = params.size > 0 ? `?${params.toString()}` : ''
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
  const reloadConversations = conversationsQuery.reload
  const actorsQuery = useAsync(
    async (signal) => (await listActors(signal)).data,
    [],
  )
  const aiModelsQuery = useAsync(
    async (signal) => (await listAiModels(signal)).data,
    [],
  )
  const aiModelCatalog = useMemo(() => aiModelsQuery.data ?? [], [aiModelsQuery.data])
  const { selection: aiSelection, setSelection: setAiSelection } =
    useAiModelSelection(aiModelCatalog)
  const proposalsQuery = useAsync(
    async (signal) =>
      isDemo
        ? []
        : (await listProposals(docId, { status: 'live' }, signal)).data,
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
      isDemo
        ? { blocks: [], documentScopes: [] }
        : await listContentions(docId, signal),
    [docId, isDemo],
  )
  const reloadContentions = contentionsQuery.reload

  // Proposal creation has no document-channel event. Returning to this page is
  // therefore an explicit refresh boundary, alongside turn_end below.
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
  const reloadConvLinks = convLinksQuery.reload

  const { settings, updateSettings } = useDocReaderSettings()
  const [mode, setMode] = useState<Mode>('read')
  const [selectedRevisionId, setSelectedRevisionId] = useState<string | null>(null)
  const [historyDisplay, setHistoryDisplay] = useState<HistoryDisplay>('snapshot')

  const [composeDrafts, setComposeDrafts] = useState<SelectionAnchorDraft[]>([])
  const [focusedAnnotationId, setFocusedAnnotationId] = useState<string | null>(null)
  const [contextAnnotationIds, setContextAnnotationIds] = useState<string[]>([])
  const [hoveredAnnotationId, setHoveredAnnotationId] = useState<string | null>(null)
  const [sidebarView, setSidebarView] = useState<SidebarView>('annotations')
  const [topicPanelOpen, setTopicPanelOpen] = useState(false)
  const [topicPanelExpanded, setTopicPanelExpanded] = useState(false)
  const [draftConversation, setDraftConversation] =
    useState<ConversationListItem | null>(null)
  const [activeConvId, setActiveConvId] = useState<string | null>(null)
  const [activeConvMeta, setActiveConvMeta] = useState<Conversation | null>(null)
  const [activeTurns, setActiveTurns] = useState<ConversationTurn[]>([])
  const [pendingUi, setPendingUi] = useState<PiUiRequest[]>([])
  const [connectingConv, setConnectingConv] = useState(false)
  const [streamingConv, setStreamingConv] = useState(false)
  const [channelError, setChannelError] = useState<string | null>(null)
  /** 首条消息待发送的 refs（选批注开话题后预填，成功发送后清空） */
  const [pendingTopicRefs, setPendingTopicRefs] = useState<MessageRefInput[]>([])
  /** 从定向动作进入话题时预填、允许用户发送前审阅和修改的 prompt。 */
  const [pendingTopicPrompt, setPendingTopicPrompt] = useState('')
  /** 本页会话内学到的 conv → annotation_ids（打开话题 / 本地新建） */
  const [localAnnIdsByConv, setLocalAnnIdsByConv] = useState<Record<string, string[]>>(
    () => ({}),
  )
  /** 从某条批注跳进话题：详情返回时回到该批注 */
  const [entryAnnotationId, setEntryAnnotationId] = useState<string | null>(null)
  /** 从话题跳进批注：批注侧栏显示「返回话题」 */
  const [returnConversationId, setReturnConversationId] = useState<string | null>(null)
  const [missingRefsPrompt, setMissingRefsPrompt] = useState<null | {
    message: string
    refs: MessageRefInput[]
    missing: unknown[]
  }>(null)
  const [skipRefsSending, setSkipRefsSending] = useState(false)
  const channelRef = useRef<ConversationChannelClient | null>(null)
  /** 首条消息发送失败时保留已创建的话题，重试不再重复创建。 */
  const draftCreatedRef = useRef<Conversation | null>(null)
  const streamingTurnIdRef = useRef<string | null>(null)
  /** 当前打开话题里，最近一次非空 thinking（不按 id，避免 REST 换 id / 轮次错位） */
  const lastHotThinkingRef = useRef<string>('')
  /**
   * 同 turn 内已完成的 assistant 段 thinking。
   * 一轮里可能有多条 assistant（tool 前后），UI 合成一个气泡，thinking 用这个分段拼。
   */
  const committedThinkingRef = useRef<string>('')
  /** 下一段 thinking_delta 前是否需要插入分段分隔 */
  const thinkingSegmentSepRef = useRef(false)
  const lastMessagePositionRef = useRef(-1)
  const activeConvIdRef = useRef<string | null>(null)
  activeConvIdRef.current = activeConvId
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
  const [annotationReplyJobs, setAnnotationReplyJobs] = useState<
    Record<string, number>
  >({})
  const annotationReplyJobsRef = useRef<Record<string, number>>({})
  annotationReplyJobsRef.current = annotationReplyJobs
  const settledAnnotationReplyJobsRef = useRef<Set<number>>(new Set())
  const [annotationReplyErrors, setAnnotationReplyErrors] = useState<
    Record<string, { message: string; settingsLink?: boolean } | undefined>
  >({})
  const [menuBusy, setMenuBusy] = useState(false)
  const [focusToolbarRect, setFocusToolbarRect] = useState<DOMRect | null>(null)
  // ---- 整体评审（让 AI 通读） -----------------------------------------------
  const [reviewStarting, setReviewStarting] = useState(false)
  const [reviewPending, setReviewPending] = useState(false)
  const reviewJobIdRef = useRef<number | null>(null)
  /** 已处理过终态的评审 job；实测服务端会把同一事件推两遍，按 job_id 去重 */
  const settledReviewJobsRef = useRef<Set<number>>(new Set())
  /** 「本次评审的 N 条」临时分组：进页内内存，切文档即清 */
  const [reviewBatchIds, setReviewBatchIds] = useState<Set<string> | null>(null)
  const annotationsBeforeReviewRef = useRef<Set<string>>(new Set())
  const articleRef = useRef<HTMLElement | null>(null)
  /** 文档列：独立滚动容器，侧栏不跟着滚 */
  const docColumnRef = useRef<HTMLDivElement | null>(null)
  const focusedAnnotationIdRef = useRef<string | null>(null)
  const handledAnnotationDeepLinkRef = useRef<string | null>(null)
  focusedAnnotationIdRef.current = focusedAnnotationId
  const composeDraftsRef = useRef<SelectionAnchorDraft[]>([])
  composeDraftsRef.current = composeDrafts
  const selectionActionLockRef = useRef(false)
  const annotationReplyingIds = useMemo(
    () => new Set(Object.keys(annotationReplyJobs)),
    [annotationReplyJobs],
  )

  useEffect(() => {
    annotationReplyJobsRef.current = {}
    settledAnnotationReplyJobsRef.current = new Set()
    setAnnotationReplyJobs({})
    setAnnotationReplyErrors({})
    setDeleteAnnotationTarget(null)
    setUnconfirmAnnotationTarget(null)
    // 通读可能跑几十秒，中途刷新不该把在飞的作业丢掉：把 job id 与差分快照
    // 从 localStorage 捞回来，直接进转圈态，终态由频道或下面的补查补上。
    const cachedReview = isDemo ? null : getCachedReviewJob(docId)
    reviewJobIdRef.current = cachedReview?.jobId ?? null
    annotationsBeforeReviewRef.current = new Set(cachedReview?.before ?? [])
    settledReviewJobsRef.current = new Set()
    setReviewStarting(false)
    setReviewPending(cachedReview != null)
    setReviewBatchIds(null)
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

  // ---- 拆解任务（formal → 任务文档 draft） ------------------------------------
  const [decomposition, setDecomposition] = useState<Decomposition | null>(null)
  const [decompositionReady, setDecompositionReady] = useState(false)
  const [decomposeOutput, setDecomposeOutput] = useState('')
  const [decomposeReceivedOutput, setDecomposeReceivedOutput] = useState(false)
  const [decomposeBusy, setDecomposeBusy] = useState(false)
  const [formalizeBusy, setFormalizeBusy] = useState(false)
  const [formalizeConfirmOpen, setFormalizeConfirmOpen] = useState(false)
  /** decomposition_exists 时 details.document_id 指向已有任务文档 */
  const [existingResultDocId, setExistingResultDocId] = useState<string | null>(null)
  const [missingDecompositionActor, setMissingDecompositionActor] = useState(false)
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
  const decomposeOutputRef = useRef('')
  const activeDecompositionIdRef = useRef<string | null>(null)

  const applyDecomposition = useCallback((next: Decomposition | null) => {
    setDecomposition((prev) => {
      const prevId = prev?.id ?? null
      const nextId = next?.id ?? null
      // 新 attempt：清空过程缓冲（过程流不回放，也不跨 attempt 拼接）
      if (prevId !== nextId) {
        decomposeOutputRef.current = ''
        setDecomposeOutput('')
        setDecomposeReceivedOutput(false)
      }
      activeDecompositionIdRef.current = nextId
      return next
    })
  }, [])

  const refreshAnnotationThread = useCallback(
    async (annotationId: string) => {
      // 终态事件不带正文：先按事件里的 id 拉整条批注，再刷新列表/角标。
      try {
        await getAnnotation(docId, annotationId)
      } catch {
        // 批注可能已被另一端删除；列表刷新仍然必须发生。
      }
      await reloadAnnotations()
    },
    [docId, reloadAnnotations],
  )

  const finishAnnotationReply = useCallback(
    (event: {
      job_id: number
      annotation_id: string
      status: 'succeeded' | 'failed'
      error: string | null
    }) => {
      settledAnnotationReplyJobsRef.current.add(event.job_id)
      if (settledAnnotationReplyJobsRef.current.size > 100) {
        const oldest = settledAnnotationReplyJobsRef.current.values().next().value
        if (typeof oldest === 'number') {
          settledAnnotationReplyJobsRef.current.delete(oldest)
        }
      }
      if (
        annotationReplyJobsRef.current[event.annotation_id] === event.job_id
      ) {
        const next = { ...annotationReplyJobsRef.current }
        delete next[event.annotation_id]
        annotationReplyJobsRef.current = next
        setAnnotationReplyJobs(next)
      }
      if (event.status === 'failed') {
        const message = event.error ?? t('ann.aiReply.failed')
        setAnnotationReplyErrors((previous) => ({
          ...previous,
          [event.annotation_id]: { message },
        }))
        // provider / model 的原话直接展示，不替换成泛化错误。
        flash.error(message)
      } else {
        setAnnotationReplyErrors((previous) => {
          if (!(event.annotation_id in previous)) return previous
          const next = { ...previous }
          delete next[event.annotation_id]
          return next
        })
      }
      void refreshAnnotationThread(event.annotation_id)
    },
    [flash, refreshAnnotationThread, t],
  )

  const reconcileAnnotationReplyJobs = useCallback(async () => {
    const entries = Object.entries(annotationReplyJobsRef.current)
    await Promise.all(
      entries.map(async ([annotationId, jobId]) => {
        if (jobId <= 0) return
        try {
          const job = await lookupJob(jobId)
          if (job?.status === 'running') return
          finishAnnotationReply({
            job_id: jobId,
            annotation_id: annotationId,
            status: job?.status === 'failed' ? 'failed' : 'succeeded',
            error: job?.error ?? null,
          })
        } catch {
          // 临时查询失败时保留 loading；下次频道重连继续核对。
        }
      }),
    )
  }, [finishAnnotationReply])

  // ---- 整体评审：终态处理 / 断线补查 / 发起 ----------------------------------

  /**
   * document_review 只给终态与条数：重拉一遍列表，拿差集做「本次评审的 N 条」
   * 临时分组。count: 0 是真答案（这篇没找出问题），不是失败。
   *
   * count: null 表示这条终态是补查 GET /jobs/{id} 拼出来的 —— 作业本身不带条数，
   * 此时用差集的长度当条数报给用户。
   */
  const finishDocumentReview = useCallback(
    (event: ReviewOutcome, opts?: { announce?: boolean }) => {
      // 同一 job 的终态事件可能重复推送；第二遍起只刷新，不再弹提示
      if (settledReviewJobsRef.current.has(event.job_id)) return
      settledReviewJobsRef.current.add(event.job_id)
      if (settledReviewJobsRef.current.size > 100) {
        const oldest = settledReviewJobsRef.current.values().next().value
        if (typeof oldest === 'number') {
          settledReviewJobsRef.current.delete(oldest)
        }
      }
      const announce = opts?.announce ?? true
      const ours = reviewJobIdRef.current === event.job_id
      if (ours) {
        reviewJobIdRef.current = null
        setReviewPending(false)
        clearCachedReviewJob(docId)
      }
      void (async () => {
        // 只有本页发起的评审才有快照可差分；别处发起的只刷新列表
        let batchIds: string[] = []
        if (event.status === 'succeeded' && ours) {
          try {
            const fresh = await listAnnotations(docId, {})
            batchIds = fresh.data
              .map((a) => a.id)
              .filter((id) => !annotationsBeforeReviewRef.current.has(id))
          } catch {
            /* 分组拿不到就算了，提示照常 */
          }
        }
        await reloadAnnotations()
        if (!announce) return
        if (event.status === 'failed') {
          flash.error(event.error ?? t('docs.review.failed'))
          return
        }
        if (batchIds.length > 0) setReviewBatchIds(new Set(batchIds))
        const count = event.count ?? batchIds.length
        if (count === 0) {
          flash.info(t('docs.review.doneEmpty'))
        } else {
          flash.success(t('docs.review.done', { n: count }))
        }
      })()
    },
    [docId, flash, reloadAnnotations, t],
  )

  // 频道断线重连后补查在飞评审的终态；查不到（已清队）就当结束
  const reconcileDocumentReviewJob = useCallback(async () => {
    const jobId = reviewJobIdRef.current
    if (!jobId) return
    try {
      const job = await lookupJob(jobId)
      if (job?.status === 'running') return
      // 查不到（已清队）也当结束，否则转圈永远停不下来；但那种情况说不出
      // 是成功还是失败，只静默收尾，不报条数。
      finishDocumentReview(
        {
          job_id: jobId,
          document_id: docId,
          status: job?.status === 'failed' ? 'failed' : 'succeeded',
          error: job?.error ?? null,
          count: null,
        },
        { announce: job != null },
      )
    } catch {
      // 保留 pending；下次频道重连继续核对。
    }
  }, [docId, finishDocumentReview])

  const startReview = useCallback(async () => {
    if (!docId || isDemo || reviewStarting || reviewPending) return
    setReviewStarting(true)
    annotationsBeforeReviewRef.current = new Set(
      (annotationsQuery.data ?? []).map((a) => a.id),
    )
    try {
      const { data: job } = await requestReview([docId])
      // 极快任务可能在 POST promise 落地前先到频道终态事件；此时提示已出、
      // 列表已刷新，不要再置 pending（否则永远没人来清它）。
      if (settledReviewJobsRef.current.has(job.id)) return
      reviewJobIdRef.current = job.id
      setReviewPending(true)
      setCachedReviewJob(docId, job.id, [...annotationsBeforeReviewRef.current])
      // 极快任务也可能在返回前就已终态（REST 直接拿到终态）
      if (job.status !== 'running') {
        finishDocumentReview({
          job_id: job.id,
          document_id: docId,
          status: job.status === 'failed' ? 'failed' : 'succeeded',
          error: job.error,
          count: 0,
        })
      }
    } catch (err) {
      annotationsBeforeReviewRef.current = new Set()
      if (err instanceof ApiError && err.code === 'no_annotation_actor') {
        flash.warning(t('docs.review.noActor'))
      } else {
        flash.error(
          err instanceof ApiError
            ? err.summary
            : err instanceof Error
              ? err.message
              : t('docs.review.failed'),
        )
      }
    } finally {
      setReviewStarting(false)
    }
  }, [
    docId,
    isDemo,
    reviewStarting,
    reviewPending,
    annotationsQuery.data,
    finishDocumentReview,
    flash,
    t,
  ])

  // 从缓存捞回在飞评审后立刻补一次终态：频道 onJoined 也会补，但 socket 连不上
  // 时那条路走不到，转圈就永远停不下来。
  useEffect(() => {
    void reconcileDocumentReviewJob()
  }, [reconcileDocumentReviewJob])

  // 进页拉一次最近 attempt；pending/running 直接进进度态
  useEffect(() => {
    if (!docId || isDemo) {
      setDecomposition(null)
      setDecompositionReady(true)
      return
    }
    let cancelled = false
    setDecompositionReady(false)
    void getDecomposition(docId)
      .then((res) => {
        if (cancelled) return
        applyDecomposition(res.data)
        setDecompositionReady(true)
      })
      .catch(() => {
        if (cancelled) return
        setDecompositionReady(true)
      })
    return () => {
      cancelled = true
    }
  }, [docId, isDemo, applyDecomposition])

  // join document 频道：状态推送 + 实时输出
  useEffect(() => {
    if (!docId || isDemo) return

    const client = new DocumentChannelClient(docId, {
      onDecomposition: (row) => {
        applyDecomposition(row)
      },
      onDecompositionOutput: ({ decomposition_id, chunk }) => {
        // 只拼当前 attempt 的 chunk，避免旧流串入
        if (
          activeDecompositionIdRef.current &&
          decomposition_id !== activeDecompositionIdRef.current
        ) {
          return
        }
        decomposeOutputRef.current += chunk
        setDecomposeOutput(decomposeOutputRef.current)
        setDecomposeReceivedOutput(true)
      },
      onAnnotationReply: finishAnnotationReply,
      onDocumentReview: (event) => finishDocumentReview(event),
      onJoined: () => {
        // 频道消息不回放：重连后用手里的 job_id 补查终态。
        void reconcileAnnotationReplyJobs()
        void reconcileDocumentReviewJob()
      },
    })

    void client.join()
    return () => {
      client.detach()
    }
  }, [
    docId,
    isDemo,
    applyDecomposition,
    finishAnnotationReply,
    reconcileAnnotationReplyJobs,
    finishDocumentReview,
    reconcileDocumentReviewJob,
  ])

  const startDecomposition = useCallback(async () => {
    if (!docId || decomposeBusy || isDemo) return
    setDecomposeBusy(true)
    setExistingResultDocId(null)
    setMissingDecompositionActor(false)
    try {
      const res = await decomposeDocument(docId)
      applyDecomposition(res.data)
    } catch (err) {
      if (!(err instanceof ApiError)) {
        flash.error(t('docs.decompose.failedStart'))
        return
      }
      // 连点：静默切到进度态（频道会推最新行；这里也主动再拉一次）
      if (err.code === 'decomposition_in_flight') {
        try {
          const latest = await getDecomposition(docId)
          applyDecomposition(latest.data)
        } catch {
          /* 频道仍会补 */
        }
        return
      }
      if (err.code === 'decomposition_exists') {
        const resultId = detailString(err.details, 'document_id')
        setExistingResultDocId(resultId)
        flash.warning(err.summary || t('docs.decompose.exists'))
        return
      }
      if (err.code === 'no_decomposition_actor') {
        setMissingDecompositionActor(true)
        flash.warning(err.summary || t('docs.decompose.noActor'))
        return
      }
      flash.error(err.summary || t('docs.decompose.failedStart'))
    } finally {
      setDecomposeBusy(false)
    }
  }, [docId, decomposeBusy, isDemo, applyDecomposition, flash, t])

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
      if (slug) navigate(`/projects/${slug}?tab=wbs`)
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

  // 本会话内刚成功时，给一个温和提示（不强制跳转，面板上有链接）
  const prevDecompStatusRef = useRef<string | null>(null)
  useEffect(() => {
    const status = decomposition?.status ?? null
    const prev = prevDecompStatusRef.current
    prevDecompStatusRef.current = status
    if (
      prev &&
      (prev === 'pending' || prev === 'running') &&
      status === 'succeeded' &&
      decomposition?.result_document_id
    ) {
      flash.success(t('docs.decompose.succeeded'))
    }
  }, [decomposition?.status, decomposition?.result_document_id, flash, t])
  const liveProposals = useMemo(
    () => proposalsQuery.data ?? [],
    [proposalsQuery.data],
  )
  const contentions = useMemo(
    () => contentionsQuery.data?.blocks ?? [],
    [contentionsQuery.data],
  )
  const scopeContentions = useMemo(
    () => contentionsQuery.data?.documentScopes ?? [],
    [contentionsQuery.data],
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
  const contentionBlockIds = useMemo(
    () =>
      new Set([
        ...contentions.map((item) => item.block_id),
        ...[...proposalsByBlock]
          .filter(([, list]) => list.length > 1)
          .map(([blockId]) => blockId),
      ]),
    [contentions, proposalsByBlock],
  )
  const proposalsByScope = useMemo(
    () => ({
      document: liveProposals.filter((proposal) => proposal.scope === 'document'),
      title: liveProposals.filter((proposal) => proposal.scope === 'title'),
    }),
    [liveProposals],
  )
  const contentionScopes = useMemo(
    () => new Set<Exclude<ProposalScope, 'block'>>([
      ...scopeContentions.map((item) => item.scope),
      ...(['document', 'title'] as const).filter(
        (scope) => proposalsByScope[scope].length > 1,
      ),
    ]),
    [scopeContentions, proposalsByScope],
  )
  const proposalSlotCount =
    proposalsByBlock.size +
    Number(proposalsByScope.document.length > 0) +
    Number(proposalsByScope.title.length > 0)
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
  const annIdsByConv = useMemo(() => {
    const fromApi = convLinksQuery.data ?? new Map<string, string[]>()
    return mergeAnnotationIdMaps(fromApi, localAnnIdsByConv)
  }, [convLinksQuery.data, localAnnIdsByConv])

  const conversations = useMemo((): ConversationListItem[] => {
    const list = conversationsQuery.data ?? []
    const source =
      activeConvId && activeConvMeta && !list.some((c) => c.id === activeConvId)
        ? [activeConvMeta, ...list]
        : list

    return source.map((c) => {
      const annotation_ids = annIdsByConv.get(c.id) ?? []
      if (c.id === activeConvId) {
        return toListItem(activeConvMeta ?? c, {
          pendingUi: pendingUi.length > 0,
          streaming: streamingConv,
          annotation_ids,
        })
      }
      return toListItem(c, { annotation_ids })
    })
  }, [
    conversationsQuery.data,
    annIdsByConv,
    activeConvId,
    activeConvMeta,
    pendingUi.length,
    streamingConv,
  ])

  const activeConversation = useMemo(() => {
    if (draftConversation) return draftConversation
    const fromList = conversations.find((c) => c.id === activeConvId)
    if (fromList) return fromList
    return activeConvMeta
      ? toListItem(activeConvMeta, {
          pendingUi: pendingUi.length > 0,
          streaming: streamingConv,
          annotation_ids: annIdsByConv.get(activeConvMeta.id) ?? [],
        })
      : null
  }, [
    draftConversation,
    conversations,
    activeConvId,
    activeConvMeta,
    pendingUi.length,
    streamingConv,
    annIdsByConv,
  ])
  const activeAiSelection = draftConversation
    ? aiSelection
    : conversationAiModelSelection(activeConvMeta) ??
      (!activeConvMeta?.assistant_actor_id ? aiSelection : null)
  const contextAnnIdSet = useMemo(
    () => new Set(contextAnnotationIds),
    [contextAnnotationIds],
  )
  const project = useMemo(() => {
    if (!doc?.project_id) return null
    return (projectsQuery.data ?? []).find((p) => p.id === doc.project_id) ?? null
  }, [doc?.project_id, projectsQuery.data])

  const referencedProposalIds = useMemo(
    () => uniqueIds([
      ...pendingTopicRefs.flatMap((ref) =>
        ref.type === 'proposal' && 'id' in ref && typeof ref.id === 'string'
          ? [ref.id]
          : [],
      ),
      ...resourceRefsFromTurns(activeTurns).flatMap((ref) =>
        ref.type === 'proposal' ? [ref.id] : [],
      ),
    ]),
    [activeTurns, pendingTopicRefs],
  )
  const missingProposalIds = referencedProposalIds.filter(
    (id) => !liveProposals.some((proposal) => proposal.id === id),
  )
  const missingProposalKey = missingProposalIds.join(',')
  const referencedProposalQuery = useAsync(
    async (signal) => {
      const proposals = await Promise.all(
        missingProposalIds.map((id) =>
          getProposal(docId, id, signal)
            .then((response) => response.data)
            .catch(() => null),
        ),
      )
      return proposals.filter((proposal): proposal is BlockProposal => proposal !== null)
    },
    [docId, missingProposalKey],
  )
  const decisionProposalIds = useMemo(
    () => new Set([
      ...contentions.flatMap((contention) =>
        contention.proposals.map((proposal) => proposal.id),
      ),
      ...scopeContentions.flatMap((contention) =>
        contention.proposals.map((proposal) => proposal.id),
      ),
    ]),
    [contentions, scopeContentions],
  )

  const topicResources = useMemo((): TopicResourceRef[] => {
    if (!doc) return []
    const proposalsById = new Map(
      [...liveProposals, ...(referencedProposalQuery.data ?? [])].map((proposal) => [
        proposal.id,
        proposal,
      ]),
    )
    const proposalResources: TopicResourceRef[] = referencedProposalIds.map((id) => {
      const proposal = proposalsById.get(id)
      const rawTitle = proposal?.change_summary?.trim() || proposal?.content.trim() || id
      const title = rawTitle.length > 72 ? `${rawTitle.slice(0, 72)}…` : rawTitle
      const subtitle = proposal
        ? proposal.scope === 'document'
          ? t('proposal.scope.document.label')
          : proposal.scope === 'title'
            ? t('proposal.scope.title.label')
            : t('proposal.scope.block.label')
        : undefined
      const decisionPending = decisionProposalIds.has(id)
      const href = decisionPending && proposal
        ? proposal.scope === 'block' && proposal.block_id
          ? `/documents/${encodeURIComponent(doc.id)}/review?block=${encodeURIComponent(proposal.block_id)}`
          : proposal.scope === 'title' || proposal.scope === 'document'
            ? `/documents/${encodeURIComponent(doc.id)}/review?scope=${proposal.scope}`
            : undefined
        : undefined
      const status: TopicResourceRef['status'] = decisionPending
        ? 'decision_pending'
        : proposal?.status === 'accepted'
          ? 'accepted'
          : proposal?.status === 'rejected'
            ? 'rejected'
            : proposal?.status === 'superseded'
              ? 'superseded'
              : proposal?.status === 'live'
                ? 'ready'
                : undefined
      return { type: 'proposal', id, title, subtitle, href, status }
    })
    return [
      {
        type: 'document',
        id: doc.id,
        title: documentTitle(doc),
        subtitle: project?.name,
        href: `/documents/${encodeURIComponent(doc.id)}`,
      },
      ...proposalResources,
    ]
  }, [
    decisionProposalIds,
    doc,
    liveProposals,
    project?.name,
    referencedProposalIds,
    referencedProposalQuery.data,
    t,
  ])

  const annotationById = useMemo(() => {
    const map = new Map<string, Annotation>()
    for (const a of annotations) map.set(a.id, a)
    return map
  }, [annotations])
  /** measureFocusToolbar 挂着 scroll/resize 监听，不能因批注变化重订阅 */
  const annotationByIdRef = useRef(annotationById)
  annotationByIdRef.current = annotationById

  const topicAnnotations = useMemo(() => {
    const ids = uniqueIds([
      ...contextAnnotationIds,
      ...(activeConvId ? (annIdsByConv.get(activeConvId) ?? []) : []),
      ...annotationIdsFromRefInputs(pendingTopicRefs),
    ])
    return ids.map((id) => {
      const ann = annotationById.get(id)
      const raw = (ann?.body ?? ann?.content ?? '').trim().replace(/\s+/g, ' ')
      const preview =
        raw.length > 0
          ? raw.length > 72
            ? `${raw.slice(0, 72)}…`
            : raw
          : id.slice(0, 8)
      return {
        id,
        preview,
        confirmed: ann ? ann.confirmed_at !== null : undefined,
      }
    })
  }, [
    contextAnnotationIds,
    activeConvId,
    annIdsByConv,
    pendingTopicRefs,
    annotationById,
  ])

  const returnToTopic = useMemo(() => {
    if (!returnConversationId) return null
    const c =
      conversations.find((x) => x.id === returnConversationId) ??
      (activeConvMeta?.id === returnConversationId ? activeConvMeta : null)
    return {
      id: returnConversationId,
      title: c
        ? conversationTitle(c, t('conv.untitled'))
        : t('conv.untitled'),
    }
  }, [returnConversationId, conversations, activeConvMeta, t])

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
    setSidebarView('annotations')
    setTopicPanelOpen(false)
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
    setActionMenuOpen(false)
    if (fromFocusedId) clearFocusedAnnotation()
    setSelectionRect(null)
    window.getSelection()?.removeAllRanges()

    try {
      const actorId = await requireHumanActorId()
      if (!actorId) return
      const created = await createAnnotation(docId, {
        kind,
        body: t(`ann.kind.${kind}.defaultBody`) || t(`ann.kind.${kind}`),
        anchors: draftsAsAnchors(drafts),
        actor_id: actorId,
      })
      setComposeDrafts([])
      composeDraftsRef.current = []
      setComposerOpen(false)
      await reloadAnnotations()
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

  async function handleRequestAnnotationReply(ann: Annotation) {
    if (annotationReplyJobsRef.current[ann.id] !== undefined) return

    // POST 排队本身也要立即进入 loading；0 只是不落到后端的本地哨兵。
    annotationReplyJobsRef.current = {
      ...annotationReplyJobsRef.current,
      [ann.id]: 0,
    }
    setAnnotationReplyJobs(annotationReplyJobsRef.current)

    setAnnotationReplyErrors((previous) => {
      if (!(ann.id in previous)) return previous
      const next = { ...previous }
      delete next[ann.id]
      return next
    })

    try {
      const { data: job } = await requestAnnotationReply(docId, ann.id)
      // 极快任务可能在 POST promise 落地前先到频道终态事件。
      if (settledAnnotationReplyJobsRef.current.has(job.id)) {
        const next = { ...annotationReplyJobsRef.current }
        delete next[ann.id]
        annotationReplyJobsRef.current = next
        setAnnotationReplyJobs(next)
        return
      }

      if (job.status !== 'running') {
        annotationReplyJobsRef.current = {
          ...annotationReplyJobsRef.current,
          [ann.id]: job.id,
        }
        setAnnotationReplyJobs(annotationReplyJobsRef.current)
        finishAnnotationReply({
          job_id: job.id,
          annotation_id: ann.id,
          status: job.status,
          error: job.error,
        })
        return
      }

      annotationReplyJobsRef.current = {
        ...annotationReplyJobsRef.current,
        [ann.id]: job.id,
      }
      setAnnotationReplyJobs(annotationReplyJobsRef.current)
    } catch (err) {
      const next = { ...annotationReplyJobsRef.current }
      delete next[ann.id]
      annotationReplyJobsRef.current = next
      setAnnotationReplyJobs(next)

      if (err instanceof ApiError && err.code === 'no_annotation_actor') {
        const message = t('ann.aiReply.noActor')
        setAnnotationReplyErrors((previous) => ({
          ...previous,
          [ann.id]: { message, settingsLink: true },
        }))
        flash.warning(message)
        return
      }
      const message =
        err instanceof ApiError
          ? err.summary
          : err instanceof Error
            ? err.message
            : t('ann.aiReply.failedStart')
      setAnnotationReplyErrors((previous) => ({
        ...previous,
        [ann.id]: { message },
      }))
      flash.error(message)
    }
  }

  const detachChannel = useCallback(() => {
    const client = channelRef.current
    if (client) {
      client.detach()
      channelRef.current = null
    }
    streamingTurnIdRef.current = null
    lastHotThinkingRef.current = ''
    committedThinkingRef.current = ''
    thinkingSegmentSepRef.current = false
    setStreamingConv(false)
    setPendingUi([])
    setChannelError(null)
    setConnectingConv(false)
  }, [])

  useEffect(() => () => detachChannel(), [detachChannel])

  const rememberThinking = useCallback((thinking: string) => {
    const trimmed = thinking.trim()
    if (!trimmed) return
    lastHotThinkingRef.current = thinking
  }, [])

  const applyAgentMessage = useCallback(
    (message: PiAgentMessage, phase: 'start' | 'update' | 'end') => {
      // user 帧可能带展开后的 prelude（`<document>` / `<conversation>` 等），
      // 不要渲染；界面上的用户气泡用本地乐观写入 / REST 落库的原始 content。
      if (message.role === 'user' || message.role === 'toolResult') return
      if (message.role !== 'assistant') return

      const bodyFromMsg = extractTextContent(message.content)
      const thinkingFromMsg = extractThinkingContent(message.content)
      const insertedAt = new Date(message.timestamp ?? Date.now()).toISOString()
      const preferredId = streamingTurnIdRef.current

      if (phase === 'start') {
        setStreamingConv(true)
        setActiveTurns((prev) => {
          const existing = preferredId
            ? prev.find((t) => t.id === preferredId && t.role === 'ai')
            : [...prev].reverse().find((t) => t.role === 'ai')
          // 同 turn 复用：先把已有 thinking 收成 committed，再拼本段
          if (existing && existing.role === 'ai' && preferredId) {
            const committed = existing.thinking || lastHotThinkingRef.current || ''
            committedThinkingRef.current = committed
            thinkingSegmentSepRef.current = Boolean(committed.trim())
          } else if (!preferredId) {
            // 真正的新气泡才清空 committed
            const trailingAi = [...prev].reverse().find((t) => t.role === 'ai')
            const trailingUser = [...prev].reverse().find((t) => t.role === 'user')
            const canReuseTrailing =
              trailingAi &&
              (!trailingUser ||
                prev.lastIndexOf(trailingAi) > prev.lastIndexOf(trailingUser))
            if (!canReuseTrailing) {
              committedThinkingRef.current = ''
              thinkingSegmentSepRef.current = false
            } else {
              const committed = trailingAi.thinking || lastHotThinkingRef.current || ''
              committedThinkingRef.current = committed
              thinkingSegmentSepRef.current = Boolean(committed.trim())
            }
          }

          const result = patchTrailingAiTurn(
            prev,
            preferredId,
            (t) => {
              const thinking = mergeThinkingSegments(
                mergeThinkingSegments(
                  committedThinkingRef.current,
                  t.thinking || lastHotThinkingRef.current,
                ),
                thinkingFromMsg,
              )
              if (thinking) rememberThinking(thinking)
              return {
                ...t,
                body: preferNonEmpty(bodyFromMsg, t.body),
                thinking: thinking || undefined,
                streaming: true,
              }
            },
            () => {
              if (thinkingFromMsg) rememberThinking(thinkingFromMsg)
              return {
                id: `ws-ai-${message.timestamp ?? Date.now()}`,
                role: 'ai' as const,
                body: bodyFromMsg,
                thinking: thinkingFromMsg || undefined,
                inserted_at: insertedAt,
                streaming: true,
              }
            },
          )
          streamingTurnIdRef.current = result.id
          return result.turns
        })
        return
      }

      setActiveTurns((prev) => {
        const result = patchTrailingAiTurn(
          prev,
          preferredId,
          (t) => {
            const thinking = mergeThinkingSegments(
              mergeThinkingSegments(
                committedThinkingRef.current,
                t.thinking || lastHotThinkingRef.current,
              ),
              thinkingFromMsg,
            )
            if (thinking) rememberThinking(thinking)
            return {
              ...t,
              body: preferNonEmpty(bodyFromMsg, t.body),
              thinking: thinking || undefined,
              // message 结束不收起：整 turn 结束才折叠 thinking
              streaming: true,
              incomplete: Boolean(message.errorMessage),
              errorMessage: message.errorMessage,
            }
          },
          () => {
            const thinking = preferNonEmpty(thinkingFromMsg, lastHotThinkingRef.current)
            if (thinking) rememberThinking(thinking)
            return {
              id: `ws-ai-${message.timestamp ?? Date.now()}`,
              role: 'ai' as const,
              body: bodyFromMsg,
              thinking: thinking || undefined,
              inserted_at: insertedAt,
              streaming: phase !== 'end',
              incomplete: Boolean(message.errorMessage),
              errorMessage: message.errorMessage,
            }
          },
        )
        if (phase !== 'end' || !streamingTurnIdRef.current) {
          streamingTurnIdRef.current = result.id
        }
        return result.turns
      })

      if (phase === 'end') {
        // 提交本段 thinking，保留 streaming id 供同 turn 下一条 assistant 复用
        if (lastHotThinkingRef.current) {
          committedThinkingRef.current = lastHotThinkingRef.current
        }
        thinkingSegmentSepRef.current = Boolean(committedThinkingRef.current.trim())
      }
    },
    [rememberThinking],
  )

  /** RPC wire 的 message_update 常只有 assistantMessageEvent delta，没有完整 message */
  const applyAssistantDelta = useCallback(
    (frame: PiEventFrame) => {
      const event = getAssistantMessageEvent(frame)
      if (!event) return

      setStreamingConv(true)
      setActiveTurns((prev) => {
        const preferredId = streamingTurnIdRef.current
        const result = patchTrailingAiTurn(
          prev,
          preferredId,
          (t) => {
            let baseThinking = t.thinking || lastHotThinkingRef.current || ''
            if (
              thinkingSegmentSepRef.current &&
              event.type === 'thinking_delta' &&
              baseThinking.trim()
            ) {
              baseThinking = baseThinking + '\n\n'
              thinkingSegmentSepRef.current = false
            } else if (event.type === 'thinking_delta') {
              thinkingSegmentSepRef.current = false
            }
            const parts = applyAssistantMessageEvent(
              { text: t.body, thinking: baseThinking },
              event,
            )
            if (parts.thinking) rememberThinking(parts.thinking)
            return {
              ...t,
              body: parts.text,
              thinking: parts.thinking || undefined,
              streaming: true,
            }
          },
          () => {
            committedThinkingRef.current = ''
            thinkingSegmentSepRef.current = false
            const parts = applyAssistantMessageEvent({ text: '', thinking: '' }, event)
            if (parts.thinking) rememberThinking(parts.thinking)
            return {
              id: `ws-ai-${Date.now()}`,
              role: 'ai' as const,
              body: parts.text,
              thinking: parts.thinking || undefined,
              inserted_at: new Date().toISOString(),
              streaming: true,
            }
          },
        )
        streamingTurnIdRef.current = result.id
        return result.turns
      })
    },
    [rememberThinking],
  )

  const handleChannelEvent = useCallback(
    (frame: PiEventFrame) => {
      switch (frame.type) {
        case 'message_start':
          if (frame.message) applyAgentMessage(frame.message, 'start')
          break
        case 'message_update':
          // 有完整 message 快照用快照（空 thinking 不会冲掉热态）；否则拼 delta
          if (frame.message) applyAgentMessage(frame.message, 'update')
          else applyAssistantDelta(frame)
          break
        case 'message_end':
          if (frame.message) applyAgentMessage(frame.message, 'end')
          break
        case 'turn_start':
          // 新的一轮才清空热态 thinking；同轮多条 assistant 合成一个气泡
          lastHotThinkingRef.current = ''
          committedThinkingRef.current = ''
          thinkingSegmentSepRef.current = false
          streamingTurnIdRef.current = null
          setStreamingConv(true)
          break
        case 'turn_end': {
          // AI 可能在本轮通过工具写入/改写 proposal。回合结束后刷新工作台，
          // 让段落标记和争用无需整页刷新即可出现。
          void Promise.all([reloadProposals(), reloadContentions()])

          if (frame.message && streamingTurnIdRef.current) {
            applyAgentMessage(frame.message, 'end')
          }
          // 整轮结束：收起 streaming / thinking 展开态
          streamingTurnIdRef.current = null
          thinkingSegmentSepRef.current = false
          setStreamingConv(false)
          setActiveTurns((prev) => finalizeStreamingTurns(prev))

          // 只拉当前游标之后的持久化增量；Recorder 尚未写完时保留本地流式结果。
          if (activeConvIdRef.current) {
            const id = activeConvIdRef.current
            const afterPosition = lastMessagePositionRef.current
            const thinkingSnapshot = lastHotThinkingRef.current
            void listCompletedTurnMessages(id, afterPosition)
              .then((result) => {
                if (activeConvIdRef.current !== id || !result.complete) return
                setActiveTurns((prev) =>
                  mergeTurnsFromHistoryDelta(
                    prev,
                    messagesToTurns(result.data),
                    afterPosition,
                    thinkingSnapshot || lastHotThinkingRef.current,
                  ),
                )
                lastMessagePositionRef.current = latestMessagePosition(
                  result.data,
                  afterPosition,
                )
                const fromMsgs = annotationIdsFromMessages(result.data)
                if (fromMsgs.length > 0) {
                  setContextAnnotationIds(fromMsgs)
                  setLocalAnnIdsByConv((prev) => {
                    const merged = uniqueIds([...(prev[id] ?? []), ...fromMsgs])
                    return { ...prev, [id]: merged }
                  })
                  void reloadConvLinks()
                }
              })
              .catch(() => undefined)
            void getConversation(id)
              .then((res) => {
                if (activeConvIdRef.current === res.data.id) {
                  setActiveConvMeta(res.data)
                }
              })
              .catch(() => undefined)
            void reloadConversations()
          }
          break
        }
        default:
          break
      }
    },
    [
      applyAgentMessage,
      applyAssistantDelta,
      reloadConversations,
      reloadContentions,
      reloadConvLinks,
      reloadProposals,
    ],
  )

  const connectConversation = useCallback(
    async (id: string) => {
      detachChannel()
      setConnectingConv(true)
      setChannelError(null)
      setPendingUi([])
      streamingTurnIdRef.current = null
      setStreamingConv(false)

      const client = new ConversationChannelClient(id, {
        onPendingUi: (reqs) => {
          if (activeConvIdRef.current === id) setPendingUi(reqs)
        },
        onUiRequest: (req) => {
          if (activeConvIdRef.current !== id) return
          setPendingUi((prev) => (prev.some((p) => p.id === req.id) ? prev : [...prev, req]))
        },
        onUiResolved: (uiId) => {
          if (activeConvIdRef.current !== id) return
          setPendingUi((prev) => prev.filter((p) => p.id !== uiId))
        },
        onEvent: (frame) => {
          if (activeConvIdRef.current === id) handleChannelEvent(frame)
        },
        onConversationUpdated: (conversation) => {
          if (activeConvIdRef.current !== conversation.id) return
          setActiveConvMeta((previous) =>
            previous ? { ...previous, ...conversation } : conversation,
          )
          void reloadConversations()
        },
        onExit: () => {
          if (activeConvIdRef.current !== id) return
          setStreamingConv(false)
          streamingTurnIdRef.current = null
          // 进程没了但频道还在；刷新 meta 以反映 cold
          void getConversation(id)
            .then((res) => {
              if (activeConvIdRef.current === id) setActiveConvMeta(res.data)
            })
            .catch(() => undefined)
          void reloadConversations()
        },
        onError: (reason) => {
          if (activeConvIdRef.current === id) {
            setChannelError(t('conv.channelError', { reason }))
          }
        },
      })
      channelRef.current = client

      const joined = await client.join()
      if (activeConvIdRef.current !== id) {
        client.detach()
        return false
      }
      setConnectingConv(false)
      if (!joined.ok) {
        setChannelError(t('conv.channelError', { reason: joined.reason }))
        return false
      }

      // join 后 pending_ui 会推一次；再主动拉一次兜底
      const [pending, runtimeMessages] = await Promise.all([
        client.fetchPendingUi(),
        client.getMessages(),
      ])
      if (activeConvIdRef.current === id) {
        setPendingUi(pending)
        if (runtimeMessages.ok) {
          setActiveTurns((previous) =>
            mergeRuntimeErrorTurns(
              previous,
              parseMessagesPayload(runtimeMessages.response),
            ),
          )
        }
      }
      return true
    },
    [detachChannel, handleChannelEvent, reloadConversations, t],
  )

  function rememberConvAnnotationIds(convId: string, ids: readonly string[]) {
    if (ids.length === 0) return
    setLocalAnnIdsByConv((prev) => {
      const merged = uniqueIds([...(prev[convId] ?? []), ...ids])
      const prevIds = prev[convId] ?? []
      if (
        merged.length === prevIds.length &&
        merged.every((x, i) => x === prevIds[i])
      ) {
        return prev
      }
      return { ...prev, [convId]: merged }
    })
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

  /** 离开话题进批注，并记下可返回的话题 */
  function leaveTopicToAnnotation(annId: string) {
    const fromTopicId = activeConvIdRef.current
    setTopicPanelOpen(false)
    handleSidebarViewChange('annotations')
    setShowAnnMarks(true)
    setEntryAnnotationId(null)
    setReturnConversationId(fromTopicId)
    revealAnnotationInMarks(annId)
  }

  async function openConversation(
    id: string,
    seed?: Conversation,
    opts?: {
      pendingRefs?: MessageRefInput[]
      annotationIds?: string[]
      /** 从哪条批注跳进来的；详情返回会回到它 */
      fromAnnotationId?: string
    },
  ) {
    detachChannel()
    setConnectingConv(true)
    draftCreatedRef.current = null
    setDraftConversation(null)
    activeConvIdRef.current = id
    setActiveConvId(id)
    setSidebarView('detail')
    setTopicPanelOpen(true)
    // 正文批注痕迹继续保留，方便直接拖进话题作为 ref。
    clearFocusedAnnotation()
    setChannelError(null)
    lastMessagePositionRef.current = -1
    setActiveTurns([])
    setPendingUi([])
    setMissingRefsPrompt(null)
    setEntryAnnotationId(opts?.fromAnnotationId ?? null)
    setReturnConversationId(null)

    const seedAnnIds = opts?.annotationIds ?? annotationIdsFromRefInputs(opts?.pendingRefs ?? [])
    setPendingTopicRefs(opts?.pendingRefs ?? [])
    setPendingTopicPrompt('')
    setContextAnnotationIds(seedAnnIds)
    if (seedAnnIds.length > 0) rememberConvAnnotationIds(id, seedAnnIds)

    try {
      const meta = seed ?? (await getConversation(id)).data
      if (activeConvIdRef.current !== id) return
      setActiveConvMeta(meta)

      const msgs = await listMessages(id)
      if (activeConvIdRef.current !== id) return
      lastMessagePositionRef.current = latestMessagePosition(msgs.data)
      setActiveTurns(messagesToTurns(msgs.data))

      const fromMsgs = annotationIdsFromMessages(msgs.data)
      if (fromMsgs.length > 0) {
        setContextAnnotationIds(fromMsgs)
        rememberConvAnnotationIds(id, fromMsgs)
        // 历史里已有 refs，不必再挂 pending
        setPendingTopicRefs([])
      } else if (seedAnnIds.length > 0) {
        setContextAnnotationIds(seedAnnIds)
      } else {
        setContextAnnotationIds([])
      }

      await connectConversation(id)
    } catch (err) {
      flash.error(
        err instanceof ApiError ? err.summary : err instanceof Error ? err.message : t('common.loadFailed'),
      )
      setConnectingConv(false)
    }
  }

  async function handleConversationRename(title: string) {
    if (!activeConvId) return
    try {
      const res = await updateConversation(activeConvId, { title })
      setActiveConvMeta(res.data)
      await reloadConversations()
      flash.success(t('conv.titleUpdated'))
    } catch (err) {
      flash.error(
        err instanceof ApiError
          ? err.summary
          : err instanceof Error
            ? err.message
            : t('common.saveFailed'),
      )
      throw err
    }
  }

  async function handleAiSelectionChange(selection: AiModelSelection) {
    setAiSelection(selection)
    if (draftConversation || !activeConvId || activeConvMeta?.mode !== 'chat') return
    try {
      const result = await updateConversation(activeConvId, selection)
      if (activeConvIdRef.current !== activeConvId) return
      setActiveConvMeta(result.data)
      setStreamingConv(false)
      streamingTurnIdRef.current = null
      await reloadConversations()
    } catch (err) {
      flash.error(
        err instanceof ApiError
          ? err.summary
          : err instanceof Error
            ? err.message
            : t('common.saveFailed'),
      )
    }
  }

  function handleNewConversation(
    refs: MessageRefInput[] = [],
    initialPrompt = '',
  ) {
    const contextualRefs = withDocumentRef(docId, refs)

    // 已在新话题草稿中时只重新打开；重复点击不重置、更不会请求后端。
    if (draftConversation) {
      if (contextualRefs.length > 0) {
        setPendingTopicRefs((current) =>
          uniqueRefInputs([...current, ...contextualRefs]),
        )
        setContextAnnotationIds((current) =>
          uniqueIds([...current, ...annotationIdsFromRefInputs(contextualRefs)]),
        )
      }
      if (initialPrompt) setPendingTopicPrompt(initialPrompt)
      setSidebarView('detail')
      setTopicPanelOpen(true)
      return
    }

    detachChannel()
    draftCreatedRef.current = null
    activeConvIdRef.current = null
    setActiveConvId(null)
    setActiveConvMeta(null)
    lastMessagePositionRef.current = -1
    setActiveTurns([])
    setPendingUi([])
    setChannelError(null)
    setMissingRefsPrompt(null)
    setStreamingConv(false)

    const now = new Date().toISOString()
    setDraftConversation({
      id: `__new_document_conversation__:${globalThis.crypto?.randomUUID?.() ?? now}`,
      title: t('conv.new'),
      actor_id: null,
      mode: 'chat',
      assistant_actor_id: null,
      provider: aiSelection?.provider ?? null,
      model: aiSelection?.model ?? null,
      thinking_level: aiSelection?.thinking_level ?? null,
      pi_session_id: null,
      hot: false,
      inserted_at: now,
      updated_at: now,
      status: 'idle',
      annotation_ids: [],
    })

    const annotationIds = annotationIdsFromRefInputs(contextualRefs)
    setPendingTopicRefs(contextualRefs)
    setPendingTopicPrompt(initialPrompt)
    setContextAnnotationIds(annotationIds)
    setEntryAnnotationId(null)
    setReturnConversationId(null)
    setSidebarView('detail')
    setTopicPanelOpen(true)
    clearFocusedAnnotation()
  }

  async function handleDecideProposal(proposalId: string) {
    try {
      await decideProposal(docId, proposalId)
      await Promise.all([proposalsQuery.reload(), contentionsQuery.reload()])
      flash.success(t('proposal.adopted'))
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

  async function handleDiscussProposals(proposals: BlockProposal[]) {
    try {
      const proposalRefs: MessageRefInput[] = proposals.map((proposal) => ({
        type: 'proposal',
        id: proposal.id,
        document_id: docId,
      }))
      const relatedAnnotationIds = uniqueIds(
        proposals.flatMap((proposal) =>
          proposal.conversation_id
            ? (annIdsByConv.get(proposal.conversation_id) ?? [])
            : [],
        ),
      )
      const annotationRefs: MessageRefInput[] = relatedAnnotationIds.map((id) => ({
        type: 'annotation',
        id,
        document_id: docId,
      }))
      const refs = withDocumentRef(docId, [...proposalRefs, ...annotationRefs])
      if (!aiSelection) throw new Error(t('actors.modelsLoadFailed'))
      handleNewConversation(refs, t('proposal.assembly.mergePrompt'))
    } catch (err) {
      flash.error(
        err instanceof ApiError
          ? err.summary
          : err instanceof Error
            ? err.message
            : t('proposal.discussFailed'),
      )
      throw err
    }
  }

  async function handleCommitProposals(input: ProposalCommitDraft) {
    const count =
      (input.document_proposal_id ? 1 : 0) +
      (input.block_ids?.length ?? 0) +
      (input.title === undefined &&
      proposalsByScope.title.length === 1 &&
      !contentionScopes.has('title')
        ? 1
        : 0)
    try {
      const commitInput = { ...input }
      try {
        await commitDocument(docId, commitInput)
      } catch (err) {
        if (
          !(err instanceof ApiError) ||
          err.code !== 'stale_proposal' ||
          !input.document_proposal_id
        ) {
          throw err
        }
        const rebased = await rebaseProposal(docId, input.document_proposal_id)
        await commitDocument(docId, {
          ...commitInput,
          base_revision_id: rebased.data.base_revision_id,
        })
      }
      await Promise.all([
        docQuery.reload(),
        revisionsQuery.reload(),
        reloadAnnotations(),
        proposalsQuery.reload(),
        contentionsQuery.reload(),
      ])
      flash.success(t('proposal.review.success', { n: count }))
    } catch (err) {
      const conflictingIds =
        err instanceof ApiError && err.code === 'conflicting_commit'
          ? detailStrings(err.details, 'block_ids')
          : []
      const conflictingLabels = conflictingIds.map((id) => {
        const index = blocks.findIndex((block) => block.id === id)
        return index >= 0 ? t('proposal.block', { n: index + 1 }) : id
      })
      flash.error(
        conflictingLabels.length > 0
          ? t('proposal.review.conflictingBlocks', { blocks: conflictingLabels.join(', ') })
          : err instanceof ApiError
          ? err.summary
          : err instanceof Error
            ? err.message
            : t('proposal.review.failed'),
      )
      throw err
    }
  }

  async function promptOnChannel(opts: {
    conversationId: string
    body: string
    refs?: MessageRefInput[]
    onMissingRefs?: 'skip'
    localId: string
  }) {
    const client = channelRef.current
    if (!client?.isJoined || client.conversationId !== opts.conversationId) {
      setChannelError(t('conv.notConnected'))
      throw new Error(t('conv.notConnected'))
    }

    const result = await client.prompt({
      message: opts.body,
      record: true,
      refs: opts.refs && opts.refs.length > 0 ? opts.refs : undefined,
      on_missing_refs: opts.onMissingRefs,
    })

    if (!result.ok) {
      setActiveTurns((prev) => prev.filter((t) => t.id !== opts.localId))
      setStreamingConv(false)
      const reason = result.reason
      if (reason === 'assistant_actor_required') {
        setChannelError(t('conv.err.assistantRequired'))
      } else if (reason === 'session_limit_reached') {
        setChannelError(t('conv.err.sessionLimit'))
      } else if (reason === 'agent_unavailable') {
        setChannelError(t('conv.err.agentUnavailable'))
      } else if (reason === 'invalid_ref') {
        setChannelError(t('conv.err.invalidRef'))
      } else if (reason === 'ref_not_found') {
        setMissingRefsPrompt({
          message: opts.body,
          refs: opts.refs ?? [],
          missing: missingRefsFromDetails(result.details),
        })
        setChannelError(t('conv.sendError.title'))
      } else {
        setChannelError(t('conv.channelError', { reason }))
      }
      throw new Error(reason)
    }

    // 首条带 refs 成功后清 pending，并刷新反查
    if (opts.refs && opts.refs.length > 0) {
      const annIds = annotationIdsFromRefInputs(opts.refs)
      if (annIds.length > 0) {
        rememberConvAnnotationIds(opts.conversationId, annIds)
        setContextAnnotationIds((prev) => uniqueIds([...prev, ...annIds]))
      }
      setPendingTopicRefs([])
      setPendingTopicPrompt('')
      void reloadConvLinks()
    }

    try {
      const res = await getConversation(opts.conversationId)
      if (activeConvIdRef.current === opts.conversationId) {
        setActiveConvMeta(res.data)
      }
      await reloadConversations()
    } catch {
      /* ignore */
    }
  }

  function finishDraftConversation(conversationId: string) {
    draftCreatedRef.current = null
    void reloadConversations()

    // 先让 ConversationDetail 清理已发送的输入与附件，再切换真实 id。
    window.setTimeout(() => {
      if (activeConvIdRef.current !== conversationId) return
      setDraftConversation(null)
    }, 0)
  }

  async function handleSendMessage(
    body: string,
    droppedRefs: MessageRefInput[] = [],
    selection: AiModelSelection | null,
  ) {
    const sendingDraft = Boolean(draftConversation)
    if (sendingDraft && !selection) throw new Error(t('actors.modelsLoadFailed'))
    let conversationId = activeConvIdRef.current

    if (sendingDraft) {
      let conversation = draftCreatedRef.current
      if (!conversation) {
        try {
          const created = await createConversation(chatConversationInput(selection!))
          conversation = created.data
          draftCreatedRef.current = conversation
        } catch (err) {
          const message =
            err instanceof ApiError
              ? err.summary
              : err instanceof Error
                ? err.message
                : t('common.saveFailed')
          flash.error(message)
          throw err
        }
      }

      conversationId = conversation.id
      activeConvIdRef.current = conversation.id
      setActiveConvId(conversation.id)
      setActiveConvMeta(conversation)

      if (!channelRef.current?.isJoined) {
        const connected = await connectConversation(conversation.id)
        if (!connected) throw new Error(t('conv.notConnected'))
      }
    }

    if (!conversationId) throw new Error(t('conv.notConnected'))

    if (
      (activeConvMeta?.mode ?? 'actor') !== 'chat' &&
      !activeConvMeta?.assistant_actor_id
    ) {
      if (!selection) throw new Error(t('actors.modelsLoadFailed'))
      const updated = await updateConversation(conversationId, {
        mode: 'chat',
        ...selection,
      })
      if (activeConvIdRef.current !== conversationId) {
        throw new Error(t('conv.notConnected'))
      }
      setActiveConvMeta(updated.data)
      void reloadConversations()
    }

    // 输入框里的 refs 已由 [type](reference#N) 定位，必须保持在数组前部。
    // 开话题时预填、但没有光标位置的 refs 追加到正文末尾并补上 link。
    const inlineRefs = uniqueRefInputs(droppedRefs)
    const mergedRefs = uniqueRefInputs([...inlineRefs, ...pendingTopicRefs])
    const pendingOnly = mergedRefs.slice(inlineRefs.length)
    const pendingMarkers = pendingOnly.map((ref, index) =>
      inlineRefToken(inlineRefs.length + index, ref.type),
    )
    const messageBody = pendingMarkers.length > 0
      ? `${body}${/\s$/.test(body) ? '' : ' '}${pendingMarkers.join(' ')}`
      : body
    const refs = mergedRefs.length > 0 ? mergedRefs : undefined
    const localId = `local-${Date.now()}`
    setActiveTurns((prev) => [
      ...prev,
      {
        id: localId,
        role: 'user',
        body: messageBody,
        refs: refs ? messageRefsFromInputs(refs) : undefined,
        inserted_at: new Date().toISOString(),
      },
    ])
    setStreamingConv(true)
    setChannelError(null)
    setMissingRefsPrompt(null)

    await promptOnChannel({
      conversationId,
      body: messageBody,
      refs,
      localId,
    })
    if (sendingDraft) finishDraftConversation(conversationId)
  }

  async function handleSkipMissingRefsAndResend() {
    if (!missingRefsPrompt || !activeConvId) return

    const { message, refs } = missingRefsPrompt
    const localId = `local-${Date.now()}`
    setSkipRefsSending(true)
    setActiveTurns((prev) => [
      ...prev,
      {
        id: localId,
        role: 'user',
        body: message,
        refs: refs.length > 0 ? messageRefsFromInputs(refs) : undefined,
        inserted_at: new Date().toISOString(),
      },
    ])
    setStreamingConv(true)
    setChannelError(null)

    try {
      await promptOnChannel({
        conversationId: activeConvId,
        body: message,
        refs,
        onMissingRefs: 'skip',
        localId,
      })
      setMissingRefsPrompt(null)
      if (draftConversation) finishDraftConversation(activeConvId)
    } catch {
      /* channelError 已设 */
    } finally {
      setSkipRefsSending(false)
    }
  }

  async function handleAnswerUi(payload: PiAnswerPayload) {
    const client = channelRef.current
    if (!client?.isJoined) {
      setChannelError(t('conv.notConnected'))
      return
    }
    const result = await client.answer(payload)
    if (!result.ok) {
      setChannelError(t('conv.channelError', { reason: result.reason }))
    }
  }

  function handleSidebarViewChange(next: SidebarView) {
    setSidebarView(next)
    if (next === 'annotations') setTopicPanelOpen(false)
    if (next !== 'detail') {
      detachChannel()
      activeConvIdRef.current = null
      setActiveConvId(null)
      setActiveConvMeta(null)
      setDraftConversation(null)
      draftCreatedRef.current = null
      lastMessagePositionRef.current = -1
      setActiveTurns([])
      setContextAnnotationIds([])
      setPendingTopicRefs([])
      setPendingTopicPrompt('')
      setMissingRefsPrompt(null)
      setPendingUi([])
      setChannelError(null)
      setStreamingConv(false)
      if (next === 'conversations') {
        setEntryAnnotationId(null)
      }
      if (next === 'annotations' && !returnConversationId) {
        setEntryAnnotationId(null)
      }
    }
  }

  const waitingTopicCount = useMemo(
    () => conversationWaitingCount(conversations),
    [conversations],
  )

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

  const readerStyle = {
    '--doc-font-body': getFontOption(settings.body).stack ?? undefined,
    '--doc-font-heading': getFontOption(settings.heading).stack ?? undefined,
    '--doc-font-size': `${settings.size}px`,
    '--doc-heading-size': `${settings.headingSize}px`,
  } as CSSProperties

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
      <div
        className={cn(
          'mx-auto flex min-h-0 w-full flex-1 flex-col px-5',
          reviewMode && !isDemo ? 'max-w-[1480px] py-5' : 'pt-5 pb-3',
        )}
      >
      {reviewMode && !isDemo ? (
        <>
          <nav className="mb-3 flex shrink-0 items-center gap-2 text-[0.88rem] text-muted-foreground">
            <Link
              to={`/documents/${encodeURIComponent(docId)}`}
              className="text-muted-foreground hover:text-primary"
            >
              {title}
            </Link>
            <span>/</span>
            <span>{t('proposal.review.title')}</span>
          </nav>
          <ProposalReviewDialog
            presentation="page"
            open
            initialBlockId={reviewBlockId}
            initialScope={reviewScope}
            proposals={liveProposals}
            contentions={contentions}
            scopeContentions={scopeContentions}
            blocks={blocks}
            actors={actorsQuery.data ?? []}
            conversations={conversationsQuery.data ?? []}
            annotations={annotations}
            baseRevisionId={doc.latest_revision.id}
            documentTitle={title}
            onOpenChange={(open) => {
              if (!open) navigate(`/documents/${encodeURIComponent(docId)}`)
            }}
            onDecide={handleDecideProposal}
            onDiscuss={handleDiscussProposals}
            onCommit={handleCommitProposals}
          />
        </>
      ) : (
        <>
      <div className="shrink-0 space-y-3">
      <PageHeader
        title={title}
        fullWidthDescription
        description={
          <div className="flex max-w-full items-center gap-3 overflow-hidden">
            <div className="flex w-fit max-w-full shrink-0 items-center gap-x-3 whitespace-nowrap rounded-[10px] border border-border bg-card/70 px-3 py-1 text-[0.82rem] text-muted-foreground">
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
                  className="inline-flex cursor-pointer items-center gap-2 font-semibold text-heading transition-colors hover:text-primary focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                  <span
                    aria-hidden="true"
                    className="size-1.5 rounded-full bg-warning ring-[3px] ring-[color-mix(in_srgb,var(--warning)_12%,transparent)]"
                  />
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
              {archived ? (
                <span className="border-l border-border pl-3">
                  {t('docs.reader.archived')}
                </span>
              ) : null}
              {!isDemo && project ? (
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
                  className="cursor-pointer border-l border-border pl-3 transition-colors hover:text-primary focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                  {t('docs.reader.revisions', { n: revisions.length })}
                </button>
              ) : null}
              {!isDemo ? <BacklinksDialog documentId={docId} /> : null}
              {unconfirmedCount > 0 ? (
                <Badge variant="accent">
                  {t('ann.unconfirmedCount', { n: unconfirmedCount })}
                </Badge>
              ) : null}
              </div>
              {!isDemo && liveProposals.length > 0 ? (
                <Link
                  to={`/documents/${encodeURIComponent(docId)}/review`}
                  aria-label={t('proposal.bar.review')}
                  className="ml-auto inline-flex items-center gap-1.5 rounded-md bg-primary-soft px-2.5 py-1.5 font-semibold text-primary transition-colors hover:bg-primary-soft/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                  <GitCommitHorizontal className="size-3.5" aria-hidden="true" />
                  {t('proposal.bar.changes', { n: proposalSlotCount })}
                  <span aria-hidden="true">→</span>
                </Link>
              ) : null}
            </div>
            {mode === 'read' && hasContent ? (
              <p
                title={t('ann.reader.hint')}
                className="min-w-0 flex-1 truncate text-[0.8rem] text-muted-foreground"
              >
                {t('ann.reader.hint')}
              </p>
            ) : null}
          </div>
        }
        actions={
          <div className="flex items-center gap-2">
            {mode === 'history' ? (
              <button
                type="button"
                onClick={() => setMode('read')}
                className="flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-[0.88rem] font-semibold text-muted-foreground transition-colors hover:text-heading"
              >
                <ArrowLeft className="size-3.5" />
                {t('docs.history.backToReading')}
              </button>
            ) : null}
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
                  'flex h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-[0.88rem] transition-colors',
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
            {mode === 'read' && !isDemo && !archived ? (
              <DocumentActionsMenu
                decomposition={decomposition}
                output={decomposeOutput}
                receivedOutput={decomposeReceivedOutput}
                decompositionEnabled={
                  doc.status === 'formal' && decompositionReady
                }
                decomposeBusy={decomposeBusy}
                fileBusy={fileBusy}
                formalizeBusy={formalizeBusy}
                reviewBusy={reviewStarting || reviewPending}
                reviewDisabled={!hasContent}
                onReview={() => void startReview()}
                onFormalize={
                  doc.status === 'draft'
                    ? () => setFormalizeConfirmOpen(true)
                    : undefined
                }
                onStartDecomposition={
                  doc.status === 'formal' && decompositionReady
                    ? () => void startDecomposition()
                    : undefined
                }
                onRetryDecomposition={
                  doc.status === 'formal' && decompositionReady
                    ? () => void startDecomposition()
                    : undefined
                }
                onFile={
                  doc.status === 'formal' && decompositionReady
                    ? () => setFileConfirmOpen(true)
                    : undefined
                }
              />
            ) : null}
          </div>
        }
      />

      {isDemo ? (
        <Alert variant="info" title={t('demo.ann.bannerTitle')}>
          {t('demo.ann.bannerDesc')}
        </Alert>
      ) : null}

      {!isDemo && !archived && doc.status === 'formal' && decompositionReady ? (
        <div className="space-y-2">
          {existingResultDocId ? (
            <Alert variant="warning" title={t('docs.decompose.exists')}>
              <Link
                to={`/documents/${existingResultDocId}`}
                className="underline"
              >
                {t('docs.decompose.existsLink')}
              </Link>
            </Alert>
          ) : null}
          {missingDecompositionActor ? (
            <Alert variant="warning" title={t('docs.decompose.noActor')}>
              <Link to="/settings/actors" className="underline">
                {t('docs.decompose.noActorLink')}
              </Link>
            </Alert>
          ) : null}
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
                <div className="sticky top-0 z-10 flex items-center justify-between border-b border-border bg-muted/90 px-5 py-3.5 backdrop-blur-sm">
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
                <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3.5 sm:px-6">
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
                    'min-h-0 flex-1 overflow-y-auto outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary',
                    historyDisplay === 'diff'
                      ? 'bg-background/35 px-5 py-5 sm:px-7'
                      : 'bg-card',
                  )}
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
                      <div className="mx-auto max-w-[860px]">
                        <DiffView diff={revisionDiff} />
                      </div>
                    )
                  ) : selectedRevisionQuery.data ? (
                    <ReferenceResolutionProvider sources={selectedRevisionBlocks}>
                      <article
                        className="doc-reader min-h-full bg-card px-[clamp(24px,7vw,72px)] py-12"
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
          >
            <ReferenceResolutionProvider sources={blocks}>
            <article
              ref={articleRef}
              className="doc-reader w-full min-w-0 px-5 py-5 sm:px-8 xl:px-10 2xl:px-14"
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
              const focusedHere =
                Boolean(focusedAnnotationId) &&
                marks.some(
                  (m) =>
                    m.annotationId === focusedAnnotationId ||
                    m.annotationIds?.includes(focusedAnnotationId!),
                )
              const blockProposals = proposalsByBlock.get(block.id) ?? []
              const blockContended = contentionBlockIds.has(block.id)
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
                  {blockProposals.length > 0 ? (
                    <button
                      type="button"
                      title={
                        blockContended
                          ? t('proposal.marker.contention', { n: blockProposals.length })
                          : t('proposal.marker.change')
                      }
                      aria-label={
                        blockContended
                          ? t('proposal.marker.contention', { n: blockProposals.length })
                          : t('proposal.marker.change')
                      }
                      onClick={() => openProposalReview({ blockId: block.id })}
                      className={cn(
                        'absolute top-1 bottom-1 -left-[1.35rem] w-3 cursor-pointer rounded-full border-l-4 transition-all hover:w-4 focus-visible:outline-2 focus-visible:outline-offset-2',
                        blockContended
                          ? 'border-destructive bg-destructive-soft focus-visible:outline-destructive'
                          : 'border-info bg-info-soft focus-visible:outline-info',
                      )}
                    >
                      {blockContended ? (
                        <span className="absolute top-1/2 left-1/2 flex size-4 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-destructive text-[0.62rem] font-bold text-primary-foreground shadow-sm">
                          {blockProposals.length}
                        </span>
                      ) : null}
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
                onRequestAiReply={(annotation) =>
                  void handleRequestAnnotationReply(annotation)
                }
                aiReplyingIds={annotationReplyingIds}
                aiReplyErrors={annotationReplyErrors}
                onDeleteReply={handleDeleteReply}
                onDelete={setDeleteAnnotationTarget}
                busyId={busyId}
                onOpenConversation={(id, fromAnnId) =>
                  void openConversation(id, undefined, {
                    fromAnnotationId: fromAnnId,
                  })
                }
                returnToTopic={returnToTopic}
                onReturnToTopic={() => {
                  if (!returnConversationId) return
                  void openConversation(returnConversationId, undefined, {
                    fromAnnotationId: focusedAnnotationId ?? undefined,
                  })
                }}
                reviewFilter={reviewBatchIds}
                onClearReviewFilter={() => setReviewBatchIds(null)}
                onRequestReview={() => void startReview()}
                className="min-h-0 flex-1"
              />
            </div>
          ) : null}
        </div>
      )}
        </>
      )}

      <FloatingConversationWindow
        open={topicPanelOpen}
        expanded={topicPanelExpanded}
        onOpenChange={(open) => {
          setTopicPanelOpen(open)
          if (open && sidebarView === 'annotations') {
            setSidebarView('conversations')
          }
        }}
        onExpandedChange={setTopicPanelExpanded}
        onStart={() => handleNewConversation()}
        onDropRefs={
          mode === 'read' && hasContent
            ? (refs) => {
                setTopicPanelOpen(true)
                void handleNewConversation(
                  refs.map(({ id, document_id }) => ({
                    type: 'annotation',
                    id,
                    document_id,
                  })),
                )
              }
            : undefined
        }
      >
        <aside
          className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-card"
          aria-label={t('conv.tab')}
        >
          {sidebarView === 'detail' && activeConversation ? (
            <ConversationDetail
              conversation={activeConversation}
              turns={activeTurns}
              pendingUi={pendingUi}
              connecting={connectingConv}
              streaming={streamingConv}
              channelError={channelError}
              topicAnnotations={topicAnnotations}
              topicResources={topicResources}
              initialComposer={pendingTopicPrompt}
              backToAnnotation={Boolean(entryAnnotationId)}
              onBack={() => {
                if (entryAnnotationId) {
                  leaveTopicToAnnotation(entryAnnotationId)
                  return
                }
                handleSidebarViewChange('conversations')
              }}
              onSend={handleSendMessage}
              onAnswerUi={(payload) => void handleAnswerUi(payload)}
              onOpenAnnotation={(annId) => {
                if (!annotationById.has(annId)) return
                leaveTopicToAnnotation(annId)
              }}
              aiModelCatalog={aiModelCatalog}
              aiSelection={activeAiSelection}
              attachmentActorId={defaultActors.human?.id ?? null}
              onAiSelectionChange={(selection) => void handleAiSelectionChange(selection)}
              onRename={draftConversation ? undefined : handleConversationRename}
              mentionContext={{
                kind: 'document',
                documentId: docId,
                annotations,
              }}
              headerSlot={
                !isDemo && !draftConversation && activeConvId ? (
                  <WorkingSetReviewButton
                    conversationId={activeConvId}
                    conversationTitle={conversationTitle(
                      activeConversation,
                      t('conv.untitled'),
                    )}
                    onCommitted={(result) => {
                      flash.success(
                        t('proposal.workingSet.success', {
                          n: result.proposals,
                          docs: result.documents,
                        }),
                      )
                      void Promise.all([
                        docQuery.reload(),
                        revisionsQuery.reload(),
                        reloadAnnotations(),
                        reloadProposals(),
                        reloadContentions(),
                      ])
                    }}
                    onResolveContention={(targetDocId, proposal) => {
                      if (targetDocId === docId) {
                        openProposalReview({
                          blockId: proposal.scope === 'block' ? proposal.block_id : null,
                          scope: proposal.scope === 'block' ? null : proposal.scope,
                        })
                      } else {
                        const query = proposal.scope === 'block' && proposal.block_id
                          ? `?block=${encodeURIComponent(proposal.block_id)}`
                          : proposal.scope !== 'block'
                            ? `?scope=${proposal.scope}`
                            : ''
                        navigate(`/documents/${encodeURIComponent(targetDocId)}/review${query}`)
                      }
                    }}
                  />
                ) : null
              }
              expanded={topicPanelExpanded}
              onToggleExpanded={() =>
                setTopicPanelExpanded((expanded) => !expanded)
              }
              onClosePanel={() => setTopicPanelOpen(false)}
            />
          ) : (
            <div className="flex min-h-0 flex-1 flex-col">
              <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border bg-card px-3.5">
                <MessagesSquare className="size-4 text-primary" />
                <h2 className="text-[0.95rem] font-semibold text-heading">
                  {t('conv.tab')}
                </h2>
                <span className="rounded-full bg-muted px-2 py-0.5 text-[0.75rem] font-semibold text-muted-foreground">
                  {conversations.length}
                </span>
                <TabBadge count={waitingTopicCount} tone="waiting" />
                <span className="ml-auto">
                  <ConversationPanelExpandButton
                    expanded={topicPanelExpanded}
                    onToggle={() =>
                      setTopicPanelExpanded((expanded) => !expanded)
                    }
                    onClose={() => setTopicPanelOpen(false)}
                  />
                </span>
              </header>
              <ConversationList
                items={conversations}
                onOpen={(id) => void openConversation(id)}
                onNew={() => void handleNewConversation()}
                hasUnconfirmedAnnotations={unconfirmedCount > 0}
                onGoAnnotations={() => {
                  handleSidebarViewChange('annotations')
                  setShowAnnMarks(true)
                }}
                showFooterNewAction={false}
              />
            </div>
          )}
        </aside>
      </FloatingConversationWindow>

      <SelectionActionMenu
        visible={
          (actionMenuOpen && composeDrafts.length > 0 && !composerOpen) ||
          // 菜单的动作都是「复用同一锚点新建同级批注」，只在能指到具体文字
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

      <ConfirmDialog
        open={missingRefsPrompt != null}
        title={t('conv.sendError.title')}
        confirmLabel={t('conv.sendError.skipResend')}
        danger={false}
        loading={skipRefsSending}
        onCancel={() => {
          if (!skipRefsSending) setMissingRefsPrompt(null)
        }}
        onConfirm={() => void handleSkipMissingRefsAndResend()}
      >
        {[t('conv.sendError.body')]
          .concat(
            missingRefsPrompt && missingRefsPrompt.missing.length > 0
              ? [
                  '',
                  ...missingRefsPrompt.missing.map((item) =>
                    item && typeof item === 'object'
                      ? JSON.stringify(item)
                      : String(item),
                  ),
                ]
              : [],
          )
          .join('\n')}
      </ConfirmDialog>
      </div>
    </div>
  )
}
