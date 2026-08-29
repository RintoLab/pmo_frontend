import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  GitCommitHorizontal,
  MessageSquarePlus,
} from 'lucide-react'
import { BlockView } from '@/components/docs/BlockView'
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
import { cn } from '@/lib/utils'
import type { Actor } from '@/types/api'
import type { Conversation } from '@/types/conversations'
import type {
  Annotation,
  BlockProposal,
  Contention,
  DocBlock,
  DocumentCommitInput,
} from '@/types/docs'

export type ProposalCommitDraft = Omit<DocumentCommitInput, 'actor_id'>

type Props = {
  open: boolean
  initialBlockId?: string | null
  proposals: BlockProposal[]
  contentions: Contention[]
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

function proposalGroups(proposals: BlockProposal[]) {
  const groups = new Map<string, BlockProposal[]>()
  for (const proposal of proposals) {
    const list = groups.get(proposal.block_id) ?? []
    list.push(proposal)
    groups.set(proposal.block_id, list)
  }
  return groups
}

export function ProposalReviewDialog({
  open,
  initialBlockId,
  proposals,
  contentions,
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
  const groups = useMemo(() => proposalGroups(proposals), [proposals])
  const authoritativeContentions = useMemo(
    () => new Map(contentions.map((item) => [item.block_id, item])),
    [contentions],
  )
  const contendedIds = useMemo(
    () =>
      new Set([
        ...contentions.map((item) => item.block_id),
        ...[...groups].filter(([, list]) => list.length > 1).map(([id]) => id),
      ]),
    [contentions, groups],
  )
  const committableIds = useMemo(
    () => [...groups.keys()].filter((id) => !contendedIds.has(id)),
    [groups, contendedIds],
  )
  const [viewBlockId, setViewBlockId] = useState<string | null>(null)
  const [selectedBlocks, setSelectedBlocks] = useState<Set<string>>(new Set())
  const [selectedAnnotations, setSelectedAnnotations] = useState<Set<string>>(new Set())
  const [expandedBlocks, setExpandedBlocks] = useState<Set<string>>(new Set())
  const [changeSummary, setChangeSummary] = useState('')
  const [busy, setBusy] = useState<string | null>(null)

  const resetKey = `${open}:${initialBlockId ?? ''}:${committableIds.join(',')}`
  useEffect(() => {
    if (!open) return
    setViewBlockId(initialBlockId ?? null)
    setSelectedBlocks(new Set(committableIds))
    setSelectedAnnotations(new Set())
    setExpandedBlocks(new Set())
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

  const selectedProposals = [...selectedBlocks]
    .map((id) => groups.get(id)?.[0])
    .filter((proposal): proposal is BlockProposal => Boolean(proposal))
  const sourceConversationIds = new Set(
    selectedProposals.map((proposal) => proposal.conversation_id).filter(Boolean),
  )
  const sourceConversationId =
    sourceConversationIds.size === 1
      ? ([...sourceConversationIds][0] as string)
      : null

  function sourceLabel(proposal: BlockProposal) {
    const conversation = proposal.conversation_id
      ? conversationById.get(proposal.conversation_id)
      : null
    if (conversation) return conversationTitle(conversation, t('conv.untitled'))
    return t('proposal.source.missing')
  }

  function actorLabel(proposal: BlockProposal) {
    return actorById.get(proposal.actor_id)?.name ?? t('proposal.actor.unknown')
  }

  function toggleSet(
    setter: React.Dispatch<React.SetStateAction<Set<string>>>,
    id: string,
  ) {
    setter((previous) => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  async function decide(proposalId: string) {
    setBusy(`decide:${proposalId}`)
    try {
      await onDecide(proposalId)
      setViewBlockId(null)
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

  async function commit() {
    if (selectedBlocks.size === 0) return
    setBusy('commit')
    try {
      await onCommit({
        base_revision_id: baseRevisionId,
        block_ids: [...selectedBlocks],
        confirm_annotation_ids: [...selectedAnnotations],
        source_conversation_id: sourceConversationId,
        change_summary: changeSummary.trim() || null,
      })
      onOpenChange(false)
    } finally {
      setBusy(null)
    }
  }

  const viewed = viewBlockId
    ? authoritativeContentions.get(viewBlockId)?.proposals ?? groups.get(viewBlockId) ?? []
    : []
  const viewedBlock = viewBlockId ? blockById.get(viewBlockId) : null
  const isContention = viewed.length > 1 || (viewBlockId ? contendedIds.has(viewBlockId) : false)

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="max-w-[min(1080px,calc(100vw-32px))]">
        <DialogHeader>
          <DialogTitle>
            {viewBlockId
              ? isContention
                ? t('proposal.contention.title', { n: blockNumber.get(viewBlockId) ?? 0 })
                : t('proposal.preview.title', { n: blockNumber.get(viewBlockId) ?? 0 })
              : t('proposal.review.title')}
          </DialogTitle>
          <DialogDescription>
            {viewBlockId
              ? isContention
                ? t('proposal.contention.desc', { n: viewed.length })
                : t('proposal.preview.desc')
              : t('proposal.review.desc', { title: documentTitle })}
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="min-h-0 space-y-4">
          {viewBlockId ? (
            <ContentionView
              proposals={viewed}
              original={viewedBlock ?? null}
              sourceLabel={sourceLabel}
              actorLabel={actorLabel}
              busy={busy}
              isContention={isContention}
              onDecide={decide}
              onDiscuss={discuss}
            />
          ) : (
            <>
              {contendedIds.size > 0 ? (
                <Alert variant="warning" title={t('proposal.review.contentionTitle')}>
                  {t('proposal.review.contentionDesc', { n: contendedIds.size })}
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
                  {blocks.flatMap((block, index) => {
                    const list = groups.get(block.id)
                    if (!list?.length) return []
                    const contended = contendedIds.has(block.id)
                    const expanded = expandedBlocks.has(block.id)
                    const proposal = list[0]
                    return [
                      <div key={block.id} className="px-4 py-3">
                        <div className="flex items-start gap-3">
                          {contended ? (
                            <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center text-destructive">
                              <AlertTriangle className="size-4" />
                            </span>
                          ) : (
                            <input
                              type="checkbox"
                              className="mt-1 size-4 accent-[var(--accent)]"
                              checked={selectedBlocks.has(block.id)}
                              onChange={() => toggleSet(setSelectedBlocks, block.id)}
                              aria-label={t('proposal.review.selectBlock', { n: index + 1 })}
                            />
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-heading">
                                {t('proposal.block', { n: index + 1 })}
                              </span>
                              {contended ? (
                                <Badge variant="danger">
                                  {t('proposal.contention.count', { n: list.length })}
                                </Badge>
                              ) : (
                                <Badge variant="accent">{sourceLabel(proposal)}</Badge>
                              )}
                              {!contended ? (
                                <span className="text-[0.78rem] text-muted-foreground">
                                  {actorLabel(proposal)}
                                </span>
                              ) : null}
                            </div>
                            <p className="mt-1 line-clamp-2 text-[0.84rem] leading-relaxed text-muted-foreground">
                              {contended ? t('proposal.contention.pending') : proposal.content}
                            </p>
                          </div>
                          {contended ? (
                            <Button size="sm" onClick={() => setViewBlockId(block.id)}>
                              {t('proposal.contention.go')}
                            </Button>
                          ) : (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => toggleSet(setExpandedBlocks, block.id)}
                            >
                              {expanded ? <ChevronUp /> : <ChevronDown />}
                              {expanded ? t('proposal.collapse') : t('proposal.expand')}
                            </Button>
                          )}
                        </div>
                        {expanded && !contended ? (
                          <ProposalComparison original={block} proposed={proposal.content} />
                        ) : null}
                      </div>,
                    ]
                  })}
                </div>
              </section>

              <section className="overflow-hidden rounded-xl border border-border">
                <div className="border-b border-border bg-muted/45 px-4 py-3">
                  <h3 className="font-semibold text-heading">{t('proposal.review.annotations')}</h3>
                  <p className="mt-0.5 text-[0.8rem] text-muted-foreground">
                    {t('proposal.review.annotationsHint')}
                  </p>
                </div>
                {annotations.filter((item) => item.confirmed_at === null).length === 0 ? (
                  <p className="px-4 py-4 text-sm text-muted-foreground">
                    {t('proposal.review.noAnnotations')}
                  </p>
                ) : (
                  <div className="grid gap-2 p-3 sm:grid-cols-2">
                    {annotations
                      .filter((item) => item.confirmed_at === null)
                      .map((annotation) => (
                        <label
                          key={annotation.id}
                          className="flex cursor-pointer items-start gap-2 rounded-lg border border-border px-3 py-2.5 hover:bg-muted/35"
                        >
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
          {viewBlockId ? (
            <Button variant="ghost" onClick={() => setViewBlockId(null)} disabled={Boolean(busy)}>
              {t('proposal.backToReview')}
            </Button>
          ) : (
            <>
              <span className="mr-auto text-[0.82rem] text-muted-foreground">
                {t('proposal.review.selected', { n: selectedBlocks.size })}
              </span>
              <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={Boolean(busy)}>
                {t('common.cancel')}
              </Button>
              <Button
                variant="primary"
                loading={busy === 'commit'}
                disabled={selectedBlocks.size === 0 || Boolean(busy)}
                onClick={() => void commit()}
              >
                <GitCommitHorizontal />
                {t('proposal.review.commit', { n: selectedBlocks.size })}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function ContentionView({
  proposals,
  original,
  sourceLabel,
  actorLabel,
  busy,
  isContention,
  onDecide,
  onDiscuss,
}: {
  proposals: BlockProposal[]
  original: DocBlock | null
  sourceLabel: (proposal: BlockProposal) => string
  actorLabel: (proposal: BlockProposal) => string
  busy: string | null
  isContention: boolean
  onDecide: (proposalId: string) => Promise<void>
  onDiscuss: (proposals: BlockProposal[]) => Promise<void>
}) {
  const { t } = useI18n()
  return (
    <>
      <div className={cn('grid gap-3', proposals.length === 2 ? 'md:grid-cols-2' : 'md:grid-cols-3')}>
        {proposals.map((proposal) => (
          <section key={proposal.id} className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-card">
            <header className="border-b border-border bg-muted/45 px-4 py-3">
              <Badge variant="accent">{sourceLabel(proposal)}</Badge>
              <p className="mt-1 text-[0.78rem] text-muted-foreground">
                {t('proposal.byActor', { name: actorLabel(proposal) })}
              </p>
            </header>
            <div className="doc-reader min-h-32 flex-1 overflow-auto px-4 py-3 text-[0.92rem]">
              <BlockView block={{ content: proposal.content }} />
            </div>
            {isContention ? (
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
        ))}
      </div>
      {original ? (
        <details className="rounded-xl border border-border bg-muted/25">
          <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-heading">
            {t('proposal.original')}
          </summary>
          <div className="doc-reader border-t border-border px-4 py-3 text-[0.92rem]">
            <BlockView block={original} />
          </div>
        </details>
      ) : null}
      {isContention ? (
        <div className="flex justify-center pt-1">
          <Button
            loading={busy === 'discuss'}
            disabled={Boolean(busy)}
            onClick={() => void onDiscuss(proposals)}
          >
            <MessageSquarePlus />
            {t('proposal.discuss')}
          </Button>
        </div>
      ) : null}
    </>
  )
}

function ProposalComparison({ original, proposed }: { original: DocBlock; proposed: string }) {
  const { t } = useI18n()
  return (
    <div className="mt-3 grid gap-3 border-t border-border pt-3 md:grid-cols-2">
      <div className="rounded-lg bg-danger-soft/35 px-3 py-2.5">
        <p className="mb-2 text-[0.75rem] font-bold tracking-wide text-destructive uppercase">
          {t('proposal.original')}
        </p>
        <div className="doc-reader text-[0.88rem]"><BlockView block={original} /></div>
      </div>
      <div className="rounded-lg bg-primary-soft/45 px-3 py-2.5">
        <p className="mb-2 text-[0.75rem] font-bold tracking-wide text-primary uppercase">
          {t('proposal.proposed')}
        </p>
        <div className="doc-reader text-[0.88rem]"><BlockView block={{ content: proposed }} /></div>
      </div>
    </div>
  )
}
