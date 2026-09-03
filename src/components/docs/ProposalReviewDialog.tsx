import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Clock3,
  FilePenLine,
  FileText,
  GitCommitHorizontal,
  Sparkles,
  TextCursorInput,
} from 'lucide-react'
import { BlockView } from '@/components/docs/BlockView'
import { DiffView } from '@/components/docs/DiffView'
import {
  DOCUMENT_READER_SURFACE_CLASS_NAME,
  getDocumentReaderStyle,
} from '@/components/docs/documentReaderStyles'
import { ReferenceResolutionProvider } from '@/components/docs/ReferenceResolution'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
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
import { useDocReaderSettings } from '@/hooks/DocReaderSettingsContext'
import { useI18n } from '@/i18n/context'
import { conversationTitle } from '@/lib/conversations'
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
  BlockProposal,
  Contention,
  DocBlock,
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
  blocks: DocBlock[]
  actors: Actor[]
  conversations: Conversation[]
  annotations: Annotation[]
  baseRevisionId: string
  documentTitle: string
  onOpenChange: (open: boolean) => void
  onDecide: (proposalId: string) => Promise<void>
  onDiscuss: (proposals: BlockProposal[]) => Promise<void>
  onCommit: (input: ProposalCommitDraft) => Promise<void>
}

type Candidate = {
  key: string
  sequence: number
  scope: ProposalScope
  blockId: string | null
  blockNumber: number | null
  proposals: BlockProposal[]
  contended: boolean
  selected: boolean
}

type PreviewMode = 'release' | 'candidates' | 'base'
type ChangeFilter = 'selected' | 'deferred' | 'contended' | null

function ProposalReviewFrame({
  presentation,
  open,
  busy,
  title,
  description,
  headerActions,
  onOpenChange,
  children,
}: {
  presentation: 'dialog' | 'page'
  open: boolean
  busy: boolean
  title: ReactNode
  description: ReactNode
  headerActions?: ReactNode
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
        {headerActions ? <div className="px-[18px] pb-2">{headerActions}</div> : null}
        <div className="flex min-h-0 flex-1">{children}</div>
      </DialogContent>
    </Dialog>
  )
}

