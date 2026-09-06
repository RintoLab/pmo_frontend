import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Clock3,
  FilePenLine,
  FileText,
  GitCompareArrows,
  GitCommitHorizontal,
  LoaderCircle,
  RefreshCw,
  Sparkles,
} from 'lucide-react'
import { ApiError } from '@/api/errors'
import { BlockView } from '@/components/docs/BlockView'
import { DiffView } from '@/components/docs/DiffView'
import {
  DOCUMENT_READER_SURFACE_CLASS_NAME,
  getDocumentReaderStyle,
} from '@/components/docs/documentReaderStyles'
import { ReferenceResolutionProvider } from '@/components/docs/ReferenceResolution'
import { Badge } from '@/components/ui/badge'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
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
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useDocReaderSettings } from '@/hooks/DocReaderSettingsContext'
import { useI18n } from '@/i18n/context'
import { conversationTitle } from '@/lib/conversations'
import { computeDocDiff } from '@/lib/docDiff'
import {
  documentProposalSettledBlockIds,
  documentProposalDiff,
  previewBlockProposals,
  previewDocumentProposal,
  previewProposalSelection,
} from '@/lib/documentProposal'
import { cn } from '@/lib/utils'
import type { Actor } from '@/types/api'
import type { Conversation } from '@/types/conversations'
import type {
  Annotation,
  BlockChangeKind,
  BlockProposal,
  Contention,
  DocBlock,
  DocDiff,
  DocumentCommitInput,
  DocumentScopeContention,
  ProposalScope,
} from '@/types/docs'

export type ProposalCommitDraft = Omit<DocumentCommitInput, 'actor_id'>

type Props = {
  open: boolean
  presentation?: 'dialog' | 'page'
  initialBlockId?: string | null
  initialScope?: Exclude<ProposalScope, 'block'> | null
  proposals: BlockProposal[]
  contentions: Contention[]
  scopeContentions: DocumentScopeContention[]
  staleDocumentProposalIds: ReadonlySet<string>
  blocks: DocBlock[]
  actors: Actor[]
  conversations: Conversation[]
  annotations: Annotation[]
  baseRevisionId: string
  documentTitle: string
  onOpenChange: (open: boolean) => void
  onDecide: (proposalId: string, options?: { silent?: boolean }) => Promise<void>
  onDiscuss: (proposals: BlockProposal[]) => Promise<void>
  onRebase: (proposalId: string) => Promise<void>
  onCommit: (input: ProposalCommitDraft) => Promise<void>
}

type Candidate = {
  key: string
  sequence: number
  scope: Exclude<ProposalScope, 'title'>
  blockId: string | null
  blockNumber: number | null
  proposals: BlockProposal[]
  contended: boolean
  selected: boolean
  stale: boolean
  problem: boolean
}

type PreviewMode = 'release' | 'candidates'
type PreviewDisplay = 'diff' | 'latest'
type ChangeFilter = 'selected' | 'deferred' | 'contended' | null

const toolbarActionButtonClassName =
  "h-6 shrink-0 border-border bg-card px-2.5 py-0 text-xs shadow-none hover:bg-muted/60 focus-visible:ring-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary [&_svg:not([class*='size-'])]:size-3.5"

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
  actions: ReactNode
}) {
  return (
    <header className="flex shrink-0 items-center gap-2 border-b border-border/60 bg-background px-5 py-2 lg:h-12">
      <div className="min-w-0 flex-1">{context}</div>
      <div className="flex shrink-0 items-center gap-2">{actions}</div>
    </header>
  )
}

function blockProposalGroups(proposals: readonly BlockProposal[]) {
  const groups = new Map<string, BlockProposal[]>()
  for (const proposal of proposals) {
    if (proposal.scope !== 'block' || !proposal.block_id) continue
    const list = groups.get(proposal.block_id) ?? []
    list.push(proposal)
    groups.set(proposal.block_id, list)
  }
  return groups
}

function scopeProposalGroups(proposals: readonly BlockProposal[]) {
  return {
    document: proposals.filter((proposal) => proposal.scope === 'document'),
    title: proposals.filter((proposal) => proposal.scope === 'title'),
  }
}

function blockViewKey(blockId: string) {
  return `block:${blockId}`
}

function scopeViewKey(scope: Exclude<ProposalScope, 'block'>) {
  return `scope:${scope}`
}

