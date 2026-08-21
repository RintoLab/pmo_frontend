import { type ReactNode, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, Lock } from 'lucide-react'
import { cancelTask, deleteTask, patchTask, reopenTask } from '@/api/tasks'
import { ApiError } from '@/api/errors'
import { TaskEstimationPanel } from '@/components/board/TaskEstimationPanel'
import { TaskMarkdown } from '@/components/board/TaskMarkdown'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Field, TextInput } from '@/components/ui/field'
import { Modal } from '@/components/ui/modal'
import { useFlash } from '@/components/ui/flashContext'
import { useI18n } from '@/i18n/context'
import { formatDateTime } from '@/lib/format'
import {
  estimateInputFromMinutes,
  hourInputFromHours,
  hoursToMinutes,
  minutesToHours,
  parseHourInput,
  pertHours,
} from '@/lib/taskEstimate'
import {
  boardCanEstimateDifficulty,
  boardCanEstimateTime,
} from '@/lib/taskEstimation'
import { cn } from '@/lib/utils'
import { TASK_DIFFICULTIES } from '@/types/tasks'
import type { BoardCard, BoardTaskRef } from '@/types/board'
import {
  formatHours,
  formatMinutes,
  STATUS_LABEL_KEY,
  statusBadgeVariant,
} from '@/components/board/format'

/**
 * 任务详情。网页侧：补三点估时、取消、重开、删除。
 * 领取 / 开工由客户端做。示例数据仍只读。
 */
