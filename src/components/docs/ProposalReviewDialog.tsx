import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  FilePenLine,
  FileText,
  GitCompareArrows,
  GitCommitHorizontal,
  Trash2,
} from 'lucide-react'
import { ApiError } from '@/api/errors'
import { BlockView } from '@/components/docs/BlockView'
import { DiffView } from '@/components/docs/DiffView'
import {
  DOCUMENT_READER_SURFACE_CLASS_NAME,
  getDocumentReaderStyle,
} from '@/components/docs/documentReaderStyles'
import { ReferenceResolutionProvider } from '@/components/docs/ReferenceResolution'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useDocReaderSettings } from '@/hooks/DocReaderSettingsContext'
import { useI18n } from '@/i18n/context'
import { conversationTitle } from '@/lib/conversations'
import { computeDocDiff } from '@/lib/docDiff'
import { previewProposalSelection, proposalDiff } from '@/lib/documentProposal'
import { LatestValueQueue } from '@/lib/latestValueQueue'
import { proposalTopicIds, proposalVersions } from '@/lib/proposalTopicContext'
import {
  proposalsByOperationSlot,
  proposalsForAdoptAll,
  proposalCanBePublished,
  proposalReferenceBlockId,
  replaceProposalSelection,
  updateProposalSelection,
} from '@/lib/proposals'
import { cn } from '@/lib/utils'
import type { Actor } from '@/types/api'
import type { Conversation } from '@/types/conversations'
import type {
  Annotation,
  BlockProposal,
  DocBlock,
  DocDiff,
  ProposalCommitInput,
} from '@/types/docs'

export type ProposalCommitDraft = Omit<ProposalCommitInput, 'base_revision_id'> & {
  base_revision_id: string
}

type Props = {
  open: boolean
  presentation?: 'dialog' | 'page'
  initialProposalId?: string | null
  proposals: BlockProposal[]
  blocks: DocBlock[]
  actors: Actor[]
  conversations: Conversation[]
  annotations: Annotation[]
  baseRevisionId: string
  documentTitle: string
  onOpenChange: (open: boolean) => void
  /** 存勾选框，仅此而已。失败时界面要说没存上，不能声称下次刷新会恢复。 */
  onStage: (proposalId: string, staged: boolean) => Promise<void>
  /** 在互相竞争的候选里选这一条；落选的仍然 live。 */
  onAdopt: (proposalId: string) => Promise<void>
  /** 收回选择，重新打开这场争论。不恢复任何别的东西。 */
  onUnadopt: (proposalId: string) => Promise<void>
  onReject: (proposalId: string) => Promise<void>
  onTopicProposalIdsChange: (proposalIds: string[]) => void
  onCommit: (input: ProposalCommitDraft) => Promise<void>
}

/**
 * 一个提案槽，以及和它抢同一件事的那些。
 *
 * 单位是 (block, operation)，不是 block：同一段的「改写」和「移动」是两件事，
 * 仍然分开；同一槽里的多个提案则是同一件事的不同版本，只显示一张卡。
 */
type Candidate = {
  key: string
  sequence: number
  proposal: BlockProposal
  proposals: BlockProposal[]
  competitors: BlockProposal[]
  blockNumber: number | null
  contended: boolean
  conflictResolved: boolean
  conflictUnresolved: boolean
  selected: boolean
  blocked: boolean
  problem: boolean
}

type PreviewMode = 'release' | 'candidates'
type PreviewDisplay = 'diff' | 'latest'

const toolbarActionButtonClassName =
  "h-6 shrink-0 border-border bg-card px-2.5 py-0 text-xs shadow-none hover:bg-muted/60 focus-visible:ring-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary [&_svg:not([class*='size-'])]:size-3.5"
const proposalStageDelayMs = 400

function ProposalReviewFrame({
  presentation,
  open,
  busy,
  title,
  description,
  onOpenChange,
  children,
}: {
  presentation: 'dialog' | 'page'
  open: boolean
  busy: boolean
  title: ReactNode
  description: ReactNode
  onOpenChange: (open: boolean) => void
  children: ReactNode
}) {
  if (presentation === 'page') {
    return (
      <section className="flex min-h-0 flex-1 flex-col overflow-hidden bg-background">
        {children}
      </section>
    )
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="max-w-[min(1440px,calc(100vw-32px))]">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 flex-1">{children}</div>
      </DialogContent>
    </Dialog>
  )
}

function ProposalReviewToolbar({
  context,
  actions,
}: {
  context: ReactNode
  actions?: ReactNode
}) {
  return (
    <header className="flex shrink-0 items-center gap-2 border-b border-border/60 bg-background px-5 py-2 lg:h-12">
      <div className="min-w-0 flex-1">{context}</div>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </header>
  )
}

function candidateKey(proposalId: string) {
  return `proposal:${proposalId}`
}

/**
 * 提案在正文里的位置，用来排序和取「第几段」。
 *
 * insert 排在它锚点那一段之后，所以新加的一节出现在它将要出现的地方，而不是列表
 * 末尾。标题没有位置，排在最前。
 */
function documentOrder(
  proposal: BlockProposal,
  indexByBlockId: ReadonlyMap<string, number>,
): number {
  if (proposal.scope === 'title') return -1
  const anchor = proposalReferenceBlockId(proposal)
  if (anchor === null) return 0
  const index = indexByBlockId.get(anchor)
  return index === undefined ? Number.MAX_SAFE_INTEGER : index
}

