import {
  useEffect,
  useMemo,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from 'react'
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  FilePenLine,
  GitCommitHorizontal,
  MessageSquarePlus,
  TextCursorInput,
} from 'lucide-react'
import { BlockView } from '@/components/docs/BlockView'
import { DiffView } from '@/components/docs/DiffView'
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
import { Field } from '@/components/ui/field'
import { Textarea } from '@/components/ui/textarea'
import { useI18n } from '@/i18n/context'
import { conversationTitle } from '@/lib/conversations'
import { documentProposalDiff } from '@/lib/documentProposal'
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
      <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-card">
        <header className="flex flex-col gap-1 border-b border-border px-[18px] pt-5 pb-4">
          <h1 className="font-serif text-[1.35rem] font-semibold text-heading">{title}</h1>
          <p className="text-sm text-muted-foreground">{description}</p>
        </header>
        {children}
      </section>
    )
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="max-w-[min(1080px,calc(100vw-32px))]">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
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
    () => new Set([
      ...contentions.map((item) => item.block_id),
      ...[...blockGroups].filter(([, list]) => list.length > 1).map(([id]) => id),
    ]),
    [contentions, blockGroups],
  )
  const contendedScopes = useMemo(
    () => new Set<Exclude<ProposalScope, 'block'>>([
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

  const [viewKey, setViewKey] = useState<string | null>(null)
  const [selectedBlocks, setSelectedBlocks] = useState<Set<string>>(new Set())
  const [selectedTitle, setSelectedTitle] = useState(false)
  const [selectedDocumentProposalId, setSelectedDocumentProposalId] = useState<string | null>(null)
  const [selectedAnnotations, setSelectedAnnotations] = useState<Set<string>>(new Set())
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [changeSummary, setChangeSummary] = useState('')
  const [busy, setBusy] = useState<string | null>(null)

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
    setViewKey(
      initialBlockId
        ? blockViewKey(initialBlockId)
        : initialScope
          ? scopeViewKey(initialScope)
          : null,
    )
    setSelectedBlocks(new Set(committableBlockIds))
    setSelectedTitle(Boolean(titleProposal))
    // A whole-document rewrite supersedes every block proposal, so it must be
    // an explicit choice even when it is the only document-scoped proposal.
    setSelectedDocumentProposalId(null)
    setSelectedAnnotations(new Set())
    setExpanded(new Set())
    setChangeSummary('')
    // resetKey deliberately captures proposal changes after a decision.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey])

  const actorById = useMemo(
    () => new Map(actors.map((actor) => [actor.id, actor])),
    [actors],
  )
  const conversationById = useMemo(
    () => new Map(conversations.map((conversation) => [conversation.id, conversation])),
    [conversations],
  )
  const blockById = useMemo(() => new Map(blocks.map((block) => [block.id, block])), [blocks])
  const blockNumber = useMemo(
    () => new Map(blocks.map((block, index) => [block.id, index + 1])),
    [blocks],
  )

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

  function toggleSet(setter: Dispatch<SetStateAction<Set<string>>>, id: string) {
    setter((previous) => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function toggleBlock(blockId: string) {
    setSelectedDocumentProposalId(null)
    toggleSet(setSelectedBlocks, blockId)
  }

  function toggleDocumentProposal(proposalId: string) {
    setSelectedDocumentProposalId((current) => {
      if (current === proposalId) return null
      setSelectedBlocks(new Set())
      return proposalId
    })
  }

  async function decide(proposalId: string) {
    setBusy(`decide:${proposalId}`)
    try {
      await onDecide(proposalId)
      setViewKey(null)
    } finally {
      setBusy(null)
    }
  }

  async function discuss(list: BlockProposal[]) {
    setBusy('discuss')
    try {
      await onDiscuss(list)
      onOpenChange(false)
    } finally {
      setBusy(null)
    }
  }

  const selectedProposalList = [
    ...[...selectedBlocks]
      .map((id) => blockGroups.get(id)?.[0])
      .filter((proposal): proposal is BlockProposal => Boolean(proposal)),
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
        confirm_annotation_ids: [...selectedAnnotations],
        source_conversation_id: sourceConversationId,
        change_summary: changeSummary.trim() || null,
      }
      if (selectedDocumentProposalId) {
        input.document_proposal_id = selectedDocumentProposalId
      } else {
        // Always send the exact block selection. Omitting block_ids would adopt
        // other singleton block proposals the reviewer did not select.
        input.block_ids = [...selectedBlocks]
      }
      // A singleton title proposal auto-rides a commit. Sending the current
      // title is the only way to leave an unchecked title proposal standing.
      if (titleProposal && !selectedTitle) input.title = documentTitle
      await onCommit(input)
      onOpenChange(false)
    } finally {
      setBusy(null)
    }
  }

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
  const totalContentions = contendedBlockIds.size + contendedScopes.size
  const heading = viewed
    ? viewed.scope === 'block'
      ? viewed.contended
        ? t('proposal.contention.title', { n: blockNumber.get(viewed.blockId) ?? 0 })
        : t('proposal.preview.title', { n: blockNumber.get(viewed.blockId) ?? 0 })
      : viewed.scope === 'document'
        ? t('proposal.scope.document.title')
        : t('proposal.scope.title.title')
    : t('proposal.review.title')
  const description = viewed
    ? viewed.contended
      ? t('proposal.contention.scopeDesc', { n: viewed.proposals.length })
      : t('proposal.preview.desc')
    : t('proposal.review.desc', { title: documentTitle })

  return (
    <ProposalReviewFrame
      presentation={presentation}
      open={open}
      busy={Boolean(busy)}
      title={heading}
      description={description}
      onOpenChange={onOpenChange}
    >
        <DialogBody className="min-h-0 space-y-4">
          {viewed ? (
            <ProposalVersions
              proposals={viewed.proposals}
              scope={viewed.scope}
              originalBlock={viewed.blockId ? blockById.get(viewed.blockId) ?? null : null}
              blocks={blocks}
              documentTitle={documentTitle}
              sourceLabel={sourceLabel}
              actorLabel={actorLabel}
              busy={busy}
              contended={viewed.contended}
              onDecide={decide}
              onDiscuss={discuss}
            />
          ) : (
            <>
              {totalContentions > 0 ? (
                <Alert variant="warning" title={t('proposal.review.contentionTitle')}>
                  {t('proposal.review.contentionAllDesc', { n: totalContentions })}
                </Alert>
              ) : null}

              <section className="overflow-hidden rounded-xl border border-border">
                <div className="border-b border-border bg-muted/45 px-4 py-3">
                  <h3 className="font-semibold text-heading">{t('proposal.review.changes')}</h3>
                  <p className="mt-0.5 text-[0.8rem] text-muted-foreground">
                    {t('proposal.review.changesHint')}
                  </p>
                </div>
                <div className="divide-y divide-border">
                  {scopeGroups.title.length > 0 ? (
                    <ScopeReviewRow
                      scope="title"
                      proposals={scopeGroups.title}
                      contended={contendedScopes.has('title')}
                      selected={selectedTitle}
                      expanded={expanded.has(scopeViewKey('title'))}
                      blocks={blocks}
                      documentTitle={documentTitle}
                      onToggle={() => setSelectedTitle((value) => !value)}
                      onExpand={() => toggleSet(setExpanded, scopeViewKey('title'))}
                      onResolve={() => setViewKey(scopeViewKey('title'))}
                    />
                  ) : null}
                  {scopeGroups.document.length > 0 ? (
                    <ScopeReviewRow
                      scope="document"
                      proposals={scopeGroups.document}
                      contended={contendedScopes.has('document')}
                      selected={selectedDocumentProposalId === documentProposal?.id}
                      expanded={expanded.has(scopeViewKey('document'))}
                      blocks={blocks}
                      documentTitle={documentTitle}
                      onToggle={() => documentProposal && toggleDocumentProposal(documentProposal.id)}
                      onExpand={() => toggleSet(setExpanded, scopeViewKey('document'))}
                      onResolve={() => setViewKey(scopeViewKey('document'))}
                    />
                  ) : null}
                  {blocks.flatMap((block, index) => {
                    const list = blockGroups.get(block.id)
                    if (!list?.length) return []
                    const contended = contendedBlockIds.has(block.id)
                    const isExpanded = expanded.has(blockViewKey(block.id))
                    const proposal = list[0]
                    return [
                      <div key={block.id} className="px-4 py-3">
                        <div className="flex items-start gap-3">
                          {contended ? (
                            <AlertTriangle className="mt-0.5 size-5 shrink-0 text-destructive" />
                          ) : (
                            <input
                              type="checkbox"
                              className="mt-1 size-4 accent-[var(--accent)]"
                              checked={selectedBlocks.has(block.id)}
                              onChange={() => toggleBlock(block.id)}
                              aria-label={t('proposal.review.selectBlock', { n: index + 1 })}
                            />
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-heading">
                                {t('proposal.block', { n: index + 1 })}
                              </span>
                              {contended ? (
                                <Badge variant="danger">{t('proposal.contention.count', { n: list.length })}</Badge>
                              ) : (
                                <Badge variant="accent">{sourceLabel(proposal)}</Badge>
                              )}
                            </div>
                            <p className="mt-1 line-clamp-2 text-[0.84rem] leading-relaxed text-muted-foreground">
                              {contended ? t('proposal.contention.pending') : proposal.content}
                            </p>
                          </div>
                          {contended ? (
                            <Button size="sm" onClick={() => setViewKey(blockViewKey(block.id))}>
                              {t('proposal.contention.go')}
                            </Button>
                          ) : (
                            <Button variant="ghost" size="sm" onClick={() => toggleSet(setExpanded, blockViewKey(block.id))}>
                              {isExpanded ? <ChevronUp /> : <ChevronDown />}
                              {isExpanded ? t('proposal.collapse') : t('proposal.expand')}
                            </Button>
                          )}
                        </div>
                        {isExpanded && !contended ? (
                          <BlockComparison original={block} proposed={proposal.content} />
                        ) : null}
                      </div>,
                    ]
                  })}
                </div>
              </section>

              <section className="overflow-hidden rounded-xl border border-border">
                <div className="border-b border-border bg-muted/45 px-4 py-3">
                  <h3 className="font-semibold text-heading">{t('proposal.review.annotations')}</h3>
                  <p className="mt-0.5 text-[0.8rem] text-muted-foreground">{t('proposal.review.annotationsHint')}</p>
                </div>
                {annotations.filter((item) => item.confirmed_at === null).length === 0 ? (
                  <p className="px-4 py-4 text-sm text-muted-foreground">{t('proposal.review.noAnnotations')}</p>
                ) : (
                  <div className="grid gap-2 p-3 sm:grid-cols-2">
                    {annotations.filter((item) => item.confirmed_at === null).map((annotation) => (
                      <label key={annotation.id} className="flex cursor-pointer items-start gap-2 rounded-lg border border-border px-3 py-2.5 hover:bg-muted/35">
                        <input
                          type="checkbox"
                          className="mt-1 size-4 accent-[var(--accent)]"
                          checked={selectedAnnotations.has(annotation.id)}
                          onChange={() => toggleSet(setSelectedAnnotations, annotation.id)}
                        />
                        <span className="min-w-0 text-[0.84rem] leading-relaxed">
                          {(annotation.body || annotation.content).trim() || t('ann.anchor.doc')}
                        </span>
                      </label>
                    ))}
                  </div>
                )}
              </section>

              <Field label={t('proposal.review.summary')} hint={t('proposal.review.summaryHint')}>
                <Textarea
                  rows={3}
                  value={changeSummary}
                  onChange={(event) => setChangeSummary(event.target.value)}
                  placeholder={t('proposal.review.summaryPlaceholder')}
                />
              </Field>
            </>
          )}
        </DialogBody>

        <DialogFooter className="items-center">
          {viewed ? (
            <Button variant="ghost" onClick={() => setViewKey(null)} disabled={Boolean(busy)}>
              {t('proposal.backToReview')}
            </Button>
          ) : (
            <>
              <span className="mr-auto text-[0.82rem] text-muted-foreground">
                {t('proposal.review.selected', { n: selectedCount })}
              </span>
              <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={Boolean(busy)}>
                {t('common.cancel')}
              </Button>
              <Button
                variant="primary"
                loading={busy === 'commit'}
                disabled={selectedCount === 0 || Boolean(busy)}
                onClick={() => void commit()}
              >
                <GitCommitHorizontal />
                {t('proposal.review.commit', { n: selectedCount })}
              </Button>
            </>
          )}
        </DialogFooter>
    </ProposalReviewFrame>
  )
}

function ScopeReviewRow({
  scope,
  proposals,
  contended,
  selected,
  expanded,
  blocks,
  documentTitle,
  onToggle,
  onExpand,
  onResolve,
}: {
  scope: Exclude<ProposalScope, 'block'>
  proposals: BlockProposal[]
  contended: boolean
  selected: boolean
  expanded: boolean
  blocks: DocBlock[]
  documentTitle: string
  onToggle: () => void
  onExpand: () => void
  onResolve: () => void
}) {
  const { t } = useI18n()
  const proposal = proposals[0]
  const diff = scope === 'document' && proposal ? documentProposalDiff(blocks, proposal) : null
  return (
    <div className="px-4 py-3">
      <div className="flex items-start gap-3">
        {contended ? (
          <AlertTriangle className="mt-0.5 size-5 shrink-0 text-destructive" />
        ) : (
          <input
            type="checkbox"
            className="mt-1 size-4 accent-[var(--accent)]"
            checked={selected}
            onChange={onToggle}
            aria-label={
              scope === 'document'
                ? t('proposal.scope.document.select')
                : t('proposal.scope.title.select')
            }
          />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            {scope === 'document' ? <FilePenLine className="size-4 text-primary" /> : <TextCursorInput className="size-4 text-primary" />}
            <span className="font-semibold text-heading">
              {scope === 'document'
                ? t('proposal.scope.document.label')
                : t('proposal.scope.title.label')}
            </span>
            {contended ? <Badge variant="danger">{t('proposal.contention.count', { n: proposals.length })}</Badge> : <Badge variant="accent">{t('proposal.scope.documentLevel')}</Badge>}
          </div>
          <p className="mt-1 line-clamp-2 text-[0.84rem] leading-relaxed text-muted-foreground">
            {contended
              ? t('proposal.contention.scopePending')
              : scope === 'title'
                ? t('proposal.scope.title.change', { from: documentTitle, to: proposal.content })
                : proposal.change_summary || t('proposal.scope.document.summary')}
          </p>
          {scope === 'document' && !contended ? (
            <p className="mt-1 text-[0.75rem] text-warning">{t('proposal.scope.document.exclusive')}</p>
          ) : null}
        </div>
        {contended ? (
          <Button size="sm" onClick={onResolve}>{t('proposal.contention.go')}</Button>
        ) : (
          <Button variant="ghost" size="sm" onClick={onExpand}>
            {expanded ? <ChevronUp /> : <ChevronDown />}
            {expanded ? t('proposal.collapse') : t('proposal.expand')}
          </Button>
        )}
      </div>
      {expanded && !contended ? (
        <div className="mt-3 border-t border-border pt-3">
          {scope === 'title' ? (
            <TitleComparison original={documentTitle} proposed={proposal.content} />
          ) : diff ? (
            <DiffView diff={diff} />
          ) : (
            <DocumentFallback content={proposal.content} />
          )}
        </div>
      ) : null}
    </div>
  )
}

function ProposalVersions({
  proposals,
  scope,
  originalBlock,
  blocks,
  documentTitle,
  sourceLabel,
  actorLabel,
  busy,
  contended,
  onDecide,
  onDiscuss,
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
  onDecide: (proposalId: string) => Promise<void>
  onDiscuss: (proposals: BlockProposal[]) => Promise<void>
}) {
  const { t } = useI18n()
  return (
    <>
      <div className={cn('grid gap-3', proposals.length === 2 ? 'md:grid-cols-2' : proposals.length > 2 ? 'md:grid-cols-3' : 'grid-cols-1')}>
        {proposals.map((proposal) => {
          const diff = scope === 'document' ? documentProposalDiff(blocks, proposal) : null
          return (
            <section key={proposal.id} className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-card">
              <header className="border-b border-border bg-muted/45 px-4 py-3">
                <Badge variant="accent">{sourceLabel(proposal)}</Badge>
                <p className="mt-1 text-[0.78rem] text-muted-foreground">{t('proposal.byActor', { name: actorLabel(proposal) })}</p>
              </header>
              <div className="doc-reader min-h-32 flex-1 overflow-auto px-4 py-3 text-[0.92rem]">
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
      {scope === 'block' && originalBlock ? (
        <details className="rounded-xl border border-border bg-muted/25">
          <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-heading">{t('proposal.original')}</summary>
          <div className="doc-reader border-t border-border px-4 py-3 text-[0.92rem]"><BlockView block={originalBlock} /></div>
        </details>
      ) : scope === 'title' ? (
        <details className="rounded-xl border border-border bg-muted/25">
          <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-heading">{t('proposal.original')}</summary>
          <p className="border-t border-border px-4 py-3 font-semibold text-heading">{documentTitle}</p>
        </details>
      ) : null}
      {contended ? (
        <div className="flex justify-center pt-1">
          <Button loading={busy === 'discuss'} disabled={Boolean(busy)} onClick={() => void onDiscuss(proposals)}>
            <MessageSquarePlus />
            {t('proposal.discuss')}
          </Button>
        </div>
      ) : null}
    </>
  )
}

function TitleComparison({ original, proposed }: { original: string; proposed: string }) {
  const { t } = useI18n()
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <div className="rounded-lg bg-danger-soft/35 px-3 py-2.5">
        <p className="mb-2 text-[0.75rem] font-bold tracking-wide text-destructive uppercase">{t('proposal.original')}</p>
        <p className="font-semibold text-heading">{original}</p>
      </div>
      <div className="rounded-lg bg-primary-soft/45 px-3 py-2.5">
        <p className="mb-2 text-[0.75rem] font-bold tracking-wide text-primary uppercase">{t('proposal.proposed')}</p>
        <p className="font-semibold text-heading">{proposed}</p>
      </div>
    </div>
  )
}

function BlockComparison({ original, proposed }: { original: DocBlock; proposed: string }) {
  const { t } = useI18n()
  return (
    <div className="mt-3 grid gap-3 border-t border-border pt-3 md:grid-cols-2">
      <div className="rounded-lg bg-danger-soft/35 px-3 py-2.5">
        <p className="mb-2 text-[0.75rem] font-bold tracking-wide text-destructive uppercase">{t('proposal.original')}</p>
        <div className="doc-reader text-[0.88rem]"><BlockView block={original} /></div>
      </div>
      <div className="rounded-lg bg-primary-soft/45 px-3 py-2.5">
        <p className="mb-2 text-[0.75rem] font-bold tracking-wide text-primary uppercase">{t('proposal.proposed')}</p>
        <div className="doc-reader text-[0.88rem]"><BlockView block={{ content: proposed }} /></div>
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
      <div className="doc-reader mt-3"><BlockView block={{ content }} /></div>
    </div>
  )
}