function ProposalReviewToolbar({
  title,
  description,
  actions,
}: {
  title: ReactNode
  description: ReactNode
  actions?: ReactNode
}) {
  return (
    <header className="flex shrink-0 flex-col justify-center gap-1 border-b border-border/60 bg-background px-5 py-4 lg:h-[6.25rem]">
      <div className="flex min-w-0 items-center gap-4">
        <h1 className="min-w-0 truncate font-serif text-[1.35rem] font-semibold text-heading">
          {title}
        </h1>
        {actions ? <div className="ml-auto shrink-0">{actions}</div> : null}
      </div>
      <p className="truncate text-sm text-muted-foreground">{description}</p>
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
  blocks,
  actors,
  conversations,
  annotations,
  baseRevisionId,
  documentTitle,
  onOpenChange,
  onDecide,
  onDiscuss,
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
        ...scopeContentions.map((item) => item.scope),
        ...(['document', 'title'] as const).filter((scope) => scopeGroups[scope].length > 1),
      ]),
    [scopeContentions, scopeGroups],
  )
  const committableBlockIds = useMemo(
    () => [...blockGroups.keys()].filter((id) => !contendedBlockIds.has(id)),
    [blockGroups, contendedBlockIds],
  )
  const titleProposal =
    !contendedScopes.has('title') && scopeGroups.title.length === 1
      ? scopeGroups.title[0]
      : null
  const documentProposal =
    !contendedScopes.has('document') && scopeGroups.document.length === 1
      ? scopeGroups.document[0]
      : null
  const documentSettledBlockIds = useMemo(
    () => documentProposalSettledBlockIds(documentProposal),
    [documentProposal],
  )
  const firstConflictTarget = useMemo(() => {
    for (const scope of ['document', 'title'] as const) {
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
  const [conflictPreviewProposalId, setConflictPreviewProposalId] = useState<string | null>(null)
  const [selectedBlocks, setSelectedBlocks] = useState<Set<string>>(new Set())
  const [selectedTitle, setSelectedTitle] = useState(false)
  const [selectedDocumentProposalId, setSelectedDocumentProposalId] = useState<string | null>(null)
  const [selectedAnnotations, setSelectedAnnotations] = useState<Set<string>>(new Set())
  const [changeSummary, setChangeSummary] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [previewMode, setPreviewMode] = useState<PreviewMode>('release')
  const [changeFilter, setChangeFilter] = useState<ChangeFilter>(null)
  const [publishOpen, setPublishOpen] = useState(false)
  const continueConflictQueueRef = useRef<string | null>(null)

  const resetKey = [
    open,
    initialBlockId ?? '',
    initialScope ?? '',
    committableBlockIds.join(','),
    titleProposal?.id ?? '',
    documentProposal?.id ?? '',
  ].join(':')

  useEffect(() => {
    if (!open) return
    setSelectedBlocks(new Set(committableBlockIds))
    setSelectedTitle(Boolean(titleProposal))
    // Whole-document rewrites stay opt-in because they replace the block staging set.
    setSelectedDocumentProposalId(null)
    setSelectedAnnotations(new Set())
    setChangeSummary('')
    setPublishOpen(false)
    const requestedKey = initialBlockId
      ? blockViewKey(initialBlockId)
      : initialScope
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
      : initialScope && contendedScopes.has(initialScope)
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
    setViewKey(nextConflict?.key ?? requestedKey)
    setConflictPreviewProposalId(nextConflict?.proposals[0]?.id ?? null)
    setPreviewMode(nextConflict ? 'candidates' : 'release')
    setChangeFilter(nextConflict ? 'contended' : shouldContinue ? 'selected' : null)
    // resetKey deliberately captures proposal changes after a contention decision.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey])

  const actorById = useMemo(() => new Map(actors.map((actor) => [actor.id, actor])), [actors])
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

  function actorLabel(proposal: BlockProposal) {
    return actorById.get(proposal.actor_id)?.name ?? t('proposal.actor.unknown')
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
    if (selectedDocumentProposalId === proposalId) {
      setSelectedDocumentProposalId(null)
      return
    }
    setSelectedBlocks(
      (previous) => new Set([...previous].filter((id) => !documentSettledBlockIds.has(id))),
    )
    setSelectedDocumentProposalId(proposalId)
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
  const selectedProposalList = [
    ...selectedBlockProposals,
    ...(selectedTitle && titleProposal ? [titleProposal] : []),
    ...(selectedDocumentProposalId && documentProposal ? [documentProposal] : []),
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
    try {
      const input: ProposalCommitDraft = {
        base_revision_id: baseRevisionId,
        block_ids: [...selectedBlocks],
        confirm_annotation_ids: [...selectedAnnotations],
        source_conversation_id: sourceConversationId,
        change_summary: changeSummary.trim() || null,
      }
      if (selectedDocumentProposalId) input.document_proposal_id = selectedDocumentProposalId
      if (titleProposal && !selectedTitle) input.title = documentTitle
      await onCommit(input)
      onOpenChange(false)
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
        selected: selectedDocumentProposalId === documentProposal?.id,
      })
    }
    if (scopeGroups.title.length > 0) {
      result.push({
        key: scopeViewKey('title'),
        sequence: 0,
        scope: 'title',
        blockId: null,
        blockNumber: null,
        proposals: scopeGroups.title,
        contended: contendedScopes.has('title'),
        selected: selectedTitle,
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
      })
    })
    return result.map((candidate, index) => ({ ...candidate, sequence: index + 1 }))
  }, [
    blocks,
    blockGroups,
    contendedBlockIds,
    contendedScopes,
    documentProposal?.id,
    scopeGroups,
    selectedBlocks,
    selectedDocumentProposalId,
    selectedTitle,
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
  const totalContentions = contendedBlockIds.size + contendedScopes.size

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

  const selectedDocumentProposal =
    selectedDocumentProposalId && documentProposal?.id === selectedDocumentProposalId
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
  const releaseTitle = selectedTitle && titleProposal ? titleProposal.content : documentTitle
  const unconfirmedAnnotations = annotations.filter((item) => item.confirmed_at === null)
  const reviewTitle = t('proposal.assembly.title')
  const reviewDescription = t('proposal.assembly.desc', { title: documentTitle })
  const previewModeActions = (
    <PreviewModeSwitch
      mode={previewMode}
      onModeChange={(mode) => {
        if (!viewed?.contended) setViewKey(null)
        setPreviewMode(mode)
      }}
    />
  )

  return (
    <ProposalReviewFrame
      presentation={presentation}
      open={open}
      busy={Boolean(busy)}
      title={reviewTitle}
      description={reviewDescription}
      headerActions={previewModeActions}
      onOpenChange={onOpenChange}
    >
      <div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden lg:grid-cols-[280px_minmax(0,1fr)]">
        <CandidateRail
          candidates={filteredCandidates}
          allCount={candidates.length}
          selectedCount={selectedCount}
          deferredCount={deferredCount}
          contentionCount={totalContentions}
          filter={changeFilter}
          busy={Boolean(busy)}
          busyKey={busy}
          publishing={busy === 'commit'}
          sourceLabel={sourceLabel}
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
          onAdoptConflictProposal={(proposalId) => void decide(proposalId)}
          onToggle={(candidate) => {
            if (candidate.contended) {
              openConflict(candidate)
            } else if (candidate.scope === 'block' && candidate.blockId) {
              toggleBlock(candidate.blockId)
            } else if (candidate.scope === 'title') {
              setSelectedTitle((value) => !value)
            } else if (candidate.scope === 'document' && documentProposal) {
              toggleDocumentProposal(documentProposal.id)
            }
          }}
          onResolve={openConflict}
          onDiscuss={(candidate) => void discuss(candidate.proposals)}
          onPublish={() => setPublishOpen(true)}
          onBack={() => onOpenChange(false)}
        />

        <main
          className="flex min-h-0 flex-col overflow-hidden bg-background"
        >
          {presentation === 'page' ? (
            <ProposalReviewToolbar
              title={reviewTitle}
              description={reviewDescription}
              actions={previewModeActions}
            />
          ) : null}
          <div
            className={cn(
              'min-h-0 flex-1 overflow-auto',
              viewed && !viewed.contended
                ? 'bg-muted/50 px-4 py-4 xl:px-7'
                : 'bg-background',
            )}
          >
            {viewed && !viewed.contended ? (
              <ContentionResolver
                proposals={viewed.proposals}
                scope={viewed.scope}
                originalBlock={viewed.blockId ? blockById.get(viewed.blockId) ?? null : null}
                blocks={blocks}
                documentTitle={documentTitle}
                sourceLabel={sourceLabel}
                actorLabel={actorLabel}
                busy={busy}
                contended={viewed.contended}
                onBack={() => setViewKey(null)}
                onDecide={decide}
              />
            ) : (
              <RevisionPreview
                mode={previewMode}
                documentTitle={documentTitle}
                releaseTitle={releaseTitle}
                baseBlocks={blocks}
                releaseBlocks={releaseBlocks}
                blockGroups={blockGroups}
                contendedBlockIds={contendedBlockIds}
                selectedBlocks={selectedBlocks}
                conflictPreviewProposal={conflictPreviewProposal}
                conflictPreviewScope={activeConflictCandidate?.scope ?? null}
                conflictPreviewBlockId={activeConflictCandidate?.blockId ?? null}
                selectedDocumentProposal={selectedDocumentProposal}
                onResolveBlock={(blockId) => {
                  const candidate = candidates.find(
                    (item) => item.scope === 'block' && item.blockId === blockId,
                  )
                  if (candidate) openConflict(candidate)
                }}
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
  candidates,
  allCount,
  selectedCount,
  deferredCount,
  contentionCount,
  filter,
  busy,
  busyKey,
  publishing,
  sourceLabel,
  activeConflict,
  conflictPreviewProposalId,
  onFilter,
  onBackToConflicts,
  onPreviewConflictProposal,
  onAdoptConflictProposal,
  onToggle,
  onResolve,
  onDiscuss,
  onPublish,
  onBack,
}: {
  candidates: Candidate[]
  allCount: number
  selectedCount: number
  deferredCount: number
  contentionCount: number
  filter: ChangeFilter
  busy: boolean
  busyKey: string | null
  publishing: boolean
  sourceLabel: (proposal: BlockProposal) => string
  activeConflict: Candidate | null
  conflictPreviewProposalId: string | null
  onFilter: (filter: ChangeFilter) => void
  onBackToConflicts: () => void
  onPreviewConflictProposal: (proposalId: string) => void
  onAdoptConflictProposal: (proposalId: string) => void
  onToggle: (candidate: Candidate) => void
  onResolve: (candidate: Candidate) => void
  onDiscuss: (candidate: Candidate) => void
  onPublish: () => void
  onBack: () => void
}) {
  const { t } = useI18n()
  const selectedConflictProposal =
    activeConflict?.proposals.find((proposal) => proposal.id === conflictPreviewProposalId) ?? null
  const selectedConflictVersion = selectedConflictProposal
    ? (activeConflict?.proposals.findIndex(
        (proposal) => proposal.id === selectedConflictProposal.id,
      ) ?? -1) + 1
    : 0
  return (
    <aside className="flex min-h-0 flex-col border-r border-border/60 bg-muted/20">
      <div className="shrink-0 border-b border-border/60 px-3 py-3.5 lg:h-[6.25rem]">
        <div className="flex items-center justify-between gap-2 px-1">
          <Button
            variant="secondary"
            size="icon"
            className="shrink-0"
            aria-label={t('proposal.reference.back')}
            title={t('proposal.reference.back')}
            disabled={busy}
            onClick={onBack}
          >
            <ArrowLeft />
          </Button>
          <h2 className="text-sm font-semibold text-heading">{t('proposal.assembly.candidates')}</h2>
          <Badge variant="accent" className="ml-auto ring-1 ring-primary/15">
            {allCount}
          </Badge>
        </div>
        <div className="mt-3 grid grid-cols-3 gap-1.5">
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
                'inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-full border border-border bg-card text-muted-foreground transition-colors hover:text-heading [&_svg]:size-3.5',
                filter === 'selected' &&
                  value === 'selected' &&
                  'border-primary/30 bg-primary-soft font-semibold text-primary',
                filter === 'deferred' &&
                  value === 'deferred' &&
                  'border-border-strong bg-muted font-semibold text-heading',
                filter === 'contended' &&
                  value === 'contended' &&
                  'border-warning/35 bg-warning-soft font-semibold text-warning',
              )}
              onClick={() => onFilter(filter === value ? null : value)}
            >
              {icon}
              <span className="min-w-4 rounded-full bg-card/80 px-1 py-0.5 text-center text-[0.6rem] leading-none font-bold text-heading">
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
                  : activeConflict.scope === 'title'
                    ? t('proposal.scope.title.label')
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
                  : candidate.scope === 'title'
                    ? t('proposal.scope.title.label')
                    : t('proposal.block', { n: candidate.blockNumber ?? 0 })
              const summary = candidate.contended
                ? t('proposal.contention.count', { n: candidate.proposals.length })
                : candidate.scope === 'document'
                  ? proposal.change_summary || t('proposal.scope.document.summary')
                  : proposal.content
              return (
                <div
                  key={candidate.key}
                  className={cn(
                    'rounded-xl border px-2.5 py-2.5 transition-colors',
                    candidate.contended
                      ? 'border-warning/35 bg-warning-soft/35'
                      : candidate.selected
                        ? 'border-primary/25 bg-primary-soft/35'
                        : 'border-transparent hover:border-border hover:bg-muted/35',
                  )}
                >
                  <div className="flex items-start gap-2.5">
                    {candidate.contended ? (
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
                      className="min-w-0 flex-1 cursor-pointer text-left"
                      onClick={() =>
                        candidate.contended ? onResolve(candidate) : onToggle(candidate)
                      }
                    >
                      <span className="flex items-center gap-1.5 text-[0.78rem] font-semibold text-heading">
                        {candidate.scope === 'document' ? (
                          <FilePenLine className="size-3.5 text-primary" />
                        ) : candidate.scope === 'title' ? (
                          <TextCursorInput className="size-3.5 text-primary" />
                        ) : (
                          <FileText className="size-3.5 text-primary" />
                        )}
                        <span className="truncate">{label}</span>
                        <span className="ml-auto text-[0.62rem] font-bold text-muted-foreground">
                          C{String(candidate.sequence).padStart(2, '0')}
                        </span>
                      </span>
                      <span className="mt-1 line-clamp-2 text-[0.7rem] leading-relaxed text-muted-foreground">
                        {summary}
                      </span>
                      {!candidate.contended ? (
                        <span className="mt-1 block truncate text-[0.64rem] text-primary">
                          {sourceLabel(proposal)}
                        </span>
                      ) : null}
                    </button>
                    {candidate.contended ? (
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
      <div className="shrink-0 border-t border-border bg-muted/25 p-3">
        {activeConflict ? (
          <div className="space-y-2">
            <Button
              variant="secondary"
              className="w-full"
              loading={busyKey === 'discuss'}
              disabled={busy}
              onClick={() => onDiscuss(activeConflict)}
            >
              <Sparkles />
              {t('proposal.assembly.resolveAi')}
            </Button>
            <Button
              variant="primary"
              className="w-full"
              loading={busyKey === `decide:${selectedConflictProposal?.id}`}
              disabled={!selectedConflictProposal || busy}
              onClick={() =>
                selectedConflictProposal && onAdoptConflictProposal(selectedConflictProposal.id)
              }
            >
              <Check />
              {selectedConflictProposal
                ? t('proposal.assembly.adoptVersion', { n: selectedConflictVersion })
                : t('proposal.assembly.selectVersion')}
            </Button>
          </div>
        ) : filter === 'contended' ? (
          <Button variant="primary" className="w-full" disabled>
            <AlertTriangle />
            {t('proposal.assembly.selectConflict')}
          </Button>
        ) : (
          <Button
            variant="primary"
            className="w-full"
            loading={publishing}
            disabled={selectedCount === 0 || busy}
            onClick={onPublish}
          >
            <GitCommitHorizontal />
            {t('proposal.assembly.publish', { n: selectedCount })}
          </Button>
        )}
      </div>
    </aside>
  )
}

function PreviewModeSwitch({
  mode,
  onModeChange,
}: {
  mode: PreviewMode
  onModeChange: (mode: PreviewMode) => void
}) {
  const { t } = useI18n()
  return (
    <div className="flex shrink-0 rounded-full border border-border bg-muted p-0.5">
      {([
        ['release', t('proposal.assembly.view.release')],
        ['candidates', t('proposal.assembly.view.candidates')],
        ['base', t('proposal.assembly.view.base')],
      ] as const).map(([value, label]) => (
        <button
          key={value}
          type="button"
          aria-pressed={mode === value}
          title={t(`proposal.assembly.viewHint.${value}`)}
          className={cn(
            'cursor-pointer whitespace-nowrap rounded-full px-3 py-1.5 text-[0.82rem] text-muted-foreground transition-colors hover:text-heading',
            mode === value && 'bg-card font-semibold text-heading shadow-sm',
          )}
          onClick={() => onModeChange(value)}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

function RevisionPreview({
  mode,
  documentTitle,
  releaseTitle,
  baseBlocks,
  releaseBlocks,
  blockGroups,
  contendedBlockIds,
  selectedBlocks,
  conflictPreviewProposal,
  conflictPreviewScope,
  conflictPreviewBlockId,
  selectedDocumentProposal,
  onResolveBlock,
}: {
  mode: PreviewMode
  documentTitle: string
  releaseTitle: string
  baseBlocks: DocBlock[]
  releaseBlocks: DocBlock[]
  blockGroups: Map<string, BlockProposal[]>
  contendedBlockIds: Set<string>
  selectedBlocks: Set<string>
  conflictPreviewProposal: BlockProposal | null
  conflictPreviewScope: ProposalScope | null
  conflictPreviewBlockId: string | null
  selectedDocumentProposal: BlockProposal | null
  onResolveBlock: (blockId: string) => void
}) {
  const { t } = useI18n()
  const { settings } = useDocReaderSettings()
  const readerStyle = getDocumentReaderStyle(settings)
  const previewedConflict = mode === 'candidates' ? conflictPreviewProposal : null
  const blocks = useMemo(() => {
    if (mode === 'base') return baseBlocks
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
    mode,
    previewedConflict,
    releaseBlocks,
  ])
  const title =
    mode === 'base'
      ? documentTitle
      : previewedConflict && conflictPreviewScope === 'title'
        ? previewedConflict.content
        : releaseTitle
  const displayedDocumentProposal =
    previewedConflict && conflictPreviewScope === 'document'
      ? previewedConflict
      : selectedDocumentProposal
  const selectedDocumentChanges = useMemo(() => {
    if (!displayedDocumentProposal) return new Set<string>()
    const diff = documentProposalDiff(baseBlocks, displayedDocumentProposal)
    return new Set(
      diff?.changes
        .filter((change) => change.change !== 'unchanged')
        .map((change) => change.block_id) ?? [],
    )
  }, [baseBlocks, displayedDocumentProposal])

  return (
    <div className="w-full">
      <ReferenceResolutionProvider sources={blocks}>
        <article
          className={cn(DOCUMENT_READER_SURFACE_CLASS_NAME, 'min-h-full')}
          style={readerStyle}
        >
          <div className="mb-9 flex items-start gap-3">
            <h1 className="m-0 flex-1 font-serif text-[1.75rem] font-bold text-heading">{title}</h1>
            {mode !== 'base' && title !== documentTitle ? (
              <Badge variant="accent">{t('proposal.scope.title.label')}</Badge>
            ) : null}
          </div>
          <div className="space-y-3">
            {blocks.map((block) => {
            const group = blockGroups.get(block.id)
            const contended = contendedBlockIds.has(block.id)
            const selected = selectedBlocks.has(block.id)
            const changedByDocument = selectedDocumentChanges.has(block.id)
            const showDeferredCandidate =
              mode === 'candidates' && Boolean(group?.length) && !selected && !contended
            const renderBlock = showDeferredCandidate
              ? { ...block, content: group?.[0]?.content ?? block.content }
              : block
            const marked =
              mode !== 'base' && (selected || changedByDocument || showDeferredCandidate || contended)
            return (
              <section
                key={block.id}
                className={cn(
                  'relative rounded-lg border-l-[3px] border-transparent px-4 py-1',
                  marked && selected && 'border-primary bg-primary-soft/25',
                  marked && changedByDocument && 'border-success bg-success-soft/25',
                  marked && showDeferredCandidate && 'border-dashed border-warning bg-warning-soft/20',
                  marked && contended && 'border-warning bg-warning-soft/25',
                )}
              >
                {marked ? (
                  <div className="mb-1 flex items-center gap-2 font-sans text-[0.66rem]">
                    {contended ? (
                      <button
                        type="button"
                        className="inline-flex cursor-pointer items-center gap-1 font-semibold text-warning"
                        onClick={() => onResolveBlock(block.id)}
                      >
                        <AlertTriangle className="size-3" />
                        {t('proposal.contention.count', { n: group?.length ?? 0 })}
                      </button>
                    ) : (
                      <span className={showDeferredCandidate ? 'text-warning' : 'text-primary'}>
                        {showDeferredCandidate
                          ? t('proposal.assembly.notIncluded')
                          : t('proposal.assembly.included')}
                      </span>
                    )}
                  </div>
                ) : null}
                <BlockView block={renderBlock} />
              </section>
            )
            })}
          </div>
        </article>
      </ReferenceResolutionProvider>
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

function ContentionResolver({
  proposals,
  scope,
  originalBlock,
  blocks,
  documentTitle,
  sourceLabel,
  actorLabel,
  busy,
  contended,
  onBack,
  onDecide,
}: {
  proposals: BlockProposal[]
  scope: ProposalScope
  originalBlock: DocBlock | null
  blocks: DocBlock[]
  documentTitle: string
  sourceLabel: (proposal: BlockProposal) => string
  actorLabel: (proposal: BlockProposal) => string
  busy: string | null
  contended: boolean
  onBack: () => void
  onDecide: (proposalId: string) => Promise<void>
}) {
  const { t } = useI18n()
  const heading = contended
    ? t('proposal.assembly.conflictTitle', { n: proposals.length })
    : scope === 'document'
      ? t('proposal.scope.document.title')
      : scope === 'title'
        ? t('proposal.scope.title.title')
        : t('proposal.preview.title', { n: 0 })
  const description = contended
    ? t('proposal.contention.scopeDesc', { n: proposals.length })
    : t('proposal.preview.desc')
  return (
    <div className="mx-auto max-w-[980px]">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" onClick={onBack} disabled={Boolean(busy)}>
          <ArrowLeft />
          {t('proposal.assembly.back')}
        </Button>
        <div className="min-w-0">
          <h2 className="font-serif text-lg font-semibold text-heading">
            {heading}
          </h2>
          <p className="text-xs text-muted-foreground">{description}</p>
        </div>
      </div>

      {scope === 'block' && originalBlock ? (
        <section className="mb-4 rounded-xl border border-border bg-card px-4 py-3">
          <p className="mb-2 text-[0.68rem] font-bold tracking-wide text-muted-foreground uppercase">
            {t('proposal.original')}
          </p>
          <div className="doc-reader text-sm"><BlockView block={originalBlock} /></div>
        </section>
      ) : scope === 'title' ? (
        <section className="mb-4 rounded-xl border border-border bg-card px-4 py-3">
          <p className="mb-2 text-[0.68rem] font-bold tracking-wide text-muted-foreground uppercase">
            {t('proposal.original')}
          </p>
          <p className="font-semibold text-heading">{documentTitle}</p>
        </section>
      ) : null}

      <div className={cn('grid gap-3', proposals.length === 2 ? 'md:grid-cols-2' : 'xl:grid-cols-3')}>
        {proposals.map((proposal) => {
          const diff = scope === 'document' ? documentProposalDiff(blocks, proposal) : null
          return (
            <section
              key={proposal.id}
              className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-card shadow-sm"
            >
              <header className="border-b border-border bg-muted/35 px-4 py-3">
                <Badge variant="accent">{sourceLabel(proposal)}</Badge>
                <p className="mt-1 text-[0.7rem] text-muted-foreground">
                  {t('proposal.byActor', { name: actorLabel(proposal) })}
                </p>
              </header>
              <div className="doc-reader min-h-40 flex-1 overflow-auto px-4 py-3 text-[0.88rem]">
                {scope === 'title' ? (
                  <p className="font-semibold text-heading">{proposal.content}</p>
                ) : scope === 'document' ? (
                  diff ? <DiffView diff={diff} /> : <DocumentFallback content={proposal.content} />
                ) : (
                  <BlockView block={{ content: proposal.content }} />
                )}
              </div>
              {contended ? (
                <footer className="border-t border-border p-3">
                  <Button
                    variant="primary"
                    className="w-full"
                    loading={busy === `decide:${proposal.id}`}
                    disabled={Boolean(busy)}
                    onClick={() => void onDecide(proposal.id)}
                  >
                    <Check />
                    {t('proposal.adopt')}
                  </Button>
                </footer>
              ) : null}
            </section>
          )
        })}
      </div>
    </div>
  )
}

function DocumentFallback({ content }: { content: string }) {
  const { t } = useI18n()
  return (
    <div>
      <Alert variant="warning" title={t('proposal.scope.document.diffUnavailable')}>
        {t('proposal.scope.document.diffUnavailableDesc')}
      </Alert>
      <ReferenceResolutionProvider sources={[{ content }]}>
        <div className="doc-reader mt-3"><BlockView block={{ content }} /></div>
      </ReferenceResolutionProvider>
    </div>
  )
}