export function TaskCardDetail({
  card,
  cardsById,
  live = false,
  onClose,
  onOpenCard,
  onMutated,
}: {
  card: BoardCard | null
  cardsById: Map<string, BoardCard>
  live?: boolean
  onClose: () => void
  onOpenCard: (id: string) => void
  onMutated?: () => void | Promise<void>
}) {
  const { t, locale } = useI18n()
  const flash = useFlash()
  const [busy, setBusy] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [optimistic, setOptimistic] = useState('')
  const [likely, setLikely] = useState('')
  const [pessimistic, setPessimistic] = useState('')
  const [actualHours, setActualHours] = useState('')

  const hasEstimate = Boolean(card && (card.estimateConfirmed || card.estimateHours > 0))
  const cardRef = useRef(card)
  cardRef.current = card
  const estimateSignature = card
    ? [
        card.id,
        card.estimateOptimistic,
        card.estimateLikely,
        card.estimatePessimistic,
        card.estimateConfirmed,
        card.estimateHours,
        card.actualMinutes,
      ].join(':')
    : ''

  useEffect(() => {
    const currentCard = cardRef.current
    if (!currentCard) return
    const filled = currentCard.estimateConfirmed || currentCard.estimateHours > 0
    setOptimistic(hourInputFromHours(currentCard.estimateOptimistic, filled))
    setLikely(hourInputFromHours(currentCard.estimateLikely, filled))
    setPessimistic(hourInputFromHours(currentCard.estimatePessimistic, filled))
    setActualHours(
      hourInputFromHours(
        minutesToHours(currentCard.actualMinutes),
        currentCard.actualMinutes != null,
      ),
    )
    setActionError(null)
  }, [estimateSignature])

  const [deleteOpen, setDeleteOpen] = useState(false)

  if (!card) return null
  const current = card

  const isCancelled = current.status === 'cancelled'
  const isSummary = current.kind === 'summary'
  const canEditEstimate = live && !isSummary
  const canMutateWork = live && !isSummary
  const oHours = parseHourInput(optimistic)
  const mHours = parseHourInput(likely)
  const pHours = parseHourInput(pessimistic)
  const previewE =
    oHours != null && mHours != null && pHours != null
      ? pertHours(oHours, mHours, pHours)
      : null

  async function run(key: string, action: () => Promise<unknown>) {
    setBusy(key)
    setActionError(null)
    try {
      await action()
      await onMutated?.()
    } catch (error) {
      const apiError =
        error instanceof ApiError
          ? error
          : new ApiError({
              status: 0,
              code: 'unknown',
              message: t('common.unknownError'),
            })
      setActionError(apiError.summary)
      flash.error(apiError.summary)
      await onMutated?.()
    } finally {
      setBusy(null)
    }
  }

  async function saveEstimate(event: React.FormEvent) {
    event.preventDefault()
    const parsed = estimateInputFromMinutes(optimistic, likely, pessimistic)
    if (!parsed.ok) {
      setActionError(
        parsed.reason === 'incomplete'
          ? t('board.detail.estimateIncomplete')
          : t('board.detail.estimateInvalid'),
      )
      return
    }
    await run('estimate', () => patchTask(current.id, { estimate: parsed.estimate }))
  }

  async function saveActual(event: React.FormEvent) {
    event.preventDefault()
    const hours = parseHourInput(actualHours)
    if (hours == null) {
      setActionError(t('task.actualInvalid'))
      return
    }
    await run('actual', () =>
      patchTask(current.id, { actual_minutes: hoursToMinutes(hours) }),
    )
  }

  async function confirmDelete() {
    setBusy('delete')
    setActionError(null)
    try {
      await deleteTask(current.id)
      setDeleteOpen(false)
      onClose()
      await onMutated?.()
    } catch (error) {
      const apiError =
        error instanceof ApiError
          ? error
          : new ApiError({
              status: 0,
              code: 'unknown',
              message: t('common.unknownError'),
            })
      setActionError(apiError.summary)
      flash.error(apiError.summary)
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
    <Modal
      open
      wide
      title={
        <span className="flex flex-wrap items-center gap-2 pr-6">
          <span
            className={cn(
              isCancelled && 'text-muted-foreground line-through decoration-muted-foreground/50',
            )}
          >
            {card.title}
          </span>
          <Badge variant={statusBadgeVariant(card.status)}>
            {t(STATUS_LABEL_KEY[card.status])}
          </Badge>
          {card.blocked ? (
            <Badge variant="warning">
              <span className="inline-flex items-center gap-1">
                <Lock className="size-3" aria-hidden />
                {t('board.blocked')}
              </span>
            </Badge>
          ) : null}
          {card.sourceChanged ? (
            <Badge variant="accent">
              <span className="inline-flex items-center gap-1">
                <AlertTriangle className="size-3" aria-hidden />
                {t('board.detail.sourceChangedBadge')}
              </span>
            </Badge>
          ) : null}
        </span>
      }
      onClose={onClose}
    >
      <div className="flex flex-col gap-5">
        {actionError ? (
          <Alert variant="error">{actionError}</Alert>
        ) : null}

        <section className="flex flex-col gap-1.5">
          <SectionLabel>{t('board.detail.body')}</SectionLabel>
          {card.body ? (
            live ? (
              <TaskMarkdown text={card.body} />
            ) : (
              <p className="whitespace-pre-wrap text-[0.95rem] leading-relaxed text-card-foreground">
                {card.body}
              </p>
            )
          ) : (
            <p className="text-[0.95rem] text-muted-foreground">
              {t('board.detail.bodyEmpty')}
            </p>
          )}
        </section>

        {live ? (
          <section className="flex flex-col gap-2">
            <SectionLabel>{t('task.difficulty')}</SectionLabel>
            {isSummary ? (
              <p className="text-[0.88rem] text-muted-foreground">
                {(card.unratedTasks ?? 0) > 0
                  ? t('task.unrated', { n: card.unratedTasks ?? 0 })
                  : t('task.difficultyNone')}
              </p>
            ) : (
              <>
                <div className="flex flex-wrap gap-1.5">
                  {TASK_DIFFICULTIES.map((point) => {
                    const selected = card.difficulty === point
                    return (
                      <button
                        key={point}
                        type="button"
                        disabled={busy != null}
                        onClick={() =>
                          void run('difficulty', () =>
                            patchTask(card.id, { difficulty: point }),
                          )
                        }
                        className={cn(
                          'min-w-9 rounded-md border px-2 py-1 font-mono text-[0.88rem] tabular-nums',
                          'outline-none focus-visible:ring-3 focus-visible:ring-ring/25',
                          selected
                            ? 'border-primary bg-primary-soft font-semibold text-heading'
                            : 'border-border text-muted-foreground hover:border-primary/40 hover:text-heading',
                          busy != null && 'opacity-55',
                        )}
                      >
                        {point}
                      </button>
                    )
                  })}
                </div>
                <p className="text-[0.78rem] text-muted-foreground">
                  {t('task.difficultyHint')}
                </p>
              </>
            )}
          </section>
        ) : null}

        {live ? (
          <TaskEstimationPanel
            key={card.id}
            taskId={card.id}
            canDifficulty={boardCanEstimateDifficulty({
              kind: card.kind,
              difficulty: card.difficulty ?? null,
              unratedTasks: card.unratedTasks ?? null,
            })}
            canTime={boardCanEstimateTime({
              kind: card.kind,
              estimateConfirmed: card.estimateConfirmed,
              unestimatedTasks: card.unestimatedTasks ?? null,
            })}
            enabled={live}
            onSucceeded={() => onMutated?.()}
          />
        ) : null}

        {canMutateWork ? (
          <section className="flex flex-col gap-3">
            <SectionLabel>{t('board.detail.actions')}</SectionLabel>
            <div className="flex flex-wrap gap-2">
              {card.status === 'done' || card.status === 'cancelled' ? (
                <Button
                  size="sm"
                  loading={busy === 'reopen'}
                  disabled={busy != null}
                  onClick={() => void run('reopen', () => reopenTask(card.id))}
                >
                  {t('board.reopen')}
                </Button>
              ) : null}
              {card.status === 'todo' || card.status === 'in_progress' ? (
                <Button
                  size="sm"
                  variant="danger"
                  loading={busy === 'cancel'}
                  disabled={busy != null}
                  onClick={() => void run('cancel', () => cancelTask(card.id))}
                >
                  {t('board.cancelTask')}
                </Button>
              ) : null}
              <Button
                size="sm"
                variant="danger"
                disabled={busy != null}
                onClick={() => setDeleteOpen(true)}
              >
                {t('board.detail.delete')}
              </Button>
            </div>
          </section>
        ) : null}

        <section className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <SectionLabel>{t('board.detail.estimate')}</SectionLabel>
            {hasEstimate && !card.estimateConfirmed ? (
              <Badge variant="warning">{t('board.estimateUnconfirmed')}</Badge>
            ) : null}
          </div>
          {canEditEstimate ? (
            <form className="flex flex-col gap-3" onSubmit={(event) => void saveEstimate(event)}>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Field label={t('board.detail.estimateO')}>
                  <TextInput
                    type="number"
                    min="0"
                    step="1"
                    inputMode="numeric"
                    value={optimistic}
                    disabled={busy != null}
                    onChange={(event) => setOptimistic(event.target.value)}
                  />
                </Field>
                <Field label={t('board.detail.estimateM')}>
                  <TextInput
                    type="number"
                    min="0"
                    step="1"
                    inputMode="numeric"
                    value={likely}
                    disabled={busy != null}
                    onChange={(event) => setLikely(event.target.value)}
                  />
                </Field>
                <Field label={t('board.detail.estimateP')}>
                  <TextInput
                    type="number"
                    min="0"
                    step="1"
                    inputMode="numeric"
                    value={pessimistic}
                    disabled={busy != null}
                    onChange={(event) => setPessimistic(event.target.value)}
                  />
                </Field>
                <EstimateCell
                  label={t('board.detail.estimateE')}
                  value={previewE != null ? formatMinutes(previewE) : '—'}
                  emphasize
                />
              </div>
              <p className="text-[0.78rem] text-muted-foreground">
                {t('board.detail.estimateHintLive')}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="submit"
                  size="sm"
                  variant="primary"
                  loading={busy === 'estimate'}
                  disabled={busy != null}
                >
                  {t('board.detail.estimateSave')}
                </Button>
              </div>
            </form>
          ) : live && isSummary ? (
            <>
              {hasEstimate ? (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <EstimateCell
                    label={t('board.detail.estimateO')}
                    value={formatMinutes(card.estimateOptimistic)}
                  />
                  <EstimateCell
                    label={t('board.detail.estimateM')}
                    value={formatMinutes(card.estimateLikely)}
                  />
                  <EstimateCell
                    label={t('board.detail.estimateP')}
                    value={formatMinutes(card.estimatePessimistic)}
                  />
                  <EstimateCell
                    label={t('board.detail.estimateE')}
                    value={formatMinutes(card.estimateHours)}
                    emphasize
                  />
                </div>
              ) : (
                <p className="text-[0.88rem] text-muted-foreground">
                  {t('board.detail.estimateEmpty')}
                </p>
              )}
              <p className="text-[0.78rem] text-muted-foreground">
                {t('board.detail.summaryEstimate')}
                {(card.unestimatedTasks ?? 0) > 0
                  ? ` ${t('task.unestimated', { n: card.unestimatedTasks ?? 0 })}`
                  : ''}
              </p>
            </>
          ) : hasEstimate ? (
            <>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <EstimateCell
                  label={t('board.detail.estimateO')}
                  value={formatMinutes(card.estimateOptimistic)}
                />
                <EstimateCell
                  label={t('board.detail.estimateM')}
                  value={formatMinutes(card.estimateLikely)}
                />
                <EstimateCell
                  label={t('board.detail.estimateP')}
                  value={formatMinutes(card.estimatePessimistic)}
                />
                <EstimateCell
                  label={t('board.detail.estimateE')}
                  value={formatMinutes(card.estimateHours)}
                  emphasize
                />
              </div>
              <p className="text-[0.78rem] text-muted-foreground">
                {t('board.detail.estimateHint')}
              </p>
            </>
          ) : (
            <p className="text-[0.88rem] text-muted-foreground">
              {t('board.detail.estimateEmpty')}
            </p>
          )}
        </section>

        {live ? (
          <section className="flex flex-col gap-2">
            <SectionLabel>{t('task.actual')}</SectionLabel>
            {isSummary ? (
              <>
                <p className="font-mono text-[0.95rem] tabular-nums text-heading">
                  {card.actualMinutes != null
                    ? formatHours(minutesToHours(card.actualMinutes))
                    : t('task.actualNone')}
                </p>
                <p className="text-[0.78rem] text-muted-foreground">
                  {t('task.summaryActual')}
                  {(card.unmeasuredTasks ?? 0) > 0
                    ? ` ${t('task.unmeasured', { n: card.unmeasuredTasks ?? 0 })}`
                    : ''}
                </p>
              </>
            ) : (
              <form className="flex flex-col gap-3" onSubmit={(event) => void saveActual(event)}>
                <Field label={t('task.actual')} hint={t('task.actualHint')}>
                  <TextInput
                    type="number"
                    min="0"
                    step="0.25"
                    inputMode="decimal"
                    value={actualHours}
                    disabled={busy != null}
                    onChange={(event) => setActualHours(event.target.value)}
                  />
                </Field>
                <Button
                  type="submit"
                  size="sm"
                  variant="primary"
                  loading={busy === 'actual'}
                  disabled={busy != null}
                >
                  {t('task.actualSave')}
                </Button>
              </form>
            )}
          </section>
        ) : null}

        <section className="flex flex-col gap-2">
          <SectionLabel>{t('board.detail.hierarchy')}</SectionLabel>
          <div className="flex flex-col gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2.5">
            <div className="flex items-start gap-2 text-[0.88rem]">
              <span className="shrink-0 text-muted-foreground">
                {t('board.detail.parent')}
              </span>
              {card.parent ? (
                <TaskRefButton
                  refItem={card.parent}
                  cardsById={cardsById}
                  onOpenCard={onOpenCard}
                />
              ) : (
                <span className="text-muted-foreground">
                  {t('board.detail.noParent')}
                </span>
              )}
            </div>
            <div className="flex items-start gap-2 text-[0.88rem]">
              <span className="shrink-0 text-muted-foreground">
                {t('board.detail.children')}
              </span>
              {card.children.length === 0 ? (
                <span className="text-muted-foreground">
                  {t('board.detail.noChildren')}
                </span>
              ) : (
                <ul className="flex min-w-0 flex-col gap-1">
                  {card.children.map((child) => (
                    <li key={child.id}>
                      <TaskRefButton
                        refItem={child}
                        cardsById={cardsById}
                        onOpenCard={onOpenCard}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </section>

        {live ? null : (
          <section className="grid gap-3 sm:grid-cols-2">
            <DepList
              title={t('board.detail.dependsOn')}
              empty={t('board.detail.noDependsOn')}
              items={card.dependsOn}
              cardsById={cardsById}
              onOpenCard={onOpenCard}
              highlightBlocked
            />
            <DepList
              title={t('board.detail.dependents')}
              empty={t('board.detail.noDependents')}
              items={card.dependents}
              cardsById={cardsById}
              onOpenCard={onOpenCard}
            />
          </section>
        )}

        <section className="flex flex-col gap-2">
          <SectionLabel>{t('board.detail.sources')}</SectionLabel>
          {card.documentId ? (
            <Link
              to={`/documents/${encodeURIComponent(card.documentId)}`}
              className="text-[0.88rem] text-primary underline decoration-primary/40 underline-offset-2 hover:decoration-primary"
            >
              {t('board.detail.openSourceDoc')}
            </Link>
          ) : card.sources.length === 0 ? (
            <p className="text-[0.88rem] text-muted-foreground">
              {t('board.detail.noSources')}
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {card.sources.map((src) => (
                <li
                  key={src.id}
                  className="rounded-lg border border-border bg-card px-3 py-2.5"
                >
                  <div className="text-[0.88rem] font-medium text-heading">
                    {src.docTitle}
                  </div>
                  <p className="mt-1 text-[0.82rem] text-muted-foreground">
                    {src.excerpt}
                  </p>
                </li>
              ))}
            </ul>
          )}
          {card.sourceChanged ? (
            <p className="text-[0.82rem] text-info">
              {t('board.sourceChanged')}
            </p>
          ) : null}
        </section>

        <section className="flex flex-col gap-2">
          <SectionLabel>{t('board.detail.timestamps')}</SectionLabel>
          <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="rounded-lg border border-border px-3 py-2">
              <dt className="text-[0.75rem] text-muted-foreground">
                {t('board.detail.startedAt')}
              </dt>
              <dd className="mt-0.5 font-mono text-[0.88rem] tabular-nums text-heading">
                {card.startedAt
                  ? formatDateTime(card.startedAt, locale)
                  : t('board.detail.notStarted')}
              </dd>
            </div>
            <div className="rounded-lg border border-border px-3 py-2">
              <dt className="text-[0.75rem] text-muted-foreground">
                {t('board.detail.completedAt')}
              </dt>
              <dd className="mt-0.5 font-mono text-[0.88rem] tabular-nums text-heading">
                {card.completedAt
                  ? formatDateTime(card.completedAt, locale)
                  : t('board.detail.notCompleted')}
              </dd>
            </div>
          </dl>
        </section>

        <p className="text-[0.78rem] text-muted-foreground">
          {live ? t('board.detail.readonlyHintLive') : t('board.detail.readonlyHint')}
        </p>
      </div>
    </Modal>
    <ConfirmDialog
      open={deleteOpen}
      title={t('board.detail.delete')}
      confirmLabel={t('common.delete')}
      loading={busy === 'delete'}
      onCancel={() => setDeleteOpen(false)}
      onConfirm={() => void confirmDelete()}
    >
      {t('board.detail.deleteConfirm')}
    </ConfirmDialog>
    </>
  )
}

function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <h3 className="text-[0.75rem] font-semibold tracking-wide text-muted-foreground uppercase">
      {children}
    </h3>
  )
}

function EstimateCell({
  label,
  value,
  emphasize,
}: {
  label: string
  value: string
  emphasize?: boolean
}) {
  return (
    <div
      className={cn(
        'rounded-lg border border-border px-3 py-2',
        emphasize && 'border-primary/30 bg-primary-soft/40',
      )}
    >
      <div className="text-[0.72rem] text-muted-foreground">{label}</div>
      <div
        className={cn(
          'mt-0.5 font-mono text-[1rem] tabular-nums',
          emphasize ? 'font-semibold text-heading' : 'text-heading',
        )}
      >
        {value}
      </div>
    </div>
  )
}

function DepList({
  title,
  empty,
  items,
  cardsById,
  onOpenCard,
  highlightBlocked,
}: {
  title: string
  empty: string
  items: BoardTaskRef[]
  cardsById: Map<string, BoardCard>
  onOpenCard: (id: string) => void
  highlightBlocked?: boolean
}) {
  const { t } = useI18n()
  return (
    <div className="flex flex-col gap-2">
      <SectionLabel>{title}</SectionLabel>
      {items.length === 0 ? (
        <p className="text-[0.88rem] text-muted-foreground">{empty}</p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {items.map((item) => {
            const open =
              highlightBlocked &&
              (item.status === 'todo' ||
                item.status === 'in_progress' ||
                item.status === 'pending_review')
            return (
              <li
                key={item.id}
                className={cn(
                  'flex items-center gap-2 rounded-md border border-border px-2.5 py-1.5',
                  open && 'border-l-[3px] border-l-warning',
                )}
              >
                <TaskRefButton
                  refItem={item}
                  cardsById={cardsById}
                  onOpenCard={onOpenCard}
                />
                {open ? (
                  <span
                    className="ml-auto shrink-0 text-[0.7rem] font-semibold text-warning"
                    title={t('board.blocked')}
                  >
                    <Lock className="size-3" aria-hidden />
                  </span>
                ) : null}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

function TaskRefButton({
  refItem,
  cardsById,
  onOpenCard,
}: {
  refItem: BoardTaskRef
  cardsById: Map<string, BoardCard>
  onOpenCard: (id: string) => void
}) {
  const { t } = useI18n()
  const onBoard = cardsById.has(refItem.id)

  if (!onBoard) {
    return (
      <span className="min-w-0 text-[0.88rem] text-heading">
        <span className="font-medium">{refItem.title}</span>
        <span className="ml-1.5 text-[0.75rem] text-muted-foreground">
          ({t(STATUS_LABEL_KEY[refItem.status])})
        </span>
      </span>
    )
  }

  return (
    <button
      type="button"
      onClick={() => onOpenCard(refItem.id)}
      className="min-w-0 rounded text-left text-[0.88rem] text-primary outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/25"
    >
      <span className="font-medium">{refItem.title}</span>
      <span className="ml-1.5 text-[0.75rem] text-muted-foreground no-underline">
        ({t(STATUS_LABEL_KEY[refItem.status])})
      </span>
    </button>
  )
}