export function ProposalReviewDialog({
  open,
  presentation = 'dialog',
  initialBlockId,
  initialScope,
  proposals,
  contentions,
  scopeContentions,
  staleDocumentProposalIds,
  blocks,
  conversations,
  annotations,
  baseRevisionId,
  documentTitle,
  onOpenChange,
  onDecide,
  onDiscuss,
  onRebase,
  onCommit,
}: Props) {
  const { t } = useI18n()
  const blockGroups = useMemo(() => blockProposalGroups(proposals), [proposals])
  const scopeGroups = useMemo(() => scopeProposalGroups(proposals), [proposals])
  const authoritativeBlockContentions = useMemo(
    () => new Map(contentions.map((item) => [item.block_id, item.proposals])),
    [contentions],
  )
  const authoritativeScopeContentions = useMemo(
    () => new Map(scopeContentions.map((item) => [item.scope, item.proposals])),
    [scopeContentions],
  )
  const contendedBlockIds = useMemo(
    () =>
      new Set([
        ...contentions.map((item) => item.block_id),
        ...[...blockGroups].filter(([, list]) => list.length > 1).map(([id]) => id),
      ]),
    [contentions, blockGroups],
  )
  const contendedScopes = useMemo(
    () =>
      new Set<Exclude<ProposalScope, 'block'>>([
        ...scopeContentions
          .map((item) => item.scope)
          .filter((scope): scope is 'document' => scope === 'document'),
        ...(['document'] as const).filter((scope) => scopeGroups[scope].length > 1),
      ]),
    [scopeContentions, scopeGroups],
  )
  const committableBlockIds = useMemo(
    () => [...blockGroups.keys()].filter((id) => !contendedBlockIds.has(id)),
    [blockGroups, contendedBlockIds],
  )
  const titleProposal = scopeGroups.title.length === 1 ? scopeGroups.title[0] : null
  const documentProposal =
    !contendedScopes.has('document') && scopeGroups.document.length === 1
      ? scopeGroups.document[0]
      : null
  const documentProposalStale = Boolean(
    documentProposal && staleDocumentProposalIds.has(documentProposal.id),
  )
  const documentSettledBlockIds = useMemo(
    () => documentProposalSettledBlockIds(documentProposal),
    [documentProposal],
  )
  const firstConflictTarget = useMemo(() => {
    for (const scope of ['document'] as const) {
      if (!contendedScopes.has(scope)) continue
      return {
        key: scopeViewKey(scope),
        proposals: authoritativeScopeContentions.get(scope) ?? scopeGroups[scope],
      }
    }
    const block = blocks.find((item) => contendedBlockIds.has(item.id))
    return block
      ? {
          key: blockViewKey(block.id),
          proposals: authoritativeBlockContentions.get(block.id) ?? blockGroups.get(block.id) ?? [],
        }
      : null
  }, [
    authoritativeBlockContentions,
    authoritativeScopeContentions,
    blockGroups,
    blocks,
    contendedBlockIds,
    contendedScopes,
    scopeGroups,
  ])

  const [viewKey, setViewKey] = useState<string | null>(null)
  const [focusedCandidateKey, setFocusedCandidateKey] = useState<string | null>(null)
  const [focusRequest, setFocusRequest] = useState(0)
  const [conflictPreviewProposalId, setConflictPreviewProposalId] = useState<string | null>(null)
  const [selectedBlocks, setSelectedBlocks] = useState<Set<string>>(new Set())
  const [selectedTitleProposalId, setSelectedTitleProposalId] = useState<string | null>(null)
  const [selectedDocumentProposalId, setSelectedDocumentProposalId] = useState<string | null>(null)
  const [selectedAnnotations, setSelectedAnnotations] = useState<Set<string>>(new Set())
  const [changeSummary, setChangeSummary] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [commitError, setCommitError] = useState<string | null>(null)
  const [problemBlockIds, setProblemBlockIds] = useState<Set<string>>(() => new Set())
  const [previewMode, setPreviewMode] = useState<PreviewMode>('release')
  const [previewDisplay, setPreviewDisplay] = useState<PreviewDisplay>('diff')
  const [changeFilter, setChangeFilter] = useState<ChangeFilter>(null)
  const [publishOpen, setPublishOpen] = useState(false)
  const continueConflictQueueRef = useRef<string | null>(null)

  const resetKey = [
    open,
    initialBlockId ?? '',
    initialScope ?? '',
    committableBlockIds.join(','),
    scopeGroups.title.map((proposal) => proposal.id).join(','),
    documentProposal?.id ?? '',
    [...documentSettledBlockIds].join(','),
  ].join(':')

  useEffect(() => {
    if (!open) return
    const selectDocumentProposal = Boolean(documentProposal && !documentProposalStale)
    const documentOccupiedBlockIds = selectDocumentProposal
      ? documentSettledBlockIds
      : new Set<string>()
    setSelectedBlocks(
      new Set(committableBlockIds.filter((id) => !documentOccupiedBlockIds.has(id))),
    )
    setSelectedTitleProposalId(titleProposal?.id ?? null)
    setSelectedDocumentProposalId(selectDocumentProposal ? documentProposal!.id : null)
    setSelectedAnnotations(new Set())
    setChangeSummary('')
    setCommitError(null)
    setProblemBlockIds(new Set())
    setPublishOpen(false)
    const requestedKey = initialBlockId
      ? blockViewKey(initialBlockId)
      : initialScope === 'document'
        ? scopeViewKey(initialScope)
        : null
    const requestedConflict = initialBlockId && contendedBlockIds.has(initialBlockId)
      ? {
          key: blockViewKey(initialBlockId),
          proposals:
            authoritativeBlockContentions.get(initialBlockId) ??
            blockGroups.get(initialBlockId) ??
            [],
        }
      : initialScope === 'document' && contendedScopes.has(initialScope)
        ? {
            key: scopeViewKey(initialScope),
            proposals:
              authoritativeScopeContentions.get(initialScope) ?? scopeGroups[initialScope],
          }
        : null
    const pendingDecisionId = continueConflictQueueRef.current
    const shouldContinue = Boolean(
      pendingDecisionId && !proposals.some((proposal) => proposal.id === pendingDecisionId),
    )
    const nextConflict = shouldContinue ? firstConflictTarget : requestedConflict
    if (shouldContinue) continueConflictQueueRef.current = null
    setViewKey(nextConflict?.key ?? null)
    setFocusedCandidateKey(nextConflict ? null : requestedKey)
    setFocusRequest((value) => value + 1)
    setConflictPreviewProposalId(nextConflict?.proposals[0]?.id ?? null)
    setPreviewMode(nextConflict ? 'candidates' : 'release')
    setPreviewDisplay('diff')
    setChangeFilter(nextConflict ? 'contended' : shouldContinue ? 'selected' : null)
    // resetKey deliberately captures proposal changes after a contention decision.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey])

  const conversationById = useMemo(
    () => new Map(conversations.map((conversation) => [conversation.id, conversation])),
    [conversations],
  )
  const blockById = useMemo(() => new Map(blocks.map((block) => [block.id, block])), [blocks])
  function sourceLabel(proposal: BlockProposal) {
    const conversation = proposal.conversation_id
      ? conversationById.get(proposal.conversation_id)
      : null
    return conversation
      ? conversationTitle(conversation, t('conv.untitled'))
      : t('proposal.source.missing')
  }

  function toggleBlock(blockId: string) {
    const selecting = !selectedBlocks.has(blockId)
    if (
      selecting &&
      selectedDocumentProposalId &&
      documentSettledBlockIds.has(blockId)
    ) {
      setSelectedDocumentProposalId(null)
    }
    setSelectedBlocks((previous) => {
      const next = new Set(previous)
      if (next.has(blockId)) next.delete(blockId)
      else next.add(blockId)
      return next
    })
  }

  function toggleDocumentProposal(proposalId: string) {
    if (staleDocumentProposalIds.has(proposalId)) return
    if (selectedDocumentProposalId === proposalId) {
      setSelectedDocumentProposalId(null)
      return
    }
    setSelectedBlocks((previous) =>
      new Set([...previous].filter((id) => !documentSettledBlockIds.has(id))),
    )
    setSelectedDocumentProposalId(proposalId)
  }

  async function rebase(proposalId: string) {
    setBusy(`rebase:${proposalId}`)
    setCommitError(null)
    try {
      await onRebase(proposalId)
      setSelectedDocumentProposalId(null)
    } catch (error) {
      setCommitError(
        error instanceof ApiError
          ? error.summary
          : error instanceof Error
            ? error.message
            : t('proposal.documentStale.rebaseFailed'),
      )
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

  async function decide(proposalId: string) {
    setBusy(`decide:${proposalId}`)
    continueConflictQueueRef.current = proposalId
    try {
      await onDecide(proposalId)
    } catch (error) {
      continueConflictQueueRef.current = null
      throw error
    } finally {
      setBusy(null)
    }
  }

  async function discuss(list: BlockProposal[]) {
    setBusy('discuss')
    try {
      await onDiscuss(list)
      if (presentation === 'dialog') onOpenChange(false)
    } finally {
      setBusy(null)
    }
  }

  const selectedBlockProposals = useMemo(
    () =>
      [...selectedBlocks]
        .map((id) => blockGroups.get(id)?.[0])
        .filter((proposal): proposal is BlockProposal => Boolean(proposal)),
    [selectedBlocks, blockGroups],
  )
  const selectedTitleProposal =
    scopeGroups.title.find((proposal) => proposal.id === selectedTitleProposalId) ?? null
  const selectedProposalList = [
    ...selectedBlockProposals,
    ...(selectedTitleProposal ? [selectedTitleProposal] : []),
    ...(selectedDocumentProposalId && documentProposal && !documentProposalStale
      ? [documentProposal]
      : []),
  ]
  const selectedCount = selectedProposalList.length
  const sourceConversationIds = new Set(
    selectedProposalList.map((proposal) => proposal.conversation_id).filter(Boolean),
  )
  const sourceConversationId =
    sourceConversationIds.size === 1 ? ([...sourceConversationIds][0] as string) : null

  async function commit() {
    if (selectedCount === 0) return
    setBusy('commit')
    setCommitError(null)
    setProblemBlockIds(new Set())
    try {
      const input: ProposalCommitDraft = {
        base_revision_id: baseRevisionId,
        block_ids: [...selectedBlocks],
        confirm_annotation_ids: [...selectedAnnotations],
        source_conversation_id: sourceConversationId,
        change_summary: changeSummary.trim() || null,
      }
      if (selectedDocumentProposalId) input.document_proposal_id = selectedDocumentProposalId
      if (!selectedTitleProposal && scopeGroups.title.length > 0) input.title = documentTitle
      if (selectedTitleProposal && scopeGroups.title.length > 1) {
        await onDecide(selectedTitleProposal.id, { silent: true })
      }
      await onCommit(input)
      onOpenChange(false)
    } catch (error) {
      if (error instanceof ApiError) {
        const rawBlockIds =
          error.details && typeof error.details === 'object' && !Array.isArray(error.details)
            ? (error.details as Record<string, unknown>).block_ids
            : null
        const blockIds = Array.isArray(rawBlockIds)
          ? rawBlockIds.filter((id): id is string => typeof id === 'string')
          : []
        const labels = blockIds.map((id) => {
          const index = blocks.findIndex((block) => block.id === id)
          return index >= 0 ? t('proposal.block', { n: index + 1 }) : id
        })
        setProblemBlockIds(new Set(blockIds))
        if (error.code === 'stale_block_proposal') {
          setSelectedBlocks((previous) =>
            new Set([...previous].filter((id) => !blockIds.includes(id))),
          )
          setCommitError(t('proposal.review.staleBlocks', { blocks: labels.join(', ') }))
        } else if (error.code === 'conflicting_commit') {
          setCommitError(t('proposal.review.conflictingBlocks', { blocks: labels.join(', ') }))
        } else {
          if (error.code === 'stale_proposal') setSelectedDocumentProposalId(null)
          setCommitError(error.summary)
        }
      }
    } finally {
      setBusy(null)
    }
  }

  const candidates = useMemo<Candidate[]>(() => {
    const result: Candidate[] = []
    if (scopeGroups.document.length > 0) {
      result.push({
        key: scopeViewKey('document'),
        sequence: 0,
        scope: 'document',
        blockId: null,
        blockNumber: null,
        proposals: scopeGroups.document,
        contended: contendedScopes.has('document'),
        selected:
          !documentProposalStale && selectedDocumentProposalId === documentProposal?.id,
        stale: documentProposalStale,
        problem: false,
      })
    }
    blocks.forEach((block, index) => {
      const list = blockGroups.get(block.id)
      if (!list?.length) return
      result.push({
        key: blockViewKey(block.id),
        sequence: 0,
        scope: 'block',
        blockId: block.id,
        blockNumber: index + 1,
        proposals: list,
        contended: contendedBlockIds.has(block.id),
        selected: selectedBlocks.has(block.id),
        stale: false,
        problem: problemBlockIds.has(block.id),
      })
    })
    return result.map((candidate, index) => ({ ...candidate, sequence: index + 1 }))
  }, [
    blocks,
    blockGroups,
    contendedBlockIds,
    contendedScopes,
    documentProposal?.id,
    documentProposalStale,
    problemBlockIds,
    scopeGroups,
    selectedBlocks,
    selectedDocumentProposalId,
  ])

  const filteredCandidates = candidates.filter((candidate) => {
    if (changeFilter === 'selected') return candidate.selected
    if (changeFilter === 'deferred') return !candidate.selected && !candidate.contended
    if (changeFilter === 'contended') return candidate.contended
    return true
  })
  const deferredCount = candidates.filter(
    (candidate) => !candidate.selected && !candidate.contended,
  ).length
  const candidateSelectedCount = candidates.filter((candidate) => candidate.selected).length
  const totalContentions = contendedBlockIds.size + contendedScopes.size
  const focusedCandidate =
    candidates.find((candidate) => candidate.key === focusedCandidateKey) ?? null

  const viewed = useMemo(() => {
    if (!viewKey) return null
    if (viewKey.startsWith('block:')) {
      const blockId = viewKey.slice('block:'.length)
      return {
        scope: 'block' as const,
        blockId,
        proposals: authoritativeBlockContentions.get(blockId) ?? blockGroups.get(blockId) ?? [],
        contended: contendedBlockIds.has(blockId),
      }
    }
    const scope = viewKey.slice('scope:'.length) as Exclude<ProposalScope, 'block'>
    return {
      scope,
      blockId: null,
      proposals: authoritativeScopeContentions.get(scope) ?? scopeGroups[scope],
      contended: contendedScopes.has(scope),
    }
  }, [
    viewKey,
    authoritativeBlockContentions,
    authoritativeScopeContentions,
    blockGroups,
    scopeGroups,
    contendedBlockIds,
    contendedScopes,
  ])
  const activeConflictCandidate =
    changeFilter === 'contended' && viewed?.contended
      ? candidates.find((candidate) => candidate.key === viewKey) ?? null
      : null
  const conflictPreviewProposal =
    activeConflictCandidate?.proposals.find(
      (proposal) => proposal.id === conflictPreviewProposalId,
    ) ?? null

  function openConflict(candidate: Candidate) {
    setChangeFilter('contended')
    setFocusedCandidateKey(null)
    setViewKey(candidate.key)
    setConflictPreviewProposalId(candidate.proposals[0]?.id ?? null)
    setPreviewMode('candidates')
  }

  function filterChanges(filter: ChangeFilter) {
    setChangeFilter(filter)
    setViewKey(null)
    setConflictPreviewProposalId(null)
    if (filter === 'contended') {
      const first = candidates.find((candidate) => candidate.contended)
      if (first) openConflict(first)
    }
  }

  function focusCandidate(candidate: Candidate) {
    if (candidate.contended) {
      openConflict(candidate)
      return
    }
    setViewKey(null)
    setConflictPreviewProposalId(null)
    setFocusedCandidateKey(candidate.key)
    setFocusRequest((value) => value + 1)
    setPreviewMode(candidate.selected ? 'release' : 'candidates')
  }

  function toggleCandidateSelection(candidate: Candidate) {
    if (candidate.stale) return
    if (candidate.contended) {
      openConflict(candidate)
      return
    }
    focusCandidate(candidate)
    setPreviewMode(candidate.selected ? 'candidates' : 'release')
    if (candidate.scope === 'block' && candidate.blockId) {
      toggleBlock(candidate.blockId)
    } else if (candidate.scope === 'document' && documentProposal) {
      toggleDocumentProposal(documentProposal.id)
    }
  }

  const selectedDocumentProposal =
    selectedDocumentProposalId &&
    documentProposal?.id === selectedDocumentProposalId &&
    !documentProposalStale
      ? documentProposal
      : null
  const releaseBlocks = useMemo(() => {
    const preview = previewProposalSelection(
      blocks,
      selectedDocumentProposal,
      selectedBlockProposals,
    )
    if (preview) return preview
    if (!selectedDocumentProposal) return []
    return [
      {
        id: selectedDocumentProposal.id,
        position: 0,
        actor_id: selectedDocumentProposal.actor_id,
        content: selectedDocumentProposal.content,
      },
    ]
  }, [blocks, selectedBlockProposals, selectedDocumentProposal])
  const unconfirmedAnnotations = annotations.filter((item) => item.confirmed_at === null)
  const reviewTitle = t('proposal.assembly.title')
  const reviewDescription = t('proposal.assembly.desc', { title: documentTitle })
  const localPreviewCandidate =
    previewMode === 'candidates' &&
    focusedCandidate &&
    !focusedCandidate.stale &&
    !focusedCandidate.selected &&
    !focusedCandidate.contended
      ? focusedCandidate
      : null
  const toolbarProposal = focusedCandidate?.proposals[0] ?? null
  const toolbarChangeKinds = useMemo(() => {
    if (!focusedCandidate || !toolbarProposal || focusedCandidate.stale) return []
    let kinds: BlockChangeKind[] = []
    if (focusedCandidate.scope === 'block' && focusedCandidate.blockId) {
      const original = blockById.get(focusedCandidate.blockId)
      if (original) {
        kinds = computeDocDiff(
          [original],
          [{ ...original, content: toolbarProposal.content }],
        ).map((change) => change.change)
      }
    } else if (focusedCandidate.scope === 'document') {
      kinds =
        documentProposalDiff(blocks, toolbarProposal)?.changes.map(
          (change) => change.change,
        ) ?? []
    }
    return [...new Set(kinds.filter((kind) => kind !== 'unchanged'))]
  }, [blockById, blocks, focusedCandidate, toolbarProposal])
  const previewDisplayToggle = (
    <button
      type="button"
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
        'order-last ml-auto inline-flex h-6 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-border bg-card transition-colors hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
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
    scopeGroups.title.length > 0 ? (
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
            value={selectedTitleProposalId ?? 'original'}
            onValueChange={(value) =>
              setSelectedTitleProposalId(value === 'original' ? null : value)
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
            {scopeGroups.title.map((proposal) => (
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
  const toolbarContext =
    focusedCandidate && toolbarProposal ? (
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {previewDisplayToggle}
        <button
          type="button"
          aria-pressed={focusedCandidate.selected}
          aria-label={
            focusedCandidate.selected
              ? t('proposal.assembly.deferAction')
              : t('proposal.assembly.includeAction')
          }
          title={
            focusedCandidate.selected
              ? t('proposal.assembly.deferAction')
              : t('proposal.assembly.includeAction')
          }
          disabled={Boolean(busy)}
          onClick={() => toggleCandidateSelection(focusedCandidate)}
          className={cn(
            'order-last inline-flex h-6 shrink-0 cursor-pointer items-center overflow-hidden rounded-full border border-border bg-card transition-colors hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50',
            focusedCandidate.selected ? 'text-primary' : 'text-muted-foreground hover:text-heading',
          )}
        >
          <span className="inline-flex size-6 shrink-0 items-center justify-center">
            {focusedCandidate.selected ? (
              <Check className="size-3.5" aria-hidden="true" />
            ) : (
              <Clock3 className="size-3.5" aria-hidden="true" />
            )}
          </span>
          {toolbarChangeKinds.map((kind) => (
            <span
              key={kind}
              role="img"
              aria-label={t(`doc.diff.${kind}`)}
              className={cn(
                'inline-flex h-full w-7 items-center justify-center gap-px border-l font-mono text-[0.72rem] font-black',
                kind === 'added'
                  ? 'border-success/20'
                  : kind === 'removed'
                    ? 'border-danger/20'
                    : kind === 'modified'
                      ? 'border-warning/20'
                      : 'border-accent/20',
              )}
            >
              {kind === 'moved' ? (
                <span aria-hidden="true" style={{ color: 'var(--accent)' }}>
                  ↕
                </span>
              ) : (
                <>
                  <span
                    aria-hidden="true"
                    style={{ color: kind === 'removed' ? 'var(--danger)' : 'var(--success)' }}
                  >
                    {kind === 'removed' ? '-' : '+'}
                  </span>
                  <span
                    aria-hidden="true"
                    style={{ color: kind === 'added' ? 'var(--success)' : 'var(--danger)' }}
                  >
                    {kind === 'added' ? '+' : '-'}
                  </span>
                </>
              )}
            </span>
          ))}
        </button>
        {titleSelector}
      </div>
    ) : (
      <div className="flex min-w-0 items-center gap-2">
        {titleSelector}
        {previewDisplayToggle}
      </div>
    )
  const selectedConflictVersion = conflictPreviewProposal
    ? (activeConflictCandidate?.proposals.findIndex(
        (proposal) => proposal.id === conflictPreviewProposal.id,
      ) ?? -1) + 1
    : 0
  const toolbarActions = focusedCandidate?.stale && toolbarProposal ? (
    <Button
      variant="primary"
      size="sm"
      className={cn(
        toolbarActionButtonClassName,
        'border-primary bg-primary text-primary-foreground hover:bg-primary-hover hover:text-primary-foreground',
      )}
      loading={busy === `rebase:${toolbarProposal.id}`}
      disabled={Boolean(busy)}
      onClick={() => void rebase(toolbarProposal.id)}
    >
      <RefreshCw />
      {t('proposal.documentStale.rebase')}
    </Button>
  ) : activeConflictCandidate ? (
    <>
      <Button
        variant="secondary"
        size="sm"
        className={cn(
          toolbarActionButtonClassName,
          'w-8 px-0 text-muted-foreground hover:text-heading',
        )}
        aria-label={t('proposal.assembly.resolveAi')}
        title={t('proposal.assembly.resolveAi')}
        aria-busy={busy === 'discuss'}
        disabled={Boolean(busy)}
        onClick={() => void discuss(activeConflictCandidate.proposals)}
      >
        {busy === 'discuss' ? <LoaderCircle className="animate-spin" /> : <Sparkles />}
      </Button>
      <Button
        variant="primary"
        size="sm"
        className={cn(
          toolbarActionButtonClassName,
          'border-primary bg-primary text-primary-foreground hover:bg-primary-hover hover:text-primary-foreground',
        )}
        aria-label={
          conflictPreviewProposal
            ? t('proposal.assembly.adoptVersion', { n: selectedConflictVersion })
            : t('proposal.assembly.selectVersion')
        }
        title={
          conflictPreviewProposal
            ? t('proposal.assembly.adoptVersion', { n: selectedConflictVersion })
            : t('proposal.assembly.selectVersion')
        }
        loading={busy === `decide:${conflictPreviewProposal?.id}`}
        disabled={!conflictPreviewProposal || Boolean(busy)}
        onClick={() => conflictPreviewProposal && void decide(conflictPreviewProposal.id)}
      >
        <Check />
        {t('proposal.assembly.adoptAction')}
      </Button>
    </>
  ) : changeFilter === 'contended' ? (
    <Button
      variant="secondary"
      size="sm"
      className={cn(toolbarActionButtonClassName, 'text-muted-foreground')}
      disabled
    >
      <AlertTriangle />
      {t('proposal.assembly.selectConflict')}
    </Button>
  ) : (
    <Button
      variant="primary"
      size="sm"
      className={cn(
        toolbarActionButtonClassName,
        'border-primary bg-primary text-primary-foreground hover:bg-primary-hover hover:text-primary-foreground',
      )}
      loading={busy === 'commit'}
      disabled={selectedCount === 0 || Boolean(busy)}
      onClick={() => setPublishOpen(true)}
    >
      <GitCommitHorizontal />
      {t('proposal.assembly.publishAction')}
    </Button>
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
          selectedCount={candidateSelectedCount}
          deferredCount={deferredCount}
          contentionCount={totalContentions}
          filter={changeFilter}
          busy={Boolean(busy)}
          sourceLabel={sourceLabel}
          focusedCandidateKey={focusedCandidateKey}
          activeConflict={activeConflictCandidate}
          conflictPreviewProposalId={conflictPreviewProposalId}
          onFilter={filterChanges}
          onBackToConflicts={() => {
            setViewKey(null)
            setConflictPreviewProposalId(null)
          }}
          onPreviewConflictProposal={(proposalId) => {
            setConflictPreviewProposalId(proposalId)
            setPreviewMode('candidates')
          }}
          onToggle={toggleCandidateSelection}
          onFocus={focusCandidate}
          onDiscuss={(candidate) => void discuss(candidate.proposals)}
          onRebase={(proposalId) => void rebase(proposalId)}
          onBack={() => onOpenChange(false)}
        />

        <main
          className="flex min-h-0 flex-col overflow-hidden bg-background"
        >
          {presentation === 'page' ? (
            <ProposalReviewToolbar context={toolbarContext} actions={toolbarActions} />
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
          <div className="min-h-0 flex-1 overflow-auto bg-background">
            {localPreviewCandidate ? (
              <ProposalLocalPreview
                candidate={localPreviewCandidate}
                originalBlock={
                  localPreviewCandidate.blockId
                    ? blockById.get(localPreviewCandidate.blockId) ?? null
                    : null
                }
                baseBlocks={blocks}
                display={previewDisplay}
              />
            ) : (
              <RevisionPreview
                mode={previewMode}
                display={previewDisplay}
                baseBlocks={blocks}
                releaseBlocks={releaseBlocks}
                blockGroups={blockGroups}
                selectedBlocks={selectedBlocks}
                focusedCandidate={focusedCandidate}
                focusRequest={focusRequest}
                conflictPreviewProposal={conflictPreviewProposal}
                conflictPreviewScope={activeConflictCandidate?.scope ?? null}
                conflictPreviewBlockId={activeConflictCandidate?.blockId ?? null}
                selectedDocumentProposal={selectedDocumentProposal}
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
    </ProposalReviewFrame>
  )
}

function CandidateRail({
  title,
  candidates,
  selectedCount,
  deferredCount,
  contentionCount,
  filter,
  busy,
  sourceLabel,
  focusedCandidateKey,
  activeConflict,
  conflictPreviewProposalId,
  onFilter,
  onBackToConflicts,
  onPreviewConflictProposal,
  onToggle,
  onFocus,
  onDiscuss,
  onRebase,
  onBack,
}: {
  title: ReactNode
  candidates: Candidate[]
  selectedCount: number
  deferredCount: number
  contentionCount: number
  filter: ChangeFilter
  busy: boolean
  sourceLabel: (proposal: BlockProposal) => string
  focusedCandidateKey: string | null
  activeConflict: Candidate | null
  conflictPreviewProposalId: string | null
  onFilter: (filter: ChangeFilter) => void
  onBackToConflicts: () => void
  onPreviewConflictProposal: (proposalId: string) => void
  onToggle: (candidate: Candidate) => void
  onFocus: (candidate: Candidate) => void
  onDiscuss: (candidate: Candidate) => void
  onRebase: (proposalId: string) => void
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
        <div className="flex shrink-0 items-center overflow-hidden rounded-full border border-border bg-card">
          {([
            [
              'selected',
              t('proposal.assembly.filter.selected', { n: selectedCount }),
              <Check key="selected" />,
              selectedCount,
            ],
            [
              'deferred',
              t('proposal.assembly.filter.deferred', { n: deferredCount }),
              <Clock3 key="deferred" />,
              deferredCount,
            ],
            [
              'contended',
              t('proposal.assembly.filter.contended', { n: contentionCount }),
              <AlertTriangle key="contended" />,
              contentionCount,
            ],
          ] as const).map(([value, label, icon, count]) => (
            <button
              key={value}
              type="button"
              aria-pressed={filter === value}
              aria-label={label}
              title={label}
              className={cn(
                'inline-flex h-7 min-w-8 cursor-pointer items-center justify-center gap-0.5 border-l border-border px-1.5 text-muted-foreground transition-colors first:border-l-0 hover:bg-muted/60 hover:text-heading focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-primary [&_svg]:size-3',
                filter === 'selected' &&
                  value === 'selected' &&
                  'bg-primary-soft font-semibold text-primary',
                filter === 'deferred' &&
                  value === 'deferred' &&
                  'bg-muted font-semibold text-heading',
                filter === 'contended' &&
                  value === 'contended' &&
                  'bg-warning-soft font-semibold text-warning',
              )}
              onClick={() => onFilter(filter === value ? null : value)}
            >
              {icon}
              <span className="min-w-2 text-center text-[0.58rem] leading-none font-bold text-heading">
                {count}
              </span>
            </button>
          ))}
        </div>
      </div>
      <div className="min-h-0 flex-1 space-y-1 overflow-auto p-2">
        {activeConflict ? (
          <>
            <div className="mb-2 rounded-xl border border-warning/35 bg-warning-soft/35 px-3 py-2.5">
              <div className="flex items-center gap-2 text-[0.76rem] font-semibold text-heading">
                {contentionCount > 1 ? (
                  <button
                    type="button"
                    aria-label={t('proposal.assembly.backToConflicts')}
                    title={t('proposal.assembly.backToConflicts')}
                    className="-ml-1 inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-card/70 hover:text-heading"
                    disabled={busy}
                    onClick={onBackToConflicts}
                  >
                    <ArrowLeft className="size-3.5" />
                  </button>
                ) : null}
                <AlertTriangle className="size-4 text-warning" />
                {activeConflict.scope === 'document'
                  ? t('proposal.scope.document.label')
                  : t('proposal.block', { n: activeConflict.blockNumber ?? 0 })}
                <span className="ml-auto text-[0.62rem] font-bold text-muted-foreground">
                  C{String(activeConflict.sequence).padStart(2, '0')}
                </span>
              </div>
              <p className="mt-1 text-[0.68rem] leading-relaxed text-muted-foreground">
                {t('proposal.assembly.conflictPreviewHint')}
              </p>
            </div>
            {activeConflict.proposals.map((proposal, index) => {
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
                    {selected ? (
                      <Badge variant="accent" className="ml-auto text-[0.58rem]">
                        {t('proposal.assembly.previewOnly')}
                      </Badge>
                    ) : null}
                  </span>
                  <span className="mt-1.5 line-clamp-3 pl-5 text-[0.68rem] leading-relaxed text-muted-foreground">
                    {proposal.change_summary || proposal.content}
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
              const proposal = candidate.proposals[0]
              const label =
                candidate.scope === 'document'
                  ? t('proposal.scope.document.label')
                  : t('proposal.block', { n: candidate.blockNumber ?? 0 })
              const summary = candidate.contended
                ? t('proposal.contention.count', { n: candidate.proposals.length })
                : candidate.scope === 'document'
                  ? proposal.change_summary || t('proposal.scope.document.summary')
                  : proposal.content
              return (
                <div
                  key={candidate.key}
                  ref={(element) => {
                    if (element) candidateElementsRef.current.set(candidate.key, element)
                    else candidateElementsRef.current.delete(candidate.key)
                  }}
                  className={cn(
                    'rounded-xl border px-2.5 py-2.5 transition-colors',
                    candidate.contended
                      ? 'border-warning/35 bg-warning-soft/35'
                      : candidate.selected
                        ? 'border-primary/25 bg-primary-soft/35'
                        : 'border-transparent hover:border-border hover:bg-muted/35',
                    focusedCandidateKey === candidate.key &&
                      'border-primary/50 bg-card shadow-sm ring-2 ring-primary/10',
                    candidate.stale && 'border-warning/45 bg-warning-soft/35',
                    candidate.problem && 'border-destructive/50 bg-destructive-soft/35',
                  )}
                >
                  <div className="flex items-start gap-2.5">
                    {candidate.contended || candidate.stale ? (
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
                        {candidate.scope === 'document' ? (
                          <FilePenLine className="size-3.5 text-primary" />
                        ) : (
                          <FileText className="size-3.5 text-primary" />
                        )}
                        <span className="truncate">{label}</span>
                        <span className="ml-auto text-[0.62rem] font-bold text-muted-foreground">
                          C{String(candidate.sequence).padStart(2, '0')}
                        </span>
                      </span>
                      <span className="mt-1 line-clamp-2 text-[0.7rem] leading-relaxed text-muted-foreground">
                        {candidate.stale ? t('proposal.documentStale.desc') : summary}
                      </span>
                      {!candidate.contended ? (
                        <span className="mt-1 block truncate text-[0.64rem] text-primary">
                          {sourceLabel(proposal)}
                        </span>
                      ) : null}
                    </button>
                    {candidate.stale ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={busy}
                        onClick={() => onRebase(proposal.id)}
                      >
                        <RefreshCw />
                        {t('proposal.documentStale.rebase')}
                      </Button>
                    ) : candidate.contended ? (
                      <button
                        type="button"
                        aria-label={t('proposal.assembly.mergeAiLong')}
                        title={t('proposal.assembly.mergeAiLong')}
                        className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full bg-primary-soft text-primary transition-colors hover:bg-primary-soft/65 disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:size-3.5"
                        disabled={busy}
                        onClick={() => onDiscuss(candidate)}
                      >
                        <Sparkles />
                      </button>
                    ) : null}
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
  blockGroups,
  selectedBlocks,
  focusedCandidate,
  focusRequest,
  conflictPreviewProposal,
  conflictPreviewScope,
  conflictPreviewBlockId,
  selectedDocumentProposal,
  onActiveCandidateChange,
}: {
  mode: PreviewMode
  display: PreviewDisplay
  baseBlocks: DocBlock[]
  releaseBlocks: DocBlock[]
  blockGroups: Map<string, BlockProposal[]>
  selectedBlocks: Set<string>
  focusedCandidate: Candidate | null
  focusRequest: number
  conflictPreviewProposal: BlockProposal | null
  conflictPreviewScope: ProposalScope | null
  conflictPreviewBlockId: string | null
  selectedDocumentProposal: BlockProposal | null
  onActiveCandidateChange: (candidateKey: string) => void
}) {
  const { settings } = useDocReaderSettings()
  const readerStyle = getDocumentReaderStyle(settings)
  const previewedConflict = mode === 'candidates' ? conflictPreviewProposal : null
  const blocks = useMemo(() => {
    if (!previewedConflict) return releaseBlocks
    if (conflictPreviewScope === 'document') {
      return (
        previewDocumentProposal(baseBlocks, previewedConflict) ?? [
          {
            id: previewedConflict.id,
            position: 0,
            actor_id: previewedConflict.actor_id,
            content: previewedConflict.content,
          },
        ]
      )
    }
    if (conflictPreviewScope === 'block' && conflictPreviewBlockId) {
      return previewBlockProposals(releaseBlocks, [previewedConflict])
    }
    return releaseBlocks
  }, [
    baseBlocks,
    conflictPreviewBlockId,
    conflictPreviewScope,
    previewedConflict,
    releaseBlocks,
  ])
  const fullDiff = useMemo<DocDiff>(
    () => ({ from: 0, to: 1, changes: computeDocDiff(baseBlocks, blocks) }),
    [baseBlocks, blocks],
  )
  const documentChangeBlockIds = useMemo(() => {
    if (!selectedDocumentProposal) return []
    return (
      documentProposalDiff(baseBlocks, selectedDocumentProposal)?.changes
        .filter((change) => change.change !== 'unchanged')
        .map((change) => change.block_id) ?? []
    )
  }, [baseBlocks, selectedDocumentProposal])
  const candidateKeyByBlockId = useMemo(() => {
    const result = new Map<string, string>()
    for (const blockId of documentChangeBlockIds) {
      result.set(blockId, scopeViewKey('document'))
    }
    for (const blockId of selectedBlocks) {
      if (blockGroups.has(blockId)) result.set(blockId, blockViewKey(blockId))
    }
    if (previewedConflict && conflictPreviewScope === 'block' && conflictPreviewBlockId) {
      result.set(conflictPreviewBlockId, blockViewKey(conflictPreviewBlockId))
    }
    if (previewedConflict && conflictPreviewScope === 'document') {
      const conflictDiff = documentProposalDiff(baseBlocks, previewedConflict)
      for (const change of conflictDiff?.changes ?? []) {
        if (change.change !== 'unchanged') {
          result.set(change.block_id, scopeViewKey('document'))
        }
      }
    }
    return result
  }, [
    baseBlocks,
    blockGroups,
    conflictPreviewBlockId,
    conflictPreviewScope,
    documentChangeBlockIds,
    previewedConflict,
    selectedBlocks,
  ])
  const focusBlockId = useMemo(() => {
    if (focusedCandidate?.scope === 'block') return focusedCandidate.blockId
    if (focusedCandidate?.scope === 'document') return documentChangeBlockIds[0] ?? null
    return null
  }, [documentChangeBlockIds, focusedCandidate])

  const handleActiveBlockChange = useCallback(
    (blockId: string) => {
      const candidateKey = candidateKeyByBlockId.get(blockId)
      if (candidateKey) onActiveCandidateChange(candidateKey)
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
            collapseUnchanged={display === 'diff'}
            focusBlockId={focusBlockId}
            focusRequest={focusRequest}
            onActiveBlockChange={
              handleActiveBlockChange
            }
            showUnchangedWhenNoChanges
            showChangeBadges={false}
            showChangeShells={false}
            latestOnly={display === 'latest'}
            expandableContext={display === 'diff'}
          />
        </article>
      </ReferenceResolutionProvider>
    </div>
  )
}

function ProposalLocalPreview({
  candidate,
  originalBlock,
  baseBlocks,
  display,
}: {
  candidate: Candidate
  originalBlock: DocBlock | null
  baseBlocks: DocBlock[]
  display: PreviewDisplay
}) {
  const { settings } = useDocReaderSettings()
  const proposal = candidate.proposals[0]
  const readerStyle = getDocumentReaderStyle(settings)
  const localDiff = useMemo<DocDiff | null>(() => {
    if (!proposal) return null
    if (candidate.scope === 'document') {
      const diff = documentProposalDiff(baseBlocks, proposal)
      return diff
        ? {
            ...diff,
            changes: diff.changes.filter((change) => change.change !== 'unchanged'),
          }
        : null
    }
    if (candidate.scope === 'block' && originalBlock) {
      return {
        from: 0,
        to: 1,
        changes: computeDocDiff(
          [originalBlock],
          [{ ...originalBlock, content: proposal.content }],
        ),
      }
    }
    return null
  }, [baseBlocks, candidate.scope, originalBlock, proposal])

  if (!proposal) return null

  return (
    <div className="w-full">
      <article
        className={cn(DOCUMENT_READER_SURFACE_CLASS_NAME, 'min-h-full')}
        style={readerStyle}
      >
        {localDiff ? (
          <DiffView
            diff={localDiff}
            collapseUnchanged={false}
            showChangeBadges={false}
            showChangeShells={false}
            latestOnly={display === 'latest'}
          />
        ) : (
          <ReferenceResolutionProvider sources={[{ content: proposal.content }]}>
            <BlockView block={{ content: proposal.content }} />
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
