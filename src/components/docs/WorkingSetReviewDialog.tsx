import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  GitCommitHorizontal,
  ListChecks,
  RefreshCw,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { listAnnotations } from '@/api/annotations'
import { ApiError } from '@/api/errors'
import {
  commitMany,
  getConversationWorkingSet,
  rebaseProposal,
} from '@/api/proposals'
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
import { EmptyState } from '@/components/ui/empty-state'
import { Field } from '@/components/ui/field'
import { Spinner } from '@/components/ui/spinner'
import { Textarea } from '@/components/ui/textarea'
import { useI18n } from '@/i18n/context'
import { cn } from '@/lib/utils'
import {
  defaultWorkingSetProposalIds,
  explicitCommitSelection,
} from '@/lib/proposals'
import type { Annotation, BlockProposal } from '@/types/docs'
import type {
  BatchCommitEntry,
  ConversationWorkingSet,
  WorkingSetEntry,
} from '@/types/docs'

/** 简化的失败呈现：尽量说出是哪一篇出的问题（details.document_id）。 */
type CommitFailure = {
  code: string | null
  documentId: string | null
  docTitle: string | null
  blockIds: string[]
  message: string
  stale: boolean
}

function detailStrings(details: unknown, key: string): string[] {
  if (!details || typeof details !== 'object' || Array.isArray(details)) return []
  const value = (details as Record<string, unknown>)[key]
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

function failureFrom(
  err: unknown,
  workingSet: ConversationWorkingSet | null,
): CommitFailure {
  if (!(err instanceof ApiError)) {
    return {
      code: null,
      documentId: null,
      docTitle: null,
      blockIds: [],
      message: err instanceof Error ? err.message : String(err),
      stale: false,
    }
  }
  const details = err.details
  const documentId =
    details && typeof details === 'object' && !Array.isArray(details)
      ? (details as Record<string, unknown>).document_id
      : null
  const docTitle =
    typeof documentId === 'string'
      ? (workingSet?.documents.find(
          (entry) => entry.document.id === documentId,
        )?.document.latest_revision.title ?? null)
      : null
  return {
    code: err.code,
    documentId: typeof documentId === 'string' ? documentId : null,
    docTitle,
    blockIds: detailStrings(err.details, 'block_ids'),
    message: err.summary,
    stale: err.code === 'stale_document',
  }
}

/**
 * §7.8 的「审阅并提交」，话题维度的一次读 + 一次提交：
 * GET /conversations/{id}/proposals 按文档分组给出整个话题的 live 提案
 * （带 contended），POST /commits 在一个事务里写 N 个 revision。
 * 不引入「提交批次」实体：成功后每篇文档各多一个 revision，仅此而已。
 */
export function WorkingSetReviewDialog({
  open,
  conversationId,
  conversationTitle,
  onOpenChange,
  onCommitted,
  onResolveContention,
}: {
  open: boolean
  conversationId: string
  conversationTitle: string
  onOpenChange: (open: boolean) => void
  /** 提交成功后回调（页面负责重拉提案 / 批注 / 文档） */
  onCommitted?: (result: { documents: number; proposals: number }) => void
  /** 点「去裁决」：默认跳该文档页；文档页可传入打开本地裁决视图 */
  onResolveContention?: (documentId: string, proposal: BlockProposal) => void
}) {
  const { t } = useI18n()
  const [workingSet, setWorkingSet] = useState<ConversationWorkingSet | null>(null)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  /** docId → 未确认批注（加载失败容忍为空） */
  const [annotationsByDoc, setAnnotationsByDoc] = useState<Map<string, Annotation[]>>(
    () => new Map(),
  )
  /** docId → 勾选的 proposal id */
  const [selectedProposals, setSelectedProposals] = useState<Map<string, Set<string>>>(
    () => new Map(),
  )
  /** docId → 勾选的批注 id */
  const [selectedAnnotations, setSelectedAnnotations] = useState<Map<string, Set<string>>>(
    () => new Map(),
  )
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())
  const [changeSummary, setChangeSummary] = useState('')
  const [committing, setCommitting] = useState(false)
  const [rebasing, setRebasing] = useState(false)
  const [rebasingProposalId, setRebasingProposalId] = useState<string | null>(null)
  const [failure, setFailure] = useState<CommitFailure | null>(null)
  const loadSeqRef = useRef(0)

  const load = useCallback(async () => {
    const seq = ++loadSeqRef.current
    setLoading(true)
    setLoadError(null)
    setFailure(null)
    try {
      const res = await getConversationWorkingSet(conversationId)
      if (seq !== loadSeqRef.current) return
      const next = res.data
      setWorkingSet(next)
      setSelectedProposals(new Map(next.documents.map((entry) => [
        entry.document.id,
        new Set([
          ...defaultWorkingSetProposalIds(entry.proposals),
        ].filter((proposalId) => {
          const proposal = entry.proposals.find((item) => item.id === proposalId)
          return !(
            proposal?.scope === 'document' &&
            proposal.base_revision_id !== entry.document.latest_revision.id
          )
        })),
      ])))
      setSelectedAnnotations(new Map(next.documents.map((entry) => [entry.document.id, new Set()])))
      setExpanded(new Set())
      // 每篇的未确认批注，供「本次解决的批注」勾选；失败容忍为空
      const annResults = await Promise.all(
        next.documents.map(async (entry) => {
          try {
            const annRes = await listAnnotations(
              entry.document.id,
              { confirmed: false },
            )
            return [entry.document.id, annRes.data] as const
          } catch {
            return [entry.document.id, [] as Annotation[]] as const
          }
        }),
      )
      if (seq !== loadSeqRef.current) return
      setAnnotationsByDoc(new Map(annResults))
    } catch (err) {
      if (seq !== loadSeqRef.current) return
      setWorkingSet(null)
      setAnnotationsByDoc(new Map())
      setLoadError(
        err instanceof ApiError
          ? err.summary
          : t('proposal.workingSet.loadFailed'),
      )
    } finally {
      if (seq === loadSeqRef.current) setLoading(false)
    }
  }, [conversationId, t])

  useEffect(() => {
    if (!open) return
    void load()
  }, [open, load])

  const selectedProposalCount = useMemo(
    () =>
      [...selectedProposals.values()].reduce(
        (sum, set) => sum + set.size,
        0,
      ),
    [selectedProposals],
  )
  const selectedDocCount = useMemo(
    () =>
      [...selectedProposals.entries()].filter(([, set]) => set.size > 0).length,
    [selectedProposals],
  )

  function toggleProposal(docId: string, proposalId: string) {
    setSelectedProposals((previous) => {
      const next = new Map(previous)
      const set = new Set(next.get(docId) ?? [])
      if (set.has(proposalId)) {
        set.delete(proposalId)
      } else {
        set.add(proposalId)
      }
      next.set(docId, set)
      return next
    })
  }

  function toggleAnnotation(docId: string, annotationId: string) {
    setSelectedAnnotations((previous) => {
      const next = new Map(previous)
      const set = new Set(next.get(docId) ?? [])
      if (set.has(annotationId)) set.delete(annotationId)
      else set.add(annotationId)
      next.set(docId, set)
      return next
    })
  }

  function toggleExpanded(proposalId: string) {
    setExpanded((previous) => {
      const next = new Set(previous)
      if (next.has(proposalId)) next.delete(proposalId)
      else next.add(proposalId)
      return next
    })
  }

  async function commit() {
    if (!workingSet || selectedProposalCount === 0 || committing) return
    setCommitting(true)
    setFailure(null)
    const entries = workingSet.documents
      .map((entry) => {
        const proposalIds = selectedProposals.get(entry.document.id)
        if (!proposalIds || proposalIds.size === 0) return null
        const selected = entry.proposals.filter((p) => proposalIds.has(p.id))
        if (selected.length === 0) return null
        const annotationIds = selectedAnnotations.get(entry.document.id)
        const commitSelection = explicitCommitSelection(entry.proposals, proposalIds)
        const titleProposal = entry.proposals.find(
          (proposal) => proposal.scope === 'title' && !proposal.contended,
        )
        const input: BatchCommitEntry = {
          document_id: entry.document.id,
          base_revision_id: entry.document.latest_revision.id,
          block_ids: commitSelection.block_ids,
          confirm_annotation_ids:
            annotationIds && annotationIds.size > 0 ? [...annotationIds] : undefined,
          source_conversation_id: conversationId,
          change_summary: changeSummary.trim() || null,
        }
        const selectedTitle = selected.some((proposal) => proposal.scope === 'title')
        if (titleProposal && !selectedTitle) {
          Object.assign(input, { title: entry.document.latest_revision.title })
        }
        if (commitSelection.document_proposal_id) {
          input.document_proposal_id = commitSelection.document_proposal_id
        }
        return input
      })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
    if (entries.length === 0) {
      setCommitting(false)
      return
    }
    try {
      await commitMany(entries)
      onCommitted?.({
        documents: selectedDocCount,
        proposals: selectedProposalCount,
      })
      onOpenChange(false)
    } catch (err) {
      const nextFailure = failureFrom(err, workingSet)
      setFailure(nextFailure)
      if (
        nextFailure.code === 'stale_block_proposal' &&
        nextFailure.documentId &&
        nextFailure.blockIds.length > 0
      ) {
        setSelectedProposals((previous) => {
          const next = new Map(previous)
          const selected = new Set(next.get(nextFailure.documentId!) ?? [])
          const entry = workingSet.documents.find(
            (item) => item.document.id === nextFailure.documentId,
          )
          for (const proposal of entry?.proposals ?? []) {
            if (proposal.block_id && nextFailure.blockIds.includes(proposal.block_id)) {
              selected.delete(proposal.id)
            }
          }
          next.set(nextFailure.documentId!, selected)
          return next
        })
      }
    } finally {
      setCommitting(false)
    }
  }

  async function rebaseFailedProposal() {
    if (!failure?.documentId || failure.code !== 'stale_proposal' || rebasing) return
    const entry = workingSet?.documents.find(
      (item) => item.document.id === failure.documentId,
    )
    const selected = selectedProposals.get(failure.documentId)
    const proposal = entry?.proposals.find(
      (item) => item.scope === 'document' && selected?.has(item.id),
    )
    if (!proposal) return
    setRebasing(true)
    try {
      await rebaseProposal(failure.documentId, proposal.id)
      await load()
    } catch (err) {
      setFailure(failureFrom(err, workingSet))
    } finally {
      setRebasing(false)
    }
  }

  async function rebaseWorkingSetProposal(documentId: string, proposalId: string) {
    if (rebasingProposalId) return
    setRebasingProposalId(proposalId)
    setFailure(null)
    try {
      await rebaseProposal(documentId, proposalId)
      await load()
    } catch (err) {
      setFailure(failureFrom(err, workingSet))
    } finally {
      setRebasingProposalId(null)
    }
  }

  const empty =
    !loading && !loadError && workingSet !== null && workingSet.documents.length === 0
  const failureBlockLabels = failure?.documentId
    ? failure.blockIds.map((blockId) => {
        const entry = workingSet?.documents.find(
          (item) => item.document.id === failure.documentId,
        )
        const index = entry?.proposals.findIndex((proposal) => proposal.block_id === blockId) ?? -1
        return index >= 0 ? t('proposal.block', { n: index + 1 }) : blockId
      })
    : []

  return (
    <Dialog open={open} onOpenChange={(next) => !committing && onOpenChange(next)}>
      <DialogContent className="max-w-[min(1080px,calc(100vw-32px))]">
        <DialogHeader>
          <DialogTitle>{t('proposal.workingSet.title')}</DialogTitle>
          <DialogDescription>
            {t('proposal.workingSet.desc', { title: conversationTitle })}
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="min-h-0 space-y-4">
          {failure ? (
            <Alert
              variant="error"
              title={t('proposal.workingSet.failed')}
              onClose={() => setFailure(null)}
            >
              <p>
                {failure.docTitle
                  ? t('proposal.workingSet.failedOn', {
                      doc: failure.docTitle,
                      message: failure.message,
                    })
                  : failure.message}
              </p>
              {failure.code === 'conflicting_commit' && failureBlockLabels.length > 0 ? (
                <p className="mt-1">
                  {t('proposal.review.conflictingBlocks', {
                    blocks: failureBlockLabels.join(', '),
                  })}
                </p>
              ) : null}
              {failure.code === 'stale_block_proposal' && failureBlockLabels.length > 0 ? (
                <p className="mt-1">
                  {t('proposal.review.staleBlocks', {
                    blocks: failureBlockLabels.join(', '),
                  })}
                </p>
              ) : null}
              {failure.stale ? (
                <p className="mt-1">
                  {t('proposal.workingSet.staleHint')}
                </p>
              ) : null}
              {failure.code === 'stale_proposal' ? (
                <Button
                  size="sm"
                  variant="secondary"
                  className="mt-2"
                  loading={rebasing}
                  onClick={() => void rebaseFailedProposal()}
                >
                  {t('proposal.documentStale.rebase')}
                </Button>
              ) : null}
              {failure.code === 'stale_block_proposal' && failure.documentId ? (
                <Link
                  className="mt-2 inline-flex text-sm font-semibold text-primary hover:underline"
                  to={`/documents/${encodeURIComponent(failure.documentId)}${failure.blockIds[0] ? `?block=${encodeURIComponent(failure.blockIds[0])}` : ''}`}
                >
                  {t('proposal.review.viewCurrent')}
                </Link>
              ) : null}
            </Alert>
          ) : null}

          {loading ? (
            <div className="flex items-center justify-center gap-2 py-10 text-[0.88rem] text-muted-foreground">
              <Spinner />
              {t('proposal.workingSet.loading')}
            </div>
          ) : loadError ? (
            <Alert variant="warning" title={t('proposal.workingSet.loadFailed')}>
              {loadError}
            </Alert>
          ) : empty ? (
            <EmptyState
              title={t('proposal.workingSet.empty')}
              description={t('proposal.workingSet.emptyDesc')}
            />
          ) : workingSet ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[0.85rem] font-medium text-heading">
                  {t('proposal.workingSet.summary', {
                    docs: workingSet.document_count,
                    proposals: workingSet.proposal_count,
                  })}
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  className="ml-auto"
                  onClick={() => void load()}
                  disabled={loading}
                >
                  <RefreshCw />
                  {t('proposal.workingSet.refresh')}
                </Button>
              </div>

              {workingSet.documents.map((entry) => (
                <DocumentGroup
                  key={entry.document.id}
                  entry={entry}
                  annotations={annotationsByDoc.get(entry.document.id) ?? []}
                  selectedProposalIds={selectedProposals.get(entry.document.id) ?? new Set()}
                  selectedAnnotationIds={selectedAnnotations.get(entry.document.id) ?? new Set()}
                  expanded={expanded}
                  onToggleProposal={toggleProposal}
                  onToggleAnnotation={toggleAnnotation}
                  onToggleExpanded={toggleExpanded}
                  onResolveContention={onResolveContention}
                  problemBlockIds={
                    failure?.documentId === entry.document.id
                      ? new Set(failure.blockIds)
                      : new Set()
                  }
                  rebasingProposalId={rebasingProposalId}
                  onRebaseProposal={rebaseWorkingSetProposal}
                />
              ))}

              <Field
                label={t('proposal.review.summary')}
                hint={t('proposal.review.summaryHint')}
              >
                <Textarea
                  rows={2}
                  value={changeSummary}
                  onChange={(event) => setChangeSummary(event.target.value)}
                  placeholder={t('proposal.review.summaryPlaceholder')}
                />
              </Field>
            </>
          ) : null}
        </DialogBody>

        <DialogFooter className="items-center">
          <span className="mr-auto text-[0.82rem] text-muted-foreground">
            {t('proposal.workingSet.selected', { n: selectedProposalCount })}
          </span>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={committing}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            loading={committing}
            disabled={selectedProposalCount === 0 || committing}
            onClick={() => void commit()}
          >
            <GitCommitHorizontal />
            {t('proposal.workingSet.commit', { n: selectedProposalCount })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function DocumentGroup({
  entry,
  annotations,
  selectedProposalIds,
  selectedAnnotationIds,
  expanded,
  onToggleProposal,
  onToggleAnnotation,
  onToggleExpanded,
  onResolveContention,
  problemBlockIds,
  rebasingProposalId,
  onRebaseProposal,
}: {
  entry: WorkingSetEntry
  annotations: Annotation[]
  selectedProposalIds: ReadonlySet<string>
  selectedAnnotationIds: ReadonlySet<string>
  expanded: ReadonlySet<string>
  onToggleProposal: (docId: string, proposalId: string) => void
  onToggleAnnotation: (docId: string, annotationId: string) => void
  onToggleExpanded: (proposalId: string) => void
  onResolveContention?: (documentId: string, proposal: BlockProposal) => void
  problemBlockIds: ReadonlySet<string>
  rebasingProposalId: string | null
  onRebaseProposal: (documentId: string, proposalId: string) => void
}) {
  const { t } = useI18n()
  const docTitle = entry.document.latest_revision.title?.trim() || entry.document.id
  const anyContended = entry.proposals.some((p) => p.contended)

  return (
    <section className="overflow-hidden rounded-xl border border-border">
      <header className="flex flex-wrap items-center gap-2 border-b border-border bg-muted/45 px-4 py-3">
        <h3 className="font-semibold text-heading">{docTitle}</h3>
        <Badge variant={anyContended ? 'warning' : 'muted'}>
          {t('proposal.workingSet.entryCount', { n: entry.proposals.length })}
        </Badge>
      </header>

      <div className="divide-y divide-border">
        {entry.proposals.map((proposal) => {
          const isExpanded = expanded.has(proposal.id)
          const isStaleDocumentProposal =
            proposal.scope === 'document' &&
            proposal.base_revision_id !== entry.document.latest_revision.id
          return (
            <div
              key={proposal.id}
              className={cn(
                'px-4 py-3',
                proposal.block_id && problemBlockIds.has(proposal.block_id) &&
                  'bg-destructive-soft/35 ring-1 ring-inset ring-destructive/30',
              )}
            >
              <div className="flex items-start gap-3">
                {proposal.contended || isStaleDocumentProposal ? (
                  <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center text-destructive">
                    <AlertTriangle className="size-4" />
                  </span>
                ) : (
                  <input
                    type="checkbox"
                    className="mt-1 size-4 shrink-0 accent-[var(--accent)]"
                    checked={selectedProposalIds.has(proposal.id)}
                    onChange={() => onToggleProposal(entry.document.id, proposal.id)}
                    aria-label={docTitle}
                  />
                )}
                <button
                  type="button"
                  className="min-w-0 flex-1 cursor-pointer text-left"
                  onClick={() => {
                    if (!isStaleDocumentProposal) onToggleExpanded(proposal.id)
                  }}
                >
                  <p
                    className={cn(
                      'text-[0.88rem] leading-relaxed text-heading',
                      !isExpanded && 'line-clamp-2',
                    )}
                  >
                    <Badge variant="muted" className="mr-2">
                      {proposal.scope === 'document'
                        ? t('proposal.scope.document.label')
                        : proposal.scope === 'title'
                          ? t('proposal.scope.title.label')
                          : t('proposal.scope.block.label')}
                    </Badge>
                    {isStaleDocumentProposal
                      ? t('proposal.documentStale.desc')
                      : proposal.scope === 'title'
                      ? t('proposal.scope.title.change', {
                          from: docTitle,
                          to: proposal.content,
                        })
                      : proposal.change_summary || proposal.content}
                  </p>
                </button>
                {isStaleDocumentProposal ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={rebasingProposalId === proposal.id}
                    disabled={Boolean(rebasingProposalId)}
                    onClick={() => onRebaseProposal(entry.document.id, proposal.id)}
                  >
                    <RefreshCw />
                    {t('proposal.documentStale.rebase')}
                  </Button>
                ) : proposal.contended ? (
                  <Button
                    size="sm"
                    onClick={() =>
                      onResolveContention?.(entry.document.id, proposal)
                    }
                  >
                    {t('proposal.workingSet.goResolve')}
                  </Button>
                ) : (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => onToggleExpanded(proposal.id)}
                  >
                    {isExpanded ? <ChevronUp /> : <ChevronDown />}
                    {isExpanded ? t('proposal.collapse') : t('proposal.expand')}
                  </Button>
                )}
              </div>
              {proposal.contended ? (
                <p className="mt-1 pl-8 text-[0.78rem] text-destructive">
                  {t('proposal.workingSet.contentionPending')}
                </p>
              ) : null}
              {isExpanded && !proposal.contended && !isStaleDocumentProposal ? (
                <div className="doc-reader mt-3 rounded-lg bg-primary-soft/35 px-3 py-2.5 text-[0.88rem]">
                  {proposal.scope === 'title' ? (
                    <p className="font-semibold text-heading">{proposal.content}</p>
                  ) : proposal.scope === 'document' && proposal.block_ops ? (
                    <DocumentOperationList proposal={proposal} />
                  ) : (
                    <BlockView block={{ content: proposal.content }} />
                  )}
                </div>
              ) : null}
            </div>
          )
        })}
      </div>

      <div className="border-t border-border bg-muted/25 px-4 py-3">
        <p className="text-[0.8rem] font-semibold text-heading">
          {t('proposal.workingSet.annotations')}
        </p>
        <p className="mt-0.5 text-[0.75rem] text-muted-foreground">
          {t('proposal.workingSet.annotationsHint')}
        </p>
        {annotations.length === 0 ? (
          <p className="mt-2 text-[0.8rem] text-muted-foreground">
            {t('proposal.workingSet.noAnnotations')}
          </p>
        ) : (
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {annotations.map((annotation) => (
              <label
                key={annotation.id}
                className="flex cursor-pointer items-start gap-2 rounded-lg border border-border bg-card px-3 py-2.5 hover:bg-muted/35"
              >
                <input
                  type="checkbox"
                  className="mt-1 size-4 shrink-0 accent-[var(--accent)]"
                  checked={selectedAnnotationIds.has(annotation.id)}
                  onChange={() => onToggleAnnotation(entry.document.id, annotation.id)}
                />
                <span className="min-w-0 text-[0.84rem] leading-relaxed">
                  {(annotation.body || annotation.content).trim() || t('ann.anchor.doc')}
                </span>
              </label>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}

function DocumentOperationList({ proposal }: { proposal: BlockProposal }) {
  const { t } = useI18n()
  return (
    <ol className="space-y-2">
      {(proposal.block_ops ?? []).map((operation, index) => {
        const label = operation.op === 'insert_after'
          ? operation.after_block_id === null
            ? t('proposal.operation.insertFirst')
            : t('proposal.operation.insert')
          : operation.op === 'delete'
            ? t('proposal.operation.delete')
            : operation.op === 'move_after'
              ? t('proposal.operation.move')
              : t('proposal.operation.update')
        return (
          <li key={`${proposal.id}:${index}`} className="rounded-md border border-border bg-card px-3 py-2">
            <p className="text-xs font-semibold text-heading">{label}</p>
            {'content' in operation ? (
              <div className="mt-1.5"><BlockView block={{ content: operation.content }} /></div>
            ) : null}
          </li>
        )
      })}
    </ol>
  )
}

/**
 * 话题审核界面的入口按钮：自带弹层，父级只提供话题与回调。
 * 文档页可传 onResolveContention 打开本地裁决视图；默认跳文档页。
 */
export function WorkingSetReviewButton({
  conversationId,
  conversationTitle,
  disabled = false,
  onCommitted,
  onResolveContention,
}: {
  conversationId: string
  conversationTitle: string
  disabled?: boolean
  onCommitted?: (result: { documents: number; proposals: number }) => void
  onResolveContention?: (documentId: string, proposal: BlockProposal) => void
}) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button
        size="icon"
        variant="ghost"
        className="size-7 shrink-0"
        aria-label={t('proposal.workingSet.entry')}
        title={t('proposal.workingSet.entryTitle')}
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        <ListChecks className="size-3.5" />
      </Button>
      {!disabled ? (
        <WorkingSetReviewDialog
          open={open}
          conversationId={conversationId}
          conversationTitle={conversationTitle}
          onOpenChange={setOpen}
          onCommitted={onCommitted}
          onResolveContention={onResolveContention}
        />
      ) : null}
    </>
  )
}
