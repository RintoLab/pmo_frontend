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
  updateProposalStaged,
} from '@/api/proposals'
import { BlockView } from '@/components/docs/BlockView'
import { ProposalOperationBadge } from '@/components/docs/ProposalOperationBadge'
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
  proposalCanBePublished,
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
  /** 服务端点名的那几条提案 —— 冲突、依赖缺失、已终结，都是按提案说的。 */
  proposalIds: string[]
  message: string
  stale: boolean
}

function detailStrings(details: unknown, key: string): string[] {
  if (!details || typeof details !== 'object' || Array.isArray(details)) return []
  const value = (details as Record<string, unknown>)[key]
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

function failedProposalIds(details: unknown): string[] {
  if (!details || typeof details !== 'object' || Array.isArray(details)) return []
  const record = details as Record<string, unknown>
  const ids = [...detailStrings(details, 'proposal_ids')]
  if (typeof record.proposal_id === 'string') ids.push(record.proposal_id)
  if (Array.isArray(record.conflicts)) {
    for (const conflict of record.conflicts) ids.push(...detailStrings(conflict, 'proposal_ids'))
  }
  return [...new Set(ids)]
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
      proposalIds: [],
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
    proposalIds: failedProposalIds(err.details),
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
  const [failure, setFailure] = useState<CommitFailure | null>(null)
  const [stageError, setStageError] = useState<string | null>(null)
  const [stagingProposalIds, setStagingProposalIds] = useState<Set<string>>(
    () => new Set(),
  )
  const loadSeqRef = useRef(0)

  const load = useCallback(async () => {
    const seq = ++loadSeqRef.current
    setLoading(true)
    setLoadError(null)
    setFailure(null)
    setStageError(null)
    try {
      const res = await getConversationWorkingSet(conversationId)
      if (seq !== loadSeqRef.current) return
      const next = res.data
      setWorkingSet(next)
      setSelectedProposals(
        new Map(
          next.documents.map((entry) => [
            entry.document.id,
            defaultWorkingSetProposalIds(entry.proposals),
          ]),
        ),
      )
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
    () => {
      if (!workingSet) return 0
      return workingSet.documents.reduce((sum, entry) => {
        const selected = selectedProposals.get(entry.document.id) ?? new Set()
        return (
          sum +
          entry.proposals.filter(
            (proposal) =>
              selected.has(proposal.id) && proposalCanBePublished(proposal),
          ).length
        )
      }, 0)
    },
    [selectedProposals, workingSet],
  )
  const selectedDocCount = useMemo(
    () => {
      if (!workingSet) return 0
      return workingSet.documents.filter((entry) => {
        const selected = selectedProposals.get(entry.document.id) ?? new Set()
        return entry.proposals.some(
          (proposal) =>
            selected.has(proposal.id) && proposalCanBePublished(proposal),
        )
      }).length
    },
    [selectedProposals, workingSet],
  )

  async function toggleProposal(docId: string, proposalId: string) {
    const staged = !(selectedProposals.get(docId)?.has(proposalId) ?? false)
    setStageError(null)
    setSelectedProposals((previous) => {
      const next = new Map(previous)
      const set = new Set(next.get(docId) ?? [])
      if (staged) set.add(proposalId)
      else set.delete(proposalId)
      next.set(docId, set)
      return next
    })
    setStagingProposalIds((previous) => new Set(previous).add(proposalId))
    try {
      await updateProposalStaged(docId, proposalId, staged)
    } catch (error) {
      setSelectedProposals((previous) => {
        const next = new Map(previous)
        const set = new Set(next.get(docId) ?? [])
        if (staged) set.delete(proposalId)
        else set.add(proposalId)
        next.set(docId, set)
        return next
      })
      setStageError(
        error instanceof ApiError
          ? error.summary
          : error instanceof Error
            ? error.message
            : t('proposal.stage.failed'),
      )
    } finally {
      setStagingProposalIds((previous) => {
        const next = new Set(previous)
        next.delete(proposalId)
        return next
      })
    }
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
        const selected = entry.proposals.filter(
          (proposal) =>
            proposalIds.has(proposal.id) && proposalCanBePublished(proposal),
        )
        if (selected.length === 0) return null
        const annotationIds = selectedAnnotations.get(entry.document.id)
        // 本次明确选择的那几条，别的什么也不带 —— 包括没人争的标题。
        const input: BatchCommitEntry = {
          document_id: entry.document.id,
          base_revision_id: entry.document.latest_revision.id,
          proposal_ids: selected.map((proposal) => proposal.id),
          confirm_annotation_ids:
            annotationIds && annotationIds.size > 0 ? [...annotationIds] : undefined,
          source_conversation_id: conversationId,
          change_summary: changeSummary.trim() || null,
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
      // 服务端点名的是提案，不是段落：把那几条从这一篇的选择里去掉，其余照旧。
      if (nextFailure.documentId && nextFailure.proposalIds.length > 0) {
        setSelectedProposals((previous) => {
          const next = new Map(previous)
          const selected = new Set(next.get(nextFailure.documentId!) ?? [])
          for (const proposalId of nextFailure.proposalIds) selected.delete(proposalId)
          next.set(nextFailure.documentId!, selected)
          return next
        })
      }
    } finally {
      setCommitting(false)
    }
  }

  const empty =
    !loading && !loadError && workingSet !== null && workingSet.documents.length === 0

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
              {failure.stale ? (
                <p className="mt-1">
                  {t('proposal.workingSet.staleHint')}
                </p>
              ) : null}
              {failure.documentId ? (
                <Link
                  className="mt-2 inline-flex text-sm font-semibold text-primary hover:underline"
                  to={`/documents/${encodeURIComponent(failure.documentId)}`}
                >
                  {t('proposal.review.viewCurrent')}
                </Link>
              ) : null}
            </Alert>
          ) : null}
          {stageError ? (
            <Alert
              variant="error"
              title={t('proposal.stage.failed')}
              onClose={() => setStageError(null)}
            >
              {stageError}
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
                  stagingProposalIds={stagingProposalIds}
                  problemProposalIds={
                    failure?.documentId === entry.document.id
                      ? new Set(failure.proposalIds)
                      : new Set()
                  }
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
  stagingProposalIds,
  problemProposalIds,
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
  stagingProposalIds: ReadonlySet<string>
  problemProposalIds: ReadonlySet<string>
}) {
  const { t } = useI18n()
  const docTitle = entry.document.latest_revision.title?.trim() || entry.document.id
  const anyContended = entry.proposals.some((proposal) => proposal.contended && !proposal.adopted)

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
          const blocked = !proposalCanBePublished({ ...proposal, contended: false })
          const unresolvedContention = proposal.contended && !proposal.adopted
          const selected = selectedProposalIds.has(proposal.id)
          return (
            <div
              key={proposal.id}
              className={cn(
                'px-4 py-3',
                problemProposalIds.has(proposal.id) &&
                  'bg-destructive-soft/35 ring-1 ring-inset ring-destructive/30',
              )}
            >
              <div className="flex items-start gap-3">
                {(unresolvedContention || blocked) && !selected ? (
                  <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center text-destructive">
                    <AlertTriangle className="size-4" />
                  </span>
                ) : (
                  <input
                    type="checkbox"
                    className="mt-1 size-4 shrink-0 accent-[var(--accent)]"
                    checked={selected}
                    disabled={stagingProposalIds.has(proposal.id)}
                    onChange={() => onToggleProposal(entry.document.id, proposal.id)}
                    aria-label={docTitle}
                  />
                )}
                <button
                  type="button"
                  className="min-w-0 flex-1 cursor-pointer text-left"
                  onClick={() => {
                    if (!blocked) onToggleExpanded(proposal.id)
                  }}
                >
                  <p
                    className={cn(
                      'text-[0.88rem] leading-relaxed text-heading',
                      !isExpanded && 'line-clamp-2',
                    )}
                  >
                    <Badge variant="muted" className="mr-2">
                      {proposal.scope === 'title'
                        ? t('proposal.scope.title.label')
                        : t('proposal.scope.block.label')}
                    </Badge>
                    <ProposalOperationBadge operation={proposal.operation} className="mr-2" />
                    {blocked
                      ? t(`proposal.state.${proposal.state}`)
                      : proposal.scope === 'title'
                        ? t('proposal.scope.title.change', {
                            from: docTitle,
                            to: proposal.content ?? '',
                          })
                        : proposal.change_summary || proposal.content || ''}
                  </p>
                </button>
                {unresolvedContention ? (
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
              {unresolvedContention ? (
                <p className="mt-1 pl-8 text-[0.78rem] text-destructive">
                  {t('proposal.workingSet.contentionPending')}
                </p>
              ) : null}
              {isExpanded && !unresolvedContention && !blocked ? (
                <div className="doc-reader mt-3 rounded-lg bg-primary-soft/35 px-3 py-2.5 text-[0.88rem]">
                  {proposal.content === null ? (
                    // delete 和 move 没有正文可展示；它们要说的事在操作徽标里。
                    <p className="text-muted-foreground">
                      {t(`proposal.operation.${proposal.operation}`)}
                    </p>
                  ) : proposal.scope === 'title' ? (
                    <p className="font-semibold text-heading">{proposal.content}</p>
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