export function ProposalReviewDialog({
  open,
  presentation = 'dialog',
  initialProposalId,
  proposals,
  blocks,
  conversations,
  annotations,
  baseRevisionId,
  documentTitle,
  onOpenChange,
  onStage,
  onAdopt,
  onUnadopt,
  onReject,
  onTopicProposalIdsChange,
  onCommit,
}: Props) {
  const { t } = useI18n()
  const liveProposals = useMemo(
    () => proposals.filter((proposal) => proposal.status === 'live'),
    [proposals],
  )
  const proposalById = useMemo(
    () => new Map(liveProposals.map((proposal) => [proposal.id, proposal])),
    [liveProposals],
  )
  const indexByBlockId = useMemo(
    () => new Map(blocks.map((block, index) => [block.id, index])),
    [blocks],
  )

  const [viewKey, setViewKey] = useState<string | null>(null)
  const [focusedCandidateKey, setFocusedCandidateKey] = useState<string | null>(null)
  const [focusRequest, setFocusRequest] = useState(0)
  const [conflictPreviewProposalId, setConflictPreviewProposalId] = useState<string | null>(null)
  const [selectedProposalIds, setSelectedProposalIds] = useState<Set<string>>(new Set())
  const [selectedAnnotations, setSelectedAnnotations] = useState<Set<string>>(new Set())
  const [changeSummary, setChangeSummary] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [commitError, setCommitError] = useState<string | null>(null)
  const [problemProposalIds, setProblemProposalIds] = useState<Set<string>>(() => new Set())
  const [previewMode, setPreviewMode] = useState<PreviewMode>('release')
  const [previewDisplay, setPreviewDisplay] = useState<PreviewDisplay>('diff')
  const [unstagedOnly, setUnstagedOnly] = useState(false)
  const [publishOpen, setPublishOpen] = useState(false)
  const [rejectingProposal, setRejectingProposal] = useState<BlockProposal | null>(null)
  const previewScrollRef = useRef<HTMLDivElement>(null)
  const mountedRef = useRef(false)
  const onStageRef = useRef(onStage)
  const stageFailureMessageRef = useRef(t('proposal.stage.failed'))
  onStageRef.current = onStage
  stageFailureMessageRef.current = t('proposal.stage.failed')
  const [stageQueue] = useState(
    () =>
      new LatestValueQueue<string, boolean>({
        delayMs: proposalStageDelayMs,
        send: (proposalId, staged) => onStageRef.current(proposalId, staged),
        onLatestError: (proposalId, confirmed, error) => {
          if (!mountedRef.current) return
          setSelectedProposalIds((previous) =>
            updateProposalSelection(previous, proposalId, confirmed),
          )
          setCommitError(
            error instanceof ApiError
              ? error.summary
              : error instanceof Error
                ? error.message
                : stageFailureMessageRef.current,
          )
        },
      }),
  )

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      stageQueue.flushAll()
    }
  }, [stageQueue])

  useEffect(() => {
    if (!open) stageQueue.flushAll()
  }, [open, stageQueue])

  /**
   * 勾选状态来自服务端，不是本地默认。
   *
   * 「把所有没人争的都替你勾上」看着方便，但它意味着人上次取消的勾选会在刷新后
   * 自己回来 —— 那不是恢复，是覆盖他的决定。
   */
  const stagedKey = liveProposals
    .map((proposal) => `${proposal.id}:${proposal.staged ? 1 : 0}`)
    .join(',')

  useEffect(() => {
    if (!open) return
    const selected = new Set<string>()
    for (const proposal of liveProposals) {
      stageQueue.syncConfirmed(proposal.id, proposal.staged)
      const pending = stageQueue.pendingValue(proposal.id)
      if (pending.pending ? pending.value : proposal.staged) selected.add(proposal.id)
    }
    setSelectedProposalIds(selected)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, stagedKey])

  const openKey = `${open}:${initialProposalId ?? ''}`

  useEffect(() => {
    if (!open) return
    setSelectedAnnotations(new Set())
    setChangeSummary('')
    setCommitError(null)
    setProblemProposalIds(new Set())
    setPublishOpen(false)
    setRejectingProposal(null)
    setViewKey(null)
    setConflictPreviewProposalId(null)
    setFocusedCandidateKey(initialProposalId ? candidateKey(initialProposalId) : null)
    setFocusRequest((value) => value + 1)
    setPreviewMode('release')
    setPreviewDisplay('diff')
    setUnstagedOnly(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openKey])

  const conversationById = useMemo(
    () => new Map(conversations.map((conversation) => [conversation.id, conversation])),
    [conversations],
  )

  function sourceLabel(proposal: BlockProposal) {
    const conversation = proposal.conversation_id
      ? conversationById.get(proposal.conversation_id)
      : null
    return conversation
      ? conversationTitle(conversation, t('conv.untitled'))
      : t('proposal.source.missing')
  }

  const titleProposals = useMemo(
    () => liveProposals.filter((proposal) => proposal.scope === 'title'),
    [liveProposals],
  )

  const candidates = useMemo<Candidate[]>(() => {
    const ordered = liveProposals
      .filter((proposal) => proposal.scope === 'block')
      .sort((left, right) => {
        const byPosition =
          documentOrder(left, indexByBlockId) - documentOrder(right, indexByBlockId)
        if (byPosition !== 0) return byPosition
        return left.id.localeCompare(right.id)
      })

    return [...proposalsByOperationSlot(ordered).entries()].map(
      ([slotKey, proposals], index) => {
        const adopted = proposals.find((proposal) => proposal.adopted)
        const staged = proposals.find((proposal) => selectedProposalIds.has(proposal.id))
        const proposal = adopted ?? staged ?? proposals[0]
        const relatedIds = new Set([
          ...proposals.map((candidate) => candidate.id),
          ...proposals.flatMap((candidate) => candidate.conflicting_proposal_ids),
        ])
        relatedIds.delete(proposal.id)
        const competitors = [...relatedIds]
          .map((id) => proposalById.get(id))
          .filter((item): item is BlockProposal => Boolean(item))
        const positionBlockId = proposalReferenceBlockId(proposal)
        const blockIndex = positionBlockId
          ? indexByBlockId.get(positionBlockId)
          : undefined

        const contended = competitors.length > 0
        const conflictResolved = contended && Boolean(adopted)
        return {
          key: `slot:${slotKey}`,
          sequence: index + 1,
          proposal,
          proposals,
          competitors,
          blockNumber: blockIndex === undefined ? null : blockIndex + 1,
          contended,
          conflictResolved,
          conflictUnresolved: contended && !conflictResolved,
          selected: selectedProposalIds.has(proposal.id),
          blocked: !proposalCanBePublished({ ...proposal, contended }),
          problem: proposals.some((candidate) => problemProposalIds.has(candidate.id)),
        }
      },
    )
  }, [
    indexByBlockId,
    liveProposals,
    problemProposalIds,
    proposalById,
    selectedProposalIds,
  ])

  const candidateByKey = useMemo(
    () =>
      new Map(
        candidates.flatMap((candidate) => [
          [candidate.key, candidate] as const,
          ...candidate.proposals.map((proposal) =>
            [candidateKey(proposal.id), candidate] as const,
          ),
        ]),
      ),
    [candidates],
  )
  const unstagedCandidates = candidates.filter((candidate) => !candidate.selected)
  const filteredCandidates = unstagedOnly ? unstagedCandidates : candidates
  const focusedCandidate = focusedCandidateKey
    ? candidateByKey.get(focusedCandidateKey) ?? null
    : null
  const blockLabels = useMemo(() => {
    const labels = new Map<string, string[]>()
    for (const candidate of candidates) {
      const label = `${candidateCode(candidate.sequence)} · ${candidateLabel(candidate, t)}`
      for (const blockId of new Set(candidate.proposals.map((proposal) => proposal.block_id))) {
        if (!blockId) continue
        labels.set(blockId, [...(labels.get(blockId) ?? []), label])
      }
    }
    return new Map([...labels].map(([blockId, values]) => [blockId, values.join(' / ')]))
  }, [candidates, t])

  const selectedTitleProposal =
    titleProposals.find((proposal) => selectedProposalIds.has(proposal.id)) ?? null
  const selectedTitleProposalIsContended = Boolean(
    selectedTitleProposal &&
      !selectedTitleProposal.adopted &&
      selectedTitleProposal.conflicting_proposal_ids.some((id) => proposalById.has(id)),
  )
  const committableTitleProposal =
    selectedTitleProposal &&
    proposalCanBePublished({
      ...selectedTitleProposal,
      adopted: true,
      contended: false,
    })
      ? selectedTitleProposal
      : null
  const selectedProposalList = useMemo(() => {
    const selectedBlockProposals = candidates
      .filter((candidate) => candidate.selected && !candidate.blocked)
      .map((candidate) => candidate.proposal)
    return [
      ...(committableTitleProposal ? [committableTitleProposal] : []),
      ...selectedBlockProposals,
    ]
  }, [candidates, committableTitleProposal])
  const selectedCount = selectedProposalList.length
  const adoptAllProposals = useMemo(
    () => proposalsForAdoptAll(liveProposals, selectedProposalIds),
    [liveProposals, selectedProposalIds],
  )
  const sourceConversationIds = new Set(
    selectedProposalList.map((proposal) => proposal.conversation_id).filter(Boolean),
  )
  const sourceConversationId =
    sourceConversationIds.size === 1 ? ([...sourceConversationIds][0] as string) : null

  function stage(proposal: BlockProposal, selected: boolean) {
    setSelectedProposalIds((previous) => updateProposalSelection(previous, proposal.id, selected))
    setCommitError(null)
    stageQueue.schedule(proposal.id, selected, proposal.staged)
  }

  function adoptAll() {
    if (busy || adoptAllProposals.length === 0) return
    for (const proposal of adoptAllProposals) stage(proposal, true)
    returnToProposalList()
  }

  function selectTitleProposal(proposalId: string | null) {
    setSelectedProposalIds((previous) =>
      replaceProposalSelection(
        previous,
        titleProposals.map((proposal) => proposal.id),
        proposalId,
      ),
    )
    setCommitError(null)
    for (const proposal of titleProposals) {
      const selected = proposal.id === proposalId
      if (selectedProposalIds.has(proposal.id) !== selected) {
        stageQueue.schedule(proposal.id, selected, proposal.staged)
      }
    }
  }

  function returnToProposalList(candidate: Candidate | null = null) {
    setFocusedCandidateKey(candidate?.key ?? null)
    setViewKey(null)
    setConflictPreviewProposalId(null)
    setPreviewMode('release')
    if (candidate) setFocusRequest((value) => value + 1)
  }

  async function adopt(proposalId: string) {
    const candidate = candidateByKey.get(candidateKey(proposalId)) ?? null
    const proposal = conflictGroup.find((item) => item.id === proposalId) ??
      candidate?.proposals.find((item) => item.id === proposalId) ??
      null
    setBusy(`adopt:${proposalId}`)
    setCommitError(null)
    try {
      const previouslyAdopted = conflictGroup.find(
        (proposal) => proposal.adopted && proposal.id !== proposalId,
      )
      if (previouslyAdopted) await onUnadopt(previouslyAdopted.id)
      await onAdopt(proposalId)
      if (proposal) stage(proposal, true)
      returnToProposalList(candidate)
    } catch (error) {
      setCommitError(error instanceof ApiError ? error.summary : t('proposal.adopt.failed'))
    } finally {
      setBusy(null)
    }
  }

  async function reject() {
    if (!rejectingProposal) return
    const rejectedProposalId = rejectingProposal.id
    const rejectedConflictIndex = conflictGroup.findIndex(
      (proposal) => proposal.id === rejectedProposalId,
    )
    const remainingConflictProposals = activeConflictCandidate
      ? conflictGroup.filter((proposal) => proposal.id !== rejectedProposalId)
      : []
    const nextConflictProposal =
      remainingConflictProposals.length > 0
        ? remainingConflictProposals[
            Math.min(Math.max(rejectedConflictIndex, 0), remainingConflictProposals.length - 1)
          ]
        : null

    setBusy(`reject:${rejectedProposalId}`)
    setCommitError(null)
    try {
      await onReject(rejectedProposalId)
      setRejectingProposal(null)
      if (activeConflictCandidate && nextConflictProposal) {
        setConflictPreviewProposalId(nextConflictProposal.id)
      } else {
        returnToProposalList()
      }
    } catch (error) {
      setCommitError(error instanceof ApiError ? error.summary : t('proposal.reject.failed'))
    } finally {
      setBusy(null)
    }
  }

  function toggleAnnotation(annotationId: string) {
    setSelectedAnnotations((previous) => {
      const next = new Set(previous)
      if (next.has(annotationId)) next.delete(annotationId)
      else next.add(annotationId)
      return next
    })
  }

  async function commit() {
    if (selectedCount === 0) return
    setBusy('commit')
    setCommitError(null)
    setProblemProposalIds(new Set())
    try {
      if (
        committableTitleProposal &&
        !committableTitleProposal.adopted &&
        (selectedTitleProposalIsContended ||
          committableTitleProposal.state === 'needs_confirmation')
      ) {
        const adoptedTitleProposal = titleProposals.find(
          (proposal) =>
            proposal.id !== committableTitleProposal.id && proposal.adopted,
        )
        if (adoptedTitleProposal) await onUnadopt(adoptedTitleProposal.id)
        await onAdopt(committableTitleProposal.id)
      }
      await onCommit({
        base_revision_id: baseRevisionId,
        // 本次明确选择的那些，不是服务器上存着的勾选。
        proposal_ids: selectedProposalList.map((proposal) => proposal.id),
        confirm_annotation_ids: [...selectedAnnotations],
        source_conversation_id: sourceConversationId,
        change_summary: changeSummary.trim() || null,
      })
      onOpenChange(false)
    } catch (error) {
      if (error instanceof ApiError) {
        setProblemProposalIds(new Set(failedProposalIds(error)))
        setCommitError(error.summary)
      } else if (error instanceof Error) {
        setCommitError(error.message)
      }
    } finally {
      setBusy(null)
    }
  }

  const viewed = viewKey ? candidateByKey.get(viewKey) ?? null : null
  const activeConflictCandidate = viewed
  const conflictGroup = activeConflictCandidate
    ? proposalVersions(activeConflictCandidate)
    : []
  const conflictPreviewProposal =
    conflictGroup.find((proposal) => proposal.id === conflictPreviewProposalId) ?? null
  const topicProposalIds = useMemo(
    () => proposalTopicIds(activeConflictCandidate ?? focusedCandidate, Boolean(activeConflictCandidate)),
    [activeConflictCandidate, focusedCandidate],
  )

  useEffect(() => {
    onTopicProposalIdsChange(open ? topicProposalIds : [])
  }, [onTopicProposalIdsChange, open, topicProposalIds])

  function openConflict(candidate: Candidate) {
    const versions = proposalVersions(candidate)
    const defaultProposal = versions.find((proposal) => proposal.adopted) ?? candidate.proposal
    setFocusedCandidateKey(null)
    setViewKey(candidate.key)
    setConflictPreviewProposalId(defaultProposal.id)
    setPreviewMode('candidates')
    setFocusRequest((value) => value + 1)
    if (defaultProposal.operation === 'delete') setPreviewDisplay('diff')
  }

  function previewConflictProposal(proposalId: string) {
    setConflictPreviewProposalId(proposalId)
    setPreviewMode('candidates')
    setFocusRequest((value) => value + 1)
    if (conflictGroup.find((proposal) => proposal.id === proposalId)?.operation === 'delete') {
      setPreviewDisplay('diff')
    }
  }

  function toggleUnstagedFilter() {
    setUnstagedOnly((previous) => !previous)
    setViewKey(null)
    setConflictPreviewProposalId(null)
  }

  function focusCandidate(candidate: Candidate) {
    if (candidate.conflictUnresolved) {
      openConflict(candidate)
      return
    }
    setViewKey(null)
    setConflictPreviewProposalId(null)
    setFocusedCandidateKey(candidate.key)
    setFocusRequest((value) => value + 1)
    setPreviewMode(candidate.selected ? 'release' : 'candidates')
    if (candidate.proposal.operation === 'delete') setPreviewDisplay('diff')
  }

  function toggleCandidateSelection(candidate: Candidate) {
    if (candidate.selected) {
      focusCandidate(candidate)
      setPreviewMode('candidates')
      stage(candidate.proposal, false)
      return
    }
    if (candidate.conflictUnresolved) {
      openConflict(candidate)
      return
    }
    if (candidate.blocked) return
    focusCandidate(candidate)
    setPreviewMode(candidate.selected ? 'candidates' : 'release')
    stage(candidate.proposal, !candidate.selected)
  }

  const releaseBlocks = useMemo(
    () => previewProposalSelection(blocks, selectedProposalList) ?? blocks,
    [blocks, selectedProposalList],
  )
  const unconfirmedAnnotations = annotations.filter((item) => item.confirmed_at === null)
  const reviewTitle = t('proposal.assembly.title')
  const reviewDescription = t('proposal.assembly.desc', { title: documentTitle })
  const localPreviewCandidate =
    previewMode === 'candidates' &&
    focusedCandidate &&
    !focusedCandidate.selected &&
    !focusedCandidate.conflictUnresolved
      ? focusedCandidate
      : null
  const toolbarProposal = focusedCandidate?.proposal ?? null
  const previewDisplayToggle = (
    <button
      type="button"
      aria-pressed={previewDisplay === 'latest'}
      aria-label={
        previewDisplay === 'latest'
          ? t('proposal.assembly.showDiff')
          : t('proposal.assembly.showLatest')
      }
      title={
        previewDisplay === 'latest'
          ? t('proposal.assembly.showDiff')
          : t('proposal.assembly.showLatest')
      }
      onClick={() =>
        setPreviewDisplay((display) => (display === 'latest' ? 'diff' : 'latest'))
      }
      className={cn(
        'inline-flex h-6 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-border bg-card transition-colors hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
        previewDisplay === 'latest'
          ? 'text-primary'
          : 'text-muted-foreground hover:text-heading',
      )}
    >
      {previewDisplay === 'latest' ? (
        <GitCompareArrows className="size-3.5" aria-hidden="true" />
      ) : (
        <FileText className="size-3.5" aria-hidden="true" />
      )}
    </button>
  )
  const titleDisplay =
    selectedTitleProposal && selectedTitleProposal.content !== documentTitle ? (
      <span className="flex min-w-0 flex-1 items-baseline gap-1.5 overflow-hidden">
        <span className="inline-flex h-6 max-w-[40%] shrink items-center truncate rounded-full border border-destructive/25 bg-destructive-soft/70 px-2 text-sm text-destructive line-through">
          {documentTitle}
        </span>
        <span className="shrink-0 text-xs text-muted-foreground" aria-hidden="true">
          →
        </span>
        <strong className="inline-flex h-6 min-w-0 items-center truncate rounded-full border border-success/25 bg-success-soft/70 px-2 text-base text-success">
          {selectedTitleProposal.content}
        </strong>
      </span>
    ) : (
      <strong className="min-w-0 flex-1 truncate text-base text-heading">
        {documentTitle}
      </strong>
    )
  const titleSelector =
    titleProposals.length > 0 ? (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="group flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-sm px-1 py-0.5 text-left hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50"
            aria-label={t('proposal.scope.title.select')}
            title={t('proposal.scope.title.select')}
            disabled={Boolean(busy)}
          >
            <FilePenLine
              aria-hidden="true"
              className="size-3.5 shrink-0 text-muted-foreground transition-colors group-hover:text-primary"
            />
            {titleDisplay}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          sideOffset={4}
          className="w-[min(20rem,calc(100vw-2rem))] p-1"
        >
          <DropdownMenuRadioGroup
            value={selectedTitleProposal?.id ?? 'original'}
            onValueChange={(value) =>
              selectTitleProposal(value === 'original' ? null : value)
            }
          >
            <DropdownMenuRadioItem
              value="original"
              className="gap-1.5 px-2 py-1.5 text-xs"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-heading">{documentTitle}</span>
                <span className="mt-0.5 block truncate text-[0.66rem] font-normal text-muted-foreground">
                  {t('proposal.scope.title.keepOriginal')}
                </span>
              </span>
            </DropdownMenuRadioItem>
            {titleProposals.map((proposal) => (
              <DropdownMenuRadioItem
                key={proposal.id}
                value={proposal.id}
                className="gap-1.5 px-2 py-1.5 text-xs"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-heading">
                    {proposal.content}
                  </span>
                  <span className="mt-0.5 block truncate text-[0.66rem] font-normal text-muted-foreground">
                    {sourceLabel(proposal)}
                  </span>
                </span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    ) : (
      titleDisplay
    )
  const toolbarContext = (
    <div className="flex min-w-0 items-center gap-2">
      {titleSelector}
    </div>
  )
  const selectedConflictVersion = conflictPreviewProposal
    ? conflictGroup.findIndex((proposal) => proposal.id === conflictPreviewProposal.id) + 1
    : 0
  const actionProposal = activeConflictCandidate ? conflictPreviewProposal : toolbarProposal
  const adoptControlsFocusedStage = Boolean(
    !activeConflictCandidate &&
      focusedCandidate &&
      !focusedCandidate.blocked,
  )
  const stagedActionCandidate =
    adoptControlsFocusedStage && focusedCandidate?.selected ? focusedCandidate : null
  const actionProposalIsAdopted = Boolean(actionProposal?.adopted)
  const adoptActionLabel =
    activeConflictCandidate && actionProposal
      ? t('proposal.assembly.adoptVersion', { n: selectedConflictVersion })
      : stagedActionCandidate
        ? t('proposal.assembly.deferAction')
        : t('proposal.assembly.includeAction')
  // 按列表中的候选判断全选；已解决的冲突只需纳入选定版本。
  const publishIsPrimary =
    !activeConflictCandidate &&
    selectedCount > 0 &&
    candidates.every((candidate) => candidate.selected && !candidate.blocked)
  const adoptAction = {
    label: t('proposal.assembly.adoptAction'),
    description: adoptActionLabel,
    icon: <Check />,
    pressed: activeConflictCandidate ? actionProposalIsAdopted : Boolean(stagedActionCandidate),
    loading: busy === `adopt:${actionProposal?.id}`,
    disabled:
      !actionProposal ||
      actionProposal.state === 'already_applied' ||
      actionProposal.state === 'not_applicable' ||
      Boolean(busy),
    run: () => {
      if (!actionProposal) return
      if (activeConflictCandidate && actionProposalIsAdopted) {
        stage(actionProposal, true)
        returnToProposalList(activeConflictCandidate)
        return
      }
      if (adoptControlsFocusedStage && focusedCandidate) {
        toggleCandidateSelection(focusedCandidate)
        return
      }
      void adopt(actionProposal.id)
    },
  }
  const publishAction = {
    label: t('proposal.assembly.publishAction'),
    description: t('proposal.assembly.publishAction'),
    icon: <GitCommitHorizontal />,
    pressed: undefined,
    loading: busy === 'commit',
    disabled: selectedCount === 0 || Boolean(busy),
    run: () => setPublishOpen(true),
  }
  const primaryAction = publishIsPrimary ? publishAction : adoptAction
  const menuAction = publishIsPrimary ? adoptAction : publishAction
  const toolbarActions = (
    <>
      {previewDisplayToggle}
      <div className="inline-flex shrink-0 items-center">
        <Button
          variant="danger"
          size="sm"
          className={cn(toolbarActionButtonClassName, 'rounded-r-none')}
          disabled={!actionProposal || Boolean(busy)}
          onClick={() => actionProposal && setRejectingProposal(actionProposal)}
        >
          <Trash2 />
          {t('proposal.assembly.rejectAction')}
        </Button>
        <Button
          variant="primary"
          size="sm"
          className={cn(
            toolbarActionButtonClassName,
            '-ml-px w-24 rounded-none border-primary bg-primary text-primary-foreground hover:bg-primary-hover hover:text-primary-foreground',
          )}
          aria-label={primaryAction.description}
          title={primaryAction.description}
          aria-pressed={primaryAction.pressed}
          loading={primaryAction.loading}
          disabled={primaryAction.disabled}
          onClick={primaryAction.run}
        >
          {primaryAction.icon}
          {primaryAction.label}
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="primary"
              size="sm"
              className={cn(
                toolbarActionButtonClassName,
                '-ml-px w-7 rounded-l-none border-primary bg-primary px-0 text-primary-foreground hover:bg-primary-hover hover:text-primary-foreground',
              )}
              aria-label={t('proposal.assembly.moreActions')}
              title={t('proposal.assembly.moreActions')}
              disabled={Boolean(busy)}
            >
              <ChevronDown />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            sideOffset={6}
            className="min-w-40 rounded-lg border-border/80 bg-popover p-1 shadow-lg"
          >
            <DropdownMenuItem
              className="h-8 gap-2 rounded-md px-2.5 py-0 text-xs font-medium"
              title={t('proposal.assembly.adoptAllHint')}
              disabled={adoptAllProposals.length === 0 || Boolean(busy)}
              onSelect={adoptAll}
            >
              <CheckCheck />
              {t('proposal.assembly.adoptAll')}
            </DropdownMenuItem>
            {!activeConflictCandidate && focusedCandidate?.conflictResolved ? (
              <DropdownMenuItem
                className="h-8 gap-2 rounded-md px-2.5 py-0 text-xs font-medium"
                disabled={Boolean(busy)}
                onSelect={() => openConflict(focusedCandidate)}
              >
                <GitCompareArrows />
                {t('proposal.assembly.resolveAgain')}
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem
              className="h-8 gap-2 rounded-md px-2.5 py-0 text-xs font-medium"
              title={menuAction.description}
              disabled={menuAction.disabled}
              onSelect={menuAction.run}
            >
              {menuAction.icon}
              {menuAction.label}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </>
  )

  return (
    <ProposalReviewFrame
      presentation={presentation}
      open={open}
      busy={Boolean(busy)}
      title={reviewTitle}
      description={reviewDescription}
      onOpenChange={onOpenChange}
    >
      <div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden lg:grid-cols-[280px_minmax(0,1fr)]">
        <CandidateRail
          title={reviewTitle}
          candidates={filteredCandidates}
          unstagedCount={unstagedCandidates.length}
          unstagedOnly={unstagedOnly}
          busy={Boolean(busy)}
          sourceLabel={sourceLabel}
          focusedCandidateKey={focusedCandidate?.key ?? focusedCandidateKey}
          activeConflict={activeConflictCandidate}
          conflictGroup={conflictGroup}
          conflictPreviewProposalId={conflictPreviewProposalId}
          onToggleUnstagedFilter={toggleUnstagedFilter}
          onBackToCandidates={() => returnToProposalList()}
          onPreviewConflictProposal={previewConflictProposal}
          onToggle={toggleCandidateSelection}
          onFocus={focusCandidate}
          onBack={() => onOpenChange(false)}
        />

        <main className="flex min-h-0 flex-col overflow-hidden bg-background">
          {presentation === 'page' ? (
            <ProposalReviewToolbar
              context={toolbarContext}
              actions={toolbarActions}
            />
          ) : null}
          {commitError ? (
            <Alert
              variant="error"
              title={t('proposal.review.failed')}
              onClose={() => setCommitError(null)}
            >
              {commitError}
            </Alert>
          ) : null}
          <div ref={previewScrollRef} data-proposal-preview-scroll className="min-h-0 flex-1 overflow-auto bg-background">
            {localPreviewCandidate ? (
              <ProposalLocalPreview
                proposal={localPreviewCandidate.proposal}
                baseBlocks={blocks}
                display={previewDisplay}
                blockLabels={blockLabels}
                focusRequest={focusRequest}
                scrollContainerRef={previewScrollRef}
              />
            ) : (
              <RevisionPreview
                mode={previewMode}
                display={previewDisplay}
                baseBlocks={blocks}
                releaseBlocks={releaseBlocks}
                selectedProposals={selectedProposalList}
                focusedCandidate={focusedCandidate}
                focusRequest={focusRequest}
                blockLabels={blockLabels}
                scrollContainerRef={previewScrollRef}
                conflictPreviewProposal={conflictPreviewProposal}
                onActiveCandidateChange={setFocusedCandidateKey}
              />
            )}
          </div>
        </main>
      </div>
      <PublishRevisionDialog
        open={publishOpen}
        selectedCount={selectedCount}
        annotations={unconfirmedAnnotations}
        selectedAnnotations={selectedAnnotations}
        changeSummary={changeSummary}
        publishing={busy === 'commit'}
        onOpenChange={setPublishOpen}
        onSummaryChange={setChangeSummary}
        onToggleAnnotation={toggleAnnotation}
        onCommit={() => void commit()}
      />
      <ConfirmDialog
        open={rejectingProposal !== null}
        title={t('proposal.reject.title')}
        confirmLabel={t('proposal.reject.action')}
        loading={Boolean(rejectingProposal && busy === `reject:${rejectingProposal.id}`)}
        onConfirm={() => void reject()}
        onCancel={() => setRejectingProposal(null)}
      >
        {t('proposal.reject.confirm')}
      </ConfirmDialog>
    </ProposalReviewFrame>
  )
}

/** 服务端点名的那几条 —— 冲突、依赖缺失、不可应用，都是按提案说的。 */
function failedProposalIds(error: ApiError): string[] {
  const details =
    error.details && typeof error.details === 'object' && !Array.isArray(error.details)
      ? (error.details as Record<string, unknown>)
      : null
  if (!details) return []

  const ids: string[] = []
  if (typeof details.proposal_id === 'string') ids.push(details.proposal_id)
  if (Array.isArray(details.proposal_ids)) {
    ids.push(...details.proposal_ids.filter((id): id is string => typeof id === 'string'))
  }
  if (Array.isArray(details.conflicts)) {
    for (const conflict of details.conflicts) {
      if (conflict && typeof conflict === 'object' && Array.isArray((conflict as Record<string, unknown>).proposal_ids)) {
        ids.push(
          ...((conflict as Record<string, unknown>).proposal_ids as unknown[]).filter(
            (id): id is string => typeof id === 'string',
          ),
        )
      }
    }
  }
  return ids
}

function candidateCode(sequence: number) {
  return `C${String(sequence).padStart(2, '0')}`
}

/**
 * 一条候选叫什么。
 *
 * 标题就叫标题；正文里的说是第几段。插入还没有自己的位置，所以说它插在谁后面 ——
 * 「第 3 段之后」比一个还不存在的段号有用。
 */
function candidateLabel(candidate: Candidate, t: ReturnType<typeof useI18n>['t']) {
  if (candidate.proposal.scope === 'title') return t('proposal.scope.title.label')
  if (candidate.proposal.operation === 'insert') {
    return candidate.blockNumber === null
      ? t('proposal.candidate.insertAtStart')
      : t('proposal.candidate.insertAfter', { n: candidate.blockNumber })
  }
  return t('proposal.block', { n: candidate.blockNumber ?? 0 })
}

function ProposalOperationIcon({
  operation,
  contentionCount = 0,
  contentionResolved = false,
}: {
  operation: BlockProposal['operation']
  contentionCount?: number
  contentionResolved?: boolean
}) {
  const { t } = useI18n()
  const label = t(`proposal.operation.short.${operation}`)
  const contentionLabel =
    contentionCount > 1
      ? contentionResolved
        ? t('proposal.assembly.contentionResolvedCount', { n: contentionCount })
        : t('proposal.contention.count', { n: contentionCount })
      : null

  return (
    <span
      role="img"
      aria-label={contentionLabel ? `${label}, ${contentionLabel}` : label}
      title={contentionLabel ? `${label} · ${contentionLabel}` : label}
      className="relative inline-flex h-5 w-7 shrink-0 items-center justify-center gap-px font-mono text-[0.72rem] font-black"
    >
      {operation === 'move' ? (
        <span aria-hidden="true" className="text-accent">
          ↕
        </span>
      ) : (
        <>
          <span
            aria-hidden="true"
            style={{ color: operation === 'delete' ? 'var(--danger)' : 'var(--success)' }}
          >
            {operation === 'delete' ? '-' : '+'}
          </span>
          <span
            aria-hidden="true"
            style={{ color: operation === 'insert' ? 'var(--success)' : 'var(--danger)' }}
          >
            {operation === 'insert' ? '+' : '-'}
          </span>
        </>
      )}
      {contentionLabel ? (
        <span
          aria-hidden="true"
          className={cn(
            'absolute -top-1 -right-1 inline-flex h-3.5 min-w-3.5 items-center justify-center rounded-full border bg-card px-0.5 text-[0.5rem] leading-none font-bold',
            contentionResolved
              ? 'border-success/30 text-success'
              : 'border-warning/30 text-warning',
          )}
        >
          {contentionCount}
        </span>
      ) : null}
    </span>
  )
}

function CandidateRail({
  title,
  candidates,
  unstagedCount,
  unstagedOnly,
  busy,
  sourceLabel,
  focusedCandidateKey,
  activeConflict,
  conflictGroup,
  conflictPreviewProposalId,
  onToggleUnstagedFilter,
  onBackToCandidates,
  onPreviewConflictProposal,
  onToggle,
  onFocus,
  onBack,
}: {
  title: ReactNode
  candidates: Candidate[]
  unstagedCount: number
  unstagedOnly: boolean
  busy: boolean
  sourceLabel: (proposal: BlockProposal) => string
  focusedCandidateKey: string | null
  activeConflict: Candidate | null
  conflictGroup: BlockProposal[]
  conflictPreviewProposalId: string | null
  onToggleUnstagedFilter: () => void
  onBackToCandidates: () => void
  onPreviewConflictProposal: (proposalId: string) => void
  onToggle: (candidate: Candidate) => void
  onFocus: (candidate: Candidate) => void
  onBack: () => void
}) {
  const { t } = useI18n()
  const candidateElementsRef = useRef(new Map<string, HTMLDivElement>())

  useEffect(() => {
    if (!focusedCandidateKey) return
    candidateElementsRef.current.get(focusedCandidateKey)?.scrollIntoView({
      block: 'nearest',
    })
  }, [focusedCandidateKey])

  return (
    <aside className="flex min-h-0 flex-col border-r border-border/60 bg-muted/20">
      <div className="flex shrink-0 items-center gap-1.5 border-b border-border/60 px-2 py-2 lg:h-12">
        {activeConflict ? (
          <div className="flex min-w-0 flex-1 items-center gap-1.5 text-[0.76rem] font-semibold text-heading">
            <Button
              variant="ghost"
              size="icon"
              className="size-7 shrink-0 [&_svg]:size-3.5"
              aria-label={t('proposal.assembly.backToCandidates')}
              title={t('proposal.assembly.backToCandidates')}
              disabled={busy}
              onClick={onBackToCandidates}
            >
              <ArrowLeft />
            </Button>
            {conflictGroup.some((proposal) => proposal.adopted) ? (
              <CheckCircle2
                aria-label={t('proposal.assembly.adopted')}
                className="size-4 shrink-0 text-success"
              />
            ) : (
              <AlertTriangle
                aria-label={t('proposal.assembly.selectVersion')}
                className="size-4 shrink-0 text-warning"
              />
            )}
            <span className="truncate">{candidateLabel(activeConflict, t)}</span>
            <span className="ml-auto shrink-0 text-[0.62rem] font-bold text-muted-foreground">
              C{String(activeConflict.sequence).padStart(2, '0')}
            </span>
          </div>
        ) : (
          <>
            <div className="flex min-w-0 flex-1 items-center gap-1.5">
              <Button
                variant="ghost"
                size="icon"
                className="size-7 shrink-0 [&_svg]:size-3.5"
                aria-label={t('proposal.reference.back')}
                title={t('proposal.reference.back')}
                disabled={busy}
                onClick={onBack}
              >
                <ArrowLeft />
              </Button>
              <h1 className="min-w-0 flex-1 truncate font-serif text-[0.92rem] font-semibold text-heading">
                {title}
              </h1>
            </div>
            <button
              type="button"
              aria-pressed={unstagedOnly}
              className={cn(
                'inline-flex h-7 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-full border px-2.5 text-xs transition-colors hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-primary',
                unstagedOnly
                  ? 'border-primary/30 bg-primary-soft font-semibold text-primary'
                  : 'border-border bg-card text-muted-foreground hover:text-heading',
              )}
              onClick={onToggleUnstagedFilter}
            >
              {t('proposal.assembly.filter.unstaged')}
              <span className="text-[0.62rem] leading-none font-bold tabular-nums">
                {unstagedCount}
              </span>
            </button>
          </>
        )}
      </div>
      <div className="min-h-0 flex-1 space-y-1 overflow-auto p-2">
        {activeConflict ? (
          <>
            {conflictGroup.map((proposal, index) => {
              const selected = proposal.id === conflictPreviewProposalId
              return (
                <button
                  key={proposal.id}
                  type="button"
                  aria-pressed={selected}
                  className={cn(
                    'w-full cursor-pointer rounded-xl border px-3 py-2.5 text-left transition-colors',
                    selected
                      ? 'border-primary/45 bg-primary-soft/40 shadow-sm ring-2 ring-primary/10'
                      : 'border-border bg-card hover:bg-muted/35',
                  )}
                  disabled={busy}
                  onClick={() => onPreviewConflictProposal(proposal.id)}
                >
                  <span className="flex items-center gap-2 text-[0.76rem] font-semibold text-heading">
                    <span
                      aria-hidden="true"
                      className={cn(
                        'size-3.5 rounded-full border',
                        selected ? 'border-[4px] border-primary' : 'border-muted-foreground/45',
                      )}
                    />
                    {t('proposal.assembly.version', { n: index + 1 })}
                    <span className="ml-auto inline-flex shrink-0 items-center gap-1">
                      <ProposalOperationIcon operation={proposal.operation} />
                    </span>
                  </span>
                  <span className="mt-1.5 line-clamp-3 pl-5 text-[0.68rem] leading-relaxed text-muted-foreground">
                    {proposal.change_summary || proposal.content || ''}
                  </span>
                  <span className="mt-1 block truncate pl-5 text-[0.62rem] text-primary">
                    {sourceLabel(proposal)}
                  </span>
                </button>
              )
            })}
          </>
        ) : candidates.length === 0 ? (
          <p className="px-3 py-8 text-center text-sm text-muted-foreground">
            {t('proposal.assembly.filter.empty')}
          </p>
        ) : null}
        {!activeConflict
          ? candidates.map((candidate) => {
              const proposal = candidate.proposal
              const label = candidateLabel(candidate, t)
              const summary =
                candidate.blocked && !candidate.contended
                  ? t(`proposal.state.${proposal.state}`)
                  : proposal.content || proposal.change_summary || label
              return (
                <div
                  key={candidate.key}
                  ref={(element) => {
                    if (element) candidateElementsRef.current.set(candidate.key, element)
                    else candidateElementsRef.current.delete(candidate.key)
                  }}
                  className={cn(
                    'rounded-xl border px-2.5 py-2.5 transition-colors',
                    candidate.selected
                      ? 'border-primary/25 bg-primary-soft/35'
                      : 'border-transparent hover:border-border hover:bg-muted/35',
                    focusedCandidateKey === candidate.key &&
                      'border-primary/50 bg-card shadow-sm ring-2 ring-primary/10',
                    candidate.blocked &&
                      !candidate.contended &&
                      'border-warning/45 bg-warning-soft/35',
                    candidate.problem && 'border-destructive/50 bg-destructive-soft/35',
                  )}
                >
                  <div className="flex items-start gap-2.5">
                    {candidate.blocked && !candidate.contended && !candidate.selected ? (
                      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
                    ) : (
                      <input
                        type="checkbox"
                        className="mt-0.5 size-4 shrink-0 accent-[var(--accent)]"
                        checked={candidate.selected}
                        disabled={busy}
                        onChange={() => onToggle(candidate)}
                        aria-label={label}
                      />
                    )}
                    <button
                      type="button"
                      aria-current={
                        focusedCandidateKey === candidate.key ? 'location' : undefined
                      }
                      className="min-w-0 flex-1 cursor-pointer text-left"
                      onClick={() => onFocus(candidate)}
                    >
                      <span className="flex items-center gap-1.5 text-[0.78rem] font-semibold text-heading">
                        {candidate.proposal.scope === 'title' ? (
                          <FilePenLine className="size-3.5 text-primary" />
                        ) : (
                          <FileText className="size-3.5 text-primary" />
                        )}
                        <span className="truncate">{label}</span>
                        <span className="ml-auto inline-flex shrink-0 items-center gap-1.5">
                          {candidate.conflictResolved ? (
                            <CheckCircle2
                              aria-label={t('proposal.assembly.contentionResolved')}
                              className="size-3.5 text-success"
                            />
                          ) : null}
                          <ProposalOperationIcon
                            operation={proposal.operation}
                            contentionCount={
                              candidate.contended ? candidate.competitors.length + 1 : 0
                            }
                            contentionResolved={candidate.conflictResolved}
                          />
                          <span className="text-[0.62rem] font-bold text-muted-foreground">
                            {candidateCode(candidate.sequence)}
                          </span>
                        </span>
                      </span>
                      <span className="mt-1 line-clamp-2 text-[0.7rem] leading-relaxed text-muted-foreground">
                        {summary}
                      </span>
                      <span className="mt-1 block truncate text-[0.64rem] text-primary">
                        {sourceLabel(proposal)}
                      </span>
                    </button>
                  </div>
                </div>
              )
            })
          : null}
      </div>
    </aside>
  )
}

function RevisionPreview({
  mode,
  display,
  baseBlocks,
  releaseBlocks,
  selectedProposals,
  focusedCandidate,
  focusRequest,
  blockLabels,
  scrollContainerRef,
  conflictPreviewProposal,
  onActiveCandidateChange,
}: {
  mode: PreviewMode
  display: PreviewDisplay
  baseBlocks: DocBlock[]
  releaseBlocks: DocBlock[]
  selectedProposals: BlockProposal[]
  focusedCandidate: Candidate | null
  focusRequest: number
  blockLabels: ReadonlyMap<string, string>
  scrollContainerRef: RefObject<HTMLElement | null>
  conflictPreviewProposal: BlockProposal | null
  onActiveCandidateChange: (candidateKey: string) => void
}) {
  const { settings } = useDocReaderSettings()
  const readerStyle = getDocumentReaderStyle(settings)
  const previewedConflict = mode === 'candidates' ? conflictPreviewProposal : null
  const blocks = useMemo(() => {
    if (!previewedConflict) return releaseBlocks
    // 看某个候选长什么样，是把它单独叠在当前正文上 —— 不是叠在这次的选择上，
    // 否则看到的是「如果两个都要」，而这两个恰恰不能都要。
    return previewProposalSelection(baseBlocks, [previewedConflict]) ?? baseBlocks
  }, [baseBlocks, previewedConflict, releaseBlocks])
  const fullDiff = useMemo<DocDiff>(
    () => ({ from: 0, to: 1, changes: computeDocDiff(baseBlocks, blocks) }),
    [baseBlocks, blocks],
  )

  /** 正文里的每一段，回指到是哪条提案改的它。 */
  const candidateKeyByBlockId = useMemo(() => {
    const result = new Map<string, string>()
    const attribute = (proposal: BlockProposal) => {
      const target = proposal.block_id
      if (target) result.set(target, candidateKey(proposal.id))
    }
    for (const proposal of selectedProposals) attribute(proposal)
    if (previewedConflict) attribute(previewedConflict)
    return result
  }, [previewedConflict, selectedProposals])

  const focusBlockId = (previewedConflict ?? focusedCandidate?.proposal)?.block_id ?? null

  const handleActiveBlockChange = useCallback(
    (blockId: string) => {
      const key = candidateKeyByBlockId.get(blockId)
      if (key) onActiveCandidateChange(key)
    },
    [candidateKeyByBlockId, onActiveCandidateChange],
  )

  return (
    <div className="w-full">
      <ReferenceResolutionProvider sources={blocks}>
        <article
          className={cn(DOCUMENT_READER_SURFACE_CLASS_NAME, 'min-h-full')}
          style={readerStyle}
        >
          <DiffView
            diff={fullDiff}
            focusBlockId={focusBlockId}
            focusRequest={focusRequest}
            blockLabels={blockLabels}
            scrollContainerRef={scrollContainerRef}
            onActiveBlockChange={previewedConflict ? undefined : handleActiveBlockChange}
            showUnchangedWhenNoChanges
            latestOnly={display === 'latest'}
          />
        </article>
      </ReferenceResolutionProvider>
    </div>
  )
}

function ProposalLocalPreview({
  proposal,
  baseBlocks,
  display,
  blockLabels,
  focusRequest,
  scrollContainerRef,
}: {
  proposal: BlockProposal
  baseBlocks: DocBlock[]
  display: PreviewDisplay
  blockLabels: ReadonlyMap<string, string>
  focusRequest: number
  scrollContainerRef: RefObject<HTMLElement | null>
}) {
  const { settings } = useDocReaderSettings()
  const readerStyle = getDocumentReaderStyle(settings)
  // Display mode only changes visibility; both modes share the same full document.
  const localDiff = useMemo(() => proposalDiff(baseBlocks, proposal), [baseBlocks, proposal])

  return (
    <div className="w-full">
      <article
        className={cn(DOCUMENT_READER_SURFACE_CLASS_NAME, 'min-h-full')}
        style={readerStyle}
      >
        {localDiff && localDiff.changes.length > 0 ? (
          <DiffView
            diff={localDiff}
            blockLabels={blockLabels}
            focusBlockId={proposal.block_id}
            focusRequest={focusRequest}
            scrollContainerRef={scrollContainerRef}
            showUnchangedWhenNoChanges
            latestOnly={display === 'latest'}
          />
        ) : (
          <ReferenceResolutionProvider sources={[{ content: proposal.content ?? '' }]}>
            <BlockView block={{ content: proposal.content ?? '' }} />
          </ReferenceResolutionProvider>
        )}
      </article>
    </div>
  )
}

function PublishRevisionDialog({
  open,
  selectedCount,
  annotations,
  selectedAnnotations,
  changeSummary,
  publishing,
  onOpenChange,
  onSummaryChange,
  onToggleAnnotation,
  onCommit,
}: {
  open: boolean
  selectedCount: number
  annotations: Annotation[]
  selectedAnnotations: Set<string>
  changeSummary: string
  publishing: boolean
  onOpenChange: (open: boolean) => void
  onSummaryChange: (value: string) => void
  onToggleAnnotation: (id: string) => void
  onCommit: () => void
}) {
  const { t } = useI18n()
  return (
    <Dialog open={open} onOpenChange={(next) => !publishing && onOpenChange(next)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('proposal.assembly.publish', { n: selectedCount })}</DialogTitle>
          <DialogDescription>{t('proposal.assembly.publishHint')}</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-4">
          <label className="block text-[0.78rem] font-semibold text-heading">
            {t('proposal.review.summary')}
            <Textarea
              rows={4}
              className="mt-1.5 text-sm font-normal"
              value={changeSummary}
              onChange={(event) => onSummaryChange(event.target.value)}
              placeholder={t('proposal.review.summaryPlaceholder')}
            />
          </label>

          <details className="rounded-xl border border-border bg-muted/20">
            <summary className="cursor-pointer px-3 py-2.5 text-[0.72rem] font-semibold text-heading">
              {t('proposal.assembly.annotations', {
                selected: selectedAnnotations.size,
                total: annotations.length,
              })}
            </summary>
            <div className="max-h-44 space-y-1 overflow-auto border-t border-border p-2">
              {annotations.length === 0 ? (
                <p className="px-2 py-3 text-[0.68rem] text-muted-foreground">
                  {t('proposal.review.noAnnotations')}
                </p>
              ) : null}
              {annotations.map((annotation) => (
                <label
                  key={annotation.id}
                  className="flex cursor-pointer items-start gap-2 rounded-lg px-2 py-2 text-[0.68rem] leading-relaxed hover:bg-muted"
                >
                  <input
                    type="checkbox"
                    className="mt-0.5 size-3.5 accent-[var(--accent)]"
                    checked={selectedAnnotations.has(annotation.id)}
                    onChange={() => onToggleAnnotation(annotation.id)}
                  />
                  <span>
                    {(annotation.body || annotation.content).trim() || t('ann.anchor.doc')}
                  </span>
                </label>
              ))}
            </div>
          </details>
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" disabled={publishing} onClick={() => onOpenChange(false)}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" loading={publishing} disabled={publishing} onClick={onCommit}>
            <GitCommitHorizontal />
            {t('proposal.assembly.publish', { n: selectedCount })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
