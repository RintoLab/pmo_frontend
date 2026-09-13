import { type ReactNode, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  Ban,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  FileText,
  Flag,
  Gauge,
  Loader2,
  Lock,
  Maximize2,
  Minimize2,
  Sparkles,
  Timer,
  Trash2,
  type LucideIcon,
} from 'lucide-react'
import {
  cancelTask,
  deleteTask,
  listTaskDependencies,
  patchTask,
  transitionTaskWithClaim,
} from '@/api/tasks'
import { ApiError } from '@/api/errors'
import {
  TaskEstimationController,
  type EstimationSlot,
} from '@/components/board/TaskEstimationPanel'
import { TaskMarkdown } from '@/components/board/TaskMarkdown'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { badgeVariants } from '@/components/ui/badgeVariants'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { TextInput } from '@/components/ui/field'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Modal } from '@/components/ui/modal'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useFlash } from '@/components/ui/flashContext'
import { useAsync } from '@/hooks/useAsync'
import { useConversationLauncher } from '@/hooks/ConversationLauncherContext'
import { useI18n } from '@/i18n/context'
import { formatDateTime } from '@/lib/format'
import { formatIsoDay } from '@/lib/date'
import { schedulingErrorMessage } from '@/lib/scheduleErrors'
import {
  estimateInputFromMinutes,
  hourInputFromHours,
  minutesToHours,
  parseActualMinutesInput,
  parseHourInput,
  pertHours,
} from '@/lib/taskEstimate'
import {
  boardCanEstimateDifficulty,
  boardCanEstimateTime,
} from '@/lib/taskEstimation'
import { cn } from '@/lib/utils'
import { taskStatusOptions } from '@/lib/taskStatus'
import {
  TASK_DIFFICULTIES,
  TASK_PRIORITIES,
  type TaskDifficulty,
  type TaskPriority,
} from '@/types/tasks'
import type { BoardCard, BoardTaskRef, BoardTaskStatus } from '@/types/board'
import {
  formatHours,
  formatMinutes,
  formatPriority,
  STATUS_LABEL_KEY,
  statusBadgeVariant,
} from '@/components/board/format'

/** 引用 chip 上的状态圆点颜色 */
const STATUS_DOT: Record<BoardTaskStatus, string> = {
  backlog: 'bg-muted-foreground/30',
  todo: 'bg-muted-foreground/45',
  in_progress: 'bg-primary',
  pending_review: 'bg-warning',
  done: 'bg-success',
  cancelled: 'bg-destructive',
}

/**
 * 任务详情。网页侧：编辑属性、切换状态、问 AI、取消、删除。示例数据仍只读。
 *
 * 布局：左侧阅读说明与来源，右侧编辑属性并查看层级、依赖；窄屏按此顺序堆叠。
 * 属性仍通过下拉与气泡编辑，关闭即持久化。默认宽版，可放大至窗口可用空间。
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
  const openConversation = useConversationLauncher()
  const [busy, setBusy] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [optimistic, setOptimistic] = useState('')
  const [likely, setLikely] = useState('')
  const [pessimistic, setPessimistic] = useState('')
  const [actualMinutesInput, setActualMinutesInput] = useState('')
  const [plannedDate, setPlannedDate] = useState('')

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
        card.plannedStartOn,
        card.firstPlannedOn,
        card.priority,
        card.unscheduledTasks,
      ].join(':')
    : ''

  const dependenciesQuery = useAsync(
    async (signal) => {
      if (!card || !live) {
        return { taskId: null, data: { depends_on: [], dependents: [] } }
      }
      return {
        taskId: card.id,
        data: (await listTaskDependencies(card.id, signal)).data,
      }
    },
    [card?.id, live],
  )

  useEffect(() => {
    const currentCard = cardRef.current
    if (!currentCard) return
    const filled = currentCard.estimateConfirmed || currentCard.estimateHours > 0
    setOptimistic(hourInputFromHours(currentCard.estimateOptimistic, filled))
    setLikely(hourInputFromHours(currentCard.estimateLikely, filled))
    setPessimistic(hourInputFromHours(currentCard.estimatePessimistic, filled))
    setActualMinutesInput(String(currentCard.actualMinutes ?? ''))
    setPlannedDate(currentCard.plannedStartOn ?? '')
    setActionError(null)
  }, [estimateSignature])

  const [deleteOpen, setDeleteOpen] = useState(false)
  const [zoomed, setZoomed] = useState(false)

  if (!card) return null
  const current = card
  const dependencyData = dependenciesQuery.data?.taskId === current.id
    ? dependenciesQuery.data.data
    : null
  const dependsOn = live
    ? (dependencyData?.depends_on ?? []).map(taskDependencyRef)
    : current.dependsOn
  const dependents = live
    ? (dependencyData?.dependents ?? []).map(taskDependencyRef)
    : current.dependents

  const isCancelled = current.status === 'cancelled'
  const isSummary = current.kind === 'summary'
  const editable = live && !isSummary
  const statusOptions = taskStatusOptions(current)
  const canEstimateDifficulty = boardCanEstimateDifficulty({
    kind: current.kind,
    difficulty: current.difficulty ?? null,
    unratedTasks: current.unratedTasks ?? null,
  })
  const canEstimateTime = boardCanEstimateTime({
    kind: current.kind,
    estimateConfirmed: current.estimateConfirmed,
    unestimatedTasks: current.unestimatedTasks ?? null,
  })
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
      const message = schedulingErrorMessage(
        apiError,
        (id) => cardsById.get(id)?.title,
      )
      setActionError(message)
      flash.error(message)
      await onMutated?.()
    } finally {
      setBusy(null)
    }
  }

  /** 估时气泡关闭时：有改动且合法则保存，否则静默还原（非法改动提示一下） */
  function commitEstimate() {
    const filled = current.estimateConfirmed || current.estimateHours > 0
    const origO = hourInputFromHours(current.estimateOptimistic, filled)
    const origM = hourInputFromHours(current.estimateLikely, filled)
    const origP = hourInputFromHours(current.estimatePessimistic, filled)
    if (optimistic === origO && likely === origM && pessimistic === origP) return
    const parsed = estimateInputFromMinutes(optimistic, likely, pessimistic)
    if (!parsed.ok) {
      flash.error(
        parsed.reason === 'incomplete'
          ? t('board.detail.estimateIncomplete')
          : parsed.reason === 'too_large'
            ? t('planning.error.estimateTooLarge')
            : t('board.detail.estimateInvalid'),
      )
      setOptimistic(origO)
      setLikely(origM)
      setPessimistic(origP)
      return
    }
    void run('estimate', () =>
      patchTask(current.id, { estimate: parsed.estimate }),
    )
  }

  /** 耗时气泡关闭时：有改动且合法则保存，否则还原 */
  function commitActual() {
    const origInput = String(current.actualMinutes ?? '')
    if (actualMinutesInput === origInput) return
    const minutes = parseActualMinutesInput(actualMinutesInput)
    if (minutes == null) {
      if (actualMinutesInput.trim() !== '') flash.error(t('task.actualInvalid'))
      setActualMinutesInput(origInput)
      return
    }
    if (current.actualMinutes != null && minutes === current.actualMinutes) {
      setActualMinutesInput(origInput)
      return
    }
    void run('actual', () =>
      patchTask(current.id, { actual_minutes: minutes }),
    )
  }

  function commitPlannedDate() {
    const original = current.plannedStartOn ?? ''
    if (plannedDate === original) return
    void run('planned', () =>
      patchTask(current.id, { planned_start_on: plannedDate || null }),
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

  // 汇总节点：把「N 条未打点 / 未估时 / 未记耗时」收成一行小字
  const summaryNotes: string[] = []
  if (isSummary && live) {
    if ((current.unratedTasks ?? 0) > 0)
      summaryNotes.push(t('task.unrated', { n: current.unratedTasks ?? 0 }))
    if ((current.unestimatedTasks ?? 0) > 0)
      summaryNotes.push(t('task.unestimated', { n: current.unestimatedTasks ?? 0 }))
    if ((current.unmeasuredTasks ?? 0) > 0)
      summaryNotes.push(t('task.unmeasured', { n: current.unmeasuredTasks ?? 0 }))
    if ((current.unscheduledTasks ?? 0) > 0)
      summaryNotes.push(t('task.unscheduled', { n: current.unscheduledTasks ?? 0 }))
  }

  return (
    <TaskEstimationController
      key={current.id}
      taskId={current.id}
      enabled={live}
      onSucceeded={() => onMutated?.()}
    >
      {(estimation) => (
        <>
          <Modal
            open
            zoomed={zoomed}
            className={cn(
              'overflow-hidden',
              zoomed
                ? 'h-[88dvh] max-h-[88dvh] sm:max-w-none'
                : 'max-h-[84dvh] sm:max-w-[1040px]',
            )}
            headerClassName="shrink-0 border-b border-border px-5 pt-5 pb-5 md:px-7"
            bodyClassName="flex min-h-0 flex-1 flex-col p-0"
            footerClassName="mt-0 shrink-0 bg-muted/35 px-5 py-4 md:px-7"
            title={
              <span className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xl leading-snug [overflow-wrap:anywhere] md:text-2xl">
                <button
                  type="button"
                  aria-description={t('board.detail.copyLink')}
                  className={cn(
                    'min-w-0 cursor-pointer rounded-sm text-left focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/25',
                    isCancelled && 'text-muted-foreground line-through decoration-muted-foreground/50',
                  )}
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(`rinto://task/${encodeURIComponent(current.id)}`)
                      flash.success(t('board.detail.linkCopied'))
                    } catch {
                      flash.error(t('board.detail.copyLinkFailed'))
                    }
                  }}
                >
                  {current.title}
                </button>
                {editable && statusOptions.length > 0 ? (
                  <DropdownMenu modal={false}>
                    <DropdownMenuTrigger asChild disabled={busy != null}>
                      <button
                        type="button"
                        aria-label={`${t('board.detail.changeStatus')}: ${t(STATUS_LABEL_KEY[current.status])}`}
                        className={cn(
                          badgeVariants({ variant: statusBadgeVariant(current.status) }),
                          'shrink-0 cursor-pointer gap-1.5 font-[family-name:var(--ui)] outline-none transition-colors hover:ring-1 hover:ring-border-strong focus-visible:ring-3 focus-visible:ring-ring/25 disabled:cursor-not-allowed disabled:opacity-55',
                        )}
                      >
                        {t(STATUS_LABEL_KEY[current.status])}
                        {busy && ['start', 'complete', 'cancel', 'reopen'].includes(busy) ? (
                          <Loader2 className="size-3 animate-spin" aria-hidden />
                        ) : (
                          <ChevronDown className="size-3" aria-hidden />
                        )}
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start">
                      {statusOptions.map((option) => (
                        <DropdownMenuItem
                          key={option.status}
                          disabled={busy != null || !option.action}
                          onSelect={() => {
                            const action = option.action
                            if (busy != null || !action) return
                            void run(action, () => transitionTaskWithClaim(current.id, action))
                          }}
                        >
                          <span className={cn('size-1.5 rounded-full', STATUS_DOT[option.status])} aria-hidden />
                          {t(STATUS_LABEL_KEY[option.status])}
                          {!option.action || option.autoClaim ? (
                            <span className="ml-2 text-xs text-muted-foreground">
                              {t(option.autoClaim ? 'board.detail.autoClaim' : 'board.detail.statusUnavailable')}
                            </span>
                          ) : null}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : (
                  <Badge variant={statusBadgeVariant(current.status)} className="font-[family-name:var(--ui)]">
                    {t(STATUS_LABEL_KEY[current.status])}
                  </Badge>
                )}
              </span>
            }
            headerExtra={current.blocked || current.sourceChanged ? (
              <div className="flex flex-wrap items-center gap-2 pt-2">
                {current.blocked ? (
                  <Badge variant="warning">
                    <span className="inline-flex items-center gap-1">
                      <Lock className="size-3" aria-hidden />
                      {t('board.blocked')}
                    </span>
                  </Badge>
                ) : null}
                {current.sourceChanged ? (
                  <Badge variant="accent">
                    <span className="inline-flex items-center gap-1">
                      <AlertTriangle className="size-3" aria-hidden />
                      {t('board.detail.sourceChangedBadge')}
                    </span>
                  </Badge>
                ) : null}
              </div>
            ) : null}
            headerActions={
              <>
                <IconButton
                  title={zoomed ? t('board.detail.zoomOut') : t('board.detail.zoomIn')}
                  aria-label={zoomed ? t('board.detail.zoomOut') : t('board.detail.zoomIn')}
                  aria-pressed={zoomed}
                  onClick={() => setZoomed((v) => !v)}
                >
                  {zoomed ? (
                    <Minimize2 aria-hidden className="size-4" />
                  ) : (
                    <Maximize2 aria-hidden className="size-4" />
                  )}
                </IconButton>
              </>
            }
            onClose={onClose}
            footer={
              <div className="flex w-full flex-wrap items-center justify-between gap-3">
                <p className="text-[0.75rem] text-muted-foreground">
                  {live
                    ? t(current.status === 'backlog' ? 'board.detail.statusNeedsPlan' : statusOptions.length > 0 ? 'board.detail.readonlyHintLive' : 'board.detail.statusNotSwitchable')
                    : t('board.detail.readonlyHint')}
                </p>
                {live && (openConversation || editable) ? (
                  <div role="group" aria-label={t('common.actions')} className="ml-auto flex shrink-0 items-center gap-1.5">
                    {openConversation ? (
                      <IconButton
                        title={t('board.detail.askAi')}
                        aria-label={t('board.detail.askAi')}
                        className="size-9 bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary"
                        disabled={busy != null}
                        onClick={() => void run('askAi', async () => {
                          const opened = await openConversation({
                            key: `task:${current.id}`,
                            type: 'task',
                            id: current.id,
                            title: current.title,
                            href: `/planning?task=${encodeURIComponent(current.id)}`,
                            ref: { type: 'task', id: current.id },
                          })
                          if (opened) onClose()
                        })}
                      >
                        {busy === 'askAi' ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Sparkles className="size-4" aria-hidden />}
                      </IconButton>
                    ) : null}
                    {editable ? (
                      <>
                        {openConversation ? <span aria-hidden className="mx-2 h-5 border-l border-border" /> : null}
                        <IconButton
                          title={t('board.detail.terminate')}
                          aria-label={t('board.detail.terminate')}
                          className="size-9 hover:bg-warning/10 hover:text-warning"
                          disabled={busy != null || (current.status !== 'todo' && current.status !== 'in_progress')}
                          onClick={() => void run('cancel', () => cancelTask(current.id))}
                        >
                          {busy === 'cancel' ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Ban className="size-4" aria-hidden />}
                        </IconButton>
                        <IconButton
                          title={t('board.detail.delete')}
                          aria-label={t('board.detail.delete')}
                          className="size-9 text-destructive hover:bg-destructive-soft hover:text-destructive"
                          disabled={busy != null}
                          onClick={() => setDeleteOpen(true)}
                        >
                          <Trash2 className="size-4" aria-hidden />
                        </IconButton>
                      </>
                    ) : null}
                  </div>
                ) : null}
              </div>
            }
          >
            <div className="grid flex-1 shrink-0 md:grid-cols-[minmax(0,1fr)_300px]">
              <div className="flex min-w-0 flex-col gap-7 p-5 [overflow-wrap:anywhere] md:min-h-[420px] md:p-7">
                {actionError ? (
                  <Alert variant="error">{actionError}</Alert>
                ) : null}

                {estimation.missingActor ? (
                  <Alert
                    variant="warning"
                    title={t('error.code.no_estimation_ai')}
                  >
                    <Link to="/settings/actors" className="underline">
                      {t('task.estimation.openSettings')}
                    </Link>
                  </Alert>
                ) : null}

                <section className="flex flex-col gap-1.5">
                  <SectionLabel>{t('board.detail.body')}</SectionLabel>
                  {current.body ? (
                    live ? (
                      <div className="min-w-0">
                        <TaskMarkdown
                          text={current.body}
                          className={
                            zoomed
                              ? 'text-[1.15rem] leading-8 [&_pre]:text-[1.05rem]'
                              : 'text-base leading-7'
                          }
                        />
                      </div>
                    ) : (
                      <p
                        className={cn(
                          'whitespace-pre-wrap text-card-foreground',
                          zoomed
                            ? 'text-[1.15rem] leading-8'
                            : 'text-base leading-7',
                        )}
                      >
                        {current.body}
                      </p>
                    )
                  ) : (
                    <p
                      className={cn(
                        'text-muted-foreground',
                        zoomed ? 'text-[1.1rem]' : 'text-[0.95rem]',
                      )}
                    >
                      {t('board.detail.bodyEmpty')}
                    </p>
                  )}
                </section>

                <section className="flex flex-col gap-3 border-t border-border pt-6">
                  <SectionLabel>{t('board.detail.sources')}</SectionLabel>
                  {current.documentId ? (
                    <Link
                      to={`/documents/${encodeURIComponent(current.documentId)}`}
                      className="inline-flex w-fit items-center gap-1.5 rounded text-[0.88rem] text-primary outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/25"
                    >
                      <FileText aria-hidden className="size-3.5" />
                      {t('board.detail.openSourceDoc')}
                    </Link>
                  ) : current.sources.length === 0 ? (
                    <p className="text-[0.88rem] text-muted-foreground">
                      {t('board.detail.noSources')}
                    </p>
                  ) : (
                    <ul className="flex flex-col gap-2">
                      {current.sources.map((src) => (
                        <li key={src.id} className="rounded-lg bg-muted/70 px-3 py-2.5">
                          <div className="text-[0.88rem] font-medium text-heading">
                            {src.docTitle}
                          </div>
                          <p className="mt-0.5 text-[0.82rem] text-muted-foreground">
                            {src.excerpt}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                  {current.sourceChanged ? (
                    <p className="text-[0.82rem] text-info">{t('board.sourceChanged')}</p>
                  ) : null}
                </section>

              </div>
              <aside
                aria-label={t('board.detail.properties')}
                className="flex min-w-0 flex-col gap-6 border-t border-border bg-muted/35 p-5 md:border-t-0 md:border-l"
              >
                <section className="flex flex-col gap-3">
                  <SectionLabel>{t('board.detail.properties')}</SectionLabel>
                  <div className="flex flex-col gap-3">
                    <div className="-mx-1.5 flex flex-col gap-1">
                      {live ? (
                        <DropdownMenu modal={false}>
                          <DropdownMenuTrigger asChild disabled={busy != null}>
                            <MetaButton icon={Flag} label={t('task.priority')}>
                              {formatPriority(current.priority)} · {t(`task.priority.${current.priority}`)}
                            </MetaButton>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="start">
                            <DropdownMenuLabel>{t('task.priorityHint')}</DropdownMenuLabel>
                            <DropdownMenuRadioGroup
                              value={String(current.priority)}
                              onValueChange={(value) =>
                                void run('priority', () =>
                                  patchTask(current.id, {
                                    priority: Number(value) as TaskPriority,
                                  }),
                                )
                              }
                            >
                              {TASK_PRIORITIES.map((priority) => (
                                <DropdownMenuRadioItem key={priority} value={String(priority)}>
                                  {formatPriority(priority)} · {t(`task.priority.${priority}`)}
                                </DropdownMenuRadioItem>
                              ))}
                            </DropdownMenuRadioGroup>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      ) : (
                        <MetaItem icon={Flag} label={t('task.priority')}>
                          {formatPriority(current.priority)} · {t(`task.priority.${current.priority}`)}
                        </MetaItem>
                      )}

                      {!isSummary ? (
                        editable ? (
                          <Popover onOpenChange={(next) => { if (!next) commitPlannedDate() }}>
                            <PopoverTrigger asChild disabled={busy != null}>
                              <MetaButton icon={CalendarDays} label={t('task.planned')}>
                                {current.plannedStartOn
                                  ? formatIsoDay(current.plannedStartOn, locale)
                                  : t('task.backlog')}
                              </MetaButton>
                            </PopoverTrigger>
                            <PopoverContent className="w-64" align="start">
                              <div className="flex flex-col gap-2">
                                <TextInput
                                  type="date"
                                  value={plannedDate}
                                  disabled={busy != null}
                                  onChange={(event) => setPlannedDate(event.target.value)}
                                />
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  disabled={busy != null || plannedDate === ''}
                                  onClick={() => setPlannedDate('')}
                                >
                                  {t('task.moveToBacklog')}
                                </Button>
                                <p className="text-[0.72rem] leading-snug text-muted-foreground">
                                  {t('task.plannedHint')}
                                </p>
                              </div>
                            </PopoverContent>
                          </Popover>
                        ) : (
                          <MetaItem icon={CalendarDays} label={t('task.planned')}>
                            {current.plannedStartOn
                              ? formatIsoDay(current.plannedStartOn, locale)
                              : t('task.backlog')}
                          </MetaItem>
                        )
                      ) : null}

                      {!isSummary ? (
                        editable ? (
                          <span className="flex min-w-0 items-center gap-1">
                            <DropdownMenu modal={false}>
                              <DropdownMenuTrigger asChild disabled={busy != null}>
                                <MetaButton icon={Gauge} label={t('task.difficulty')}>
                                  {current.difficulty ?? (
                                    <span className="font-sans font-normal text-muted-foreground">
                                      {t('task.difficultyNone')}
                                    </span>
                                  )}
                                </MetaButton>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="start">
                                <DropdownMenuLabel>{t('task.difficultyHint')}</DropdownMenuLabel>
                                <DropdownMenuRadioGroup
                                  value={String(current.difficulty ?? '')}
                                  onValueChange={(value) =>
                                    void run('difficulty', () =>
                                      patchTask(current.id, {
                                        difficulty: Number(value) as TaskDifficulty,
                                      }),
                                    )
                                  }
                                >
                                  {TASK_DIFFICULTIES.map((point) => (
                                    <DropdownMenuRadioItem key={point} value={String(point)}>
                                      <span className="font-mono tabular-nums">{point}</span>
                                    </DropdownMenuRadioItem>
                                  ))}
                                </DropdownMenuRadioGroup>
                              </DropdownMenuContent>
                            </DropdownMenu>
                            {canEstimateDifficulty ||
                            estimation.difficulty.running ||
                            estimation.difficulty.failed ? (
                              <EstimationIconButton
                                slot={estimation.difficulty}
                                label={t('task.difficultyAi')}
                                busy={estimation.busyKind === 'difficulty'}
                                disabled={busy != null}
                                onStart={() => estimation.start('difficulty')}
                              />
                            ) : null}
                          </span>
                        ) : (
                          <MetaItem icon={Gauge} label={t('task.difficulty')}>
                            {current.difficulty ?? (
                              <span className="font-sans font-normal text-muted-foreground">
                                {t('task.difficultyNone')}
                              </span>
                            )}
                          </MetaItem>
                        )
                      ) : null}

                      {editable ? (
                        <span className="flex min-w-0 items-center gap-1">
                          <Popover onOpenChange={(next) => { if (!next) commitEstimate() }}>
                            <PopoverTrigger asChild disabled={busy != null}>
                              <MetaButton
                                icon={Timer}
                                label={t('board.detail.estimateE')}
                                title={
                                  hasEstimate && !current.estimateConfirmed
                                    ? t('board.estimateUnconfirmed')
                                    : undefined
                                }
                              >
                              {hasEstimate ? (
                                <>
                                  {current.estimateConfirmed ? '' : '~'}
                                  {formatMinutes(current.estimateHours)}
                                </>
                              ) : (
                                '—'
                              )}
                            </MetaButton>
                          </PopoverTrigger>
                          <PopoverContent className="w-64" align="start">
                            <div className="flex flex-col gap-2.5">
                              <div className="grid grid-cols-3 gap-1.5">
                                {[
                                  { label: t('board.detail.estimateO'), value: optimistic, set: setOptimistic },
                                  { label: t('board.detail.estimateM'), value: likely, set: setLikely },
                                  { label: t('board.detail.estimateP'), value: pessimistic, set: setPessimistic },
                                ].map((field) => (
                                  <label key={field.label} className="flex flex-col gap-1">
                                    <span className="text-[0.72rem] text-muted-foreground">
                                      {field.label}
                                    </span>
                                    <TextInput
                                      type="number"
                                      min="0"
                                      max="480"
                                      step="1"
                                      inputMode="numeric"
                                      value={field.value}
                                      disabled={busy != null}
                                      onChange={(event) => field.set(event.target.value)}
                                      className="px-2 py-1.5"
                                    />
                                  </label>
                                ))}
                              </div>
                              <div className="flex items-baseline justify-between">
                                <span className="text-[0.78rem] text-muted-foreground">
                                  {t('board.detail.estimateE')}
                                </span>
                                <span className="font-mono text-[0.95rem] font-semibold tabular-nums text-heading">
                                  {previewE != null ? formatMinutes(previewE) : '—'}
                                </span>
                              </div>
                              <p className="text-[0.72rem] leading-snug text-muted-foreground">
                                {t('board.detail.estimateHintLive')}
                              </p>
                            </div>
                          </PopoverContent>
                          </Popover>
                          {canEstimateTime ||
                          estimation.time.running ||
                          estimation.time.failed ? (
                            <EstimationIconButton
                              slot={estimation.time}
                              label={t('task.estimateAi')}
                              busy={estimation.busyKind === 'time'}
                              disabled={busy != null}
                              onStart={() => estimation.start('time')}
                            />
                          ) : null}
                        </span>
                      ) : (
                        <MetaItem icon={Timer} label={t('board.detail.estimateE')}>
                          {hasEstimate ? (
                            <>
                              {current.estimateConfirmed ? '' : '~'}
                              {formatMinutes(current.estimateHours)}
                            </>
                          ) : (
                            '—'
                          )}
                        </MetaItem>
                      )}

                      {editable ? (
                        <Popover onOpenChange={(next) => { if (!next) commitActual() }}>
                          <PopoverTrigger asChild disabled={busy != null}>
                            <MetaButton icon={CheckCircle2} label={t('task.actual')}>
                              {current.actualMinutes != null
                                ? formatHours(minutesToHours(current.actualMinutes))
                                : '—'}
                            </MetaButton>
                          </PopoverTrigger>
                          <PopoverContent className="w-56" align="start">
                            <div className="flex flex-col gap-2">
                              <TextInput
                                type="number"
                                min="0"
                                step="1"
                                inputMode="numeric"
                                aria-label={t('task.actualMinutes')}
                                value={actualMinutesInput}
                                disabled={busy != null}
                                onChange={(event) => setActualMinutesInput(event.target.value)}
                                className="px-2.5 py-1.5"
                              />
                              <p className="text-[0.72rem] leading-snug text-muted-foreground">
                                {t('task.actualHint')}
                              </p>
                            </div>
                          </PopoverContent>
                        </Popover>
                      ) : (
                        <MetaItem icon={CheckCircle2} label={t('task.actual')}>
                          {current.actualMinutes != null
                            ? formatHours(minutesToHours(current.actualMinutes))
                            : '—'}
                        </MetaItem>
                      )}
                    </div>

                    {summaryNotes.length > 0 ? (
                      <div className="text-[0.75rem] text-muted-foreground">
                        {summaryNotes.join(' · ')}
                      </div>
                    ) : null}
                    {isSummary && live ? (
                      <div className="text-[0.75rem] text-muted-foreground">
                        {t('task.summaryScheduleHint')}
                      </div>
                    ) : null}

                    {current.firstPlannedOn ? (
                      <div className="text-[0.75rem] text-muted-foreground">
                        {t('task.firstPlanned')} {formatIsoDay(current.firstPlannedOn, locale, {
                          year: 'numeric',
                          month: 'short',
                          day: 'numeric',
                        })}
                      </div>
                    ) : null}

                    {current.startedAt || current.completedAt ? (
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5 font-mono text-[0.75rem] tabular-nums text-muted-foreground">
                        {current.startedAt ? (
                          <span>
                            {t('board.detail.startedAt')} {formatDateTime(current.startedAt, locale)}
                          </span>
                        ) : null}
                        {current.completedAt ? (
                          <span>
                            {t('board.detail.completedAt')} {formatDateTime(current.completedAt, locale)}
                          </span>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </section>
                <div aria-hidden className="border-t border-border" />
                <section className="flex flex-col gap-1.5">
                  <SectionLabel>{t('board.detail.hierarchy')}</SectionLabel>
                  <div className="flex flex-col gap-1.5">
                    <RefRow label={t('board.detail.parent')}>
                      {current.parent ? (
                        <RefChip
                          refItem={current.parent}
                          cardsById={cardsById}
                          onOpenCard={onOpenCard}
                        />
                      ) : (
                        <RefEmpty>{t('board.detail.noParent')}</RefEmpty>
                      )}
                    </RefRow>
                    <RefRow label={t('board.detail.children')}>
                      {current.children.length === 0 ? (
                        <RefEmpty>{t('board.detail.noChildren')}</RefEmpty>
                      ) : (
                        current.children.map((child) => (
                          <RefChip
                            key={child.id}
                            refItem={child}
                            cardsById={cardsById}
                            onOpenCard={onOpenCard}
                          />
                        ))
                      )}
                    </RefRow>
                  </div>
                </section>

                {dependenciesQuery.error ? (
                  <Alert variant="warning">{dependenciesQuery.error.summary}</Alert>
                ) : null}
                <section className="grid gap-5">
                  <DepGroup
                    title={t('board.detail.dependsOn')}
                    empty={t('board.detail.noDependsOn')}
                    items={dependsOn}
                    cardsById={cardsById}
                    onOpenCard={onOpenCard}
                    highlightBlocked
                  />
                  <DepGroup
                    title={t('board.detail.dependents')}
                    empty={t('board.detail.noDependents')}
                    items={dependents}
                    cardsById={cardsById}
                    onOpenCard={onOpenCard}
                  />
                </section>

              </aside>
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
      )}
    </TaskEstimationController>
  )
}

function taskDependencyRef(task: {
  id: string
  title: string
  status: 'open' | 'in_progress' | 'done' | 'cancelled'
}): BoardTaskRef {
  return {
    id: task.id,
    title: task.title,
    status: task.status === 'open' ? 'todo' : task.status,
  }
}

function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <h3 className="text-[0.75rem] font-semibold tracking-wide text-muted-foreground uppercase">
      {children}
    </h3>
  )
}

/** 侧栏属性：图标与标签靠左，值靠右。 */
function MetaItem({
  icon: Icon,
  label,
  children,
}: {
  icon: LucideIcon
  label: string
  children: ReactNode
}) {
  return (
    <span className="flex min-w-0 items-center gap-2 px-1.5 py-2 text-[0.85rem]">
      <Icon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="text-muted-foreground">{label}</span>
      <span className="ml-auto min-w-0 text-right font-mono font-medium tabular-nums text-heading">
        {children}
      </span>
    </span>
  )
}

/** 可编辑属性行，点击打开下拉或气泡。 */
function MetaButton({
  icon: Icon,
  label,
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  icon: LucideIcon
  label: string
  children: ReactNode
}) {
  return (
    <button
      type="button"
      {...props}
      className={cn(
        'flex min-w-0 flex-1 items-center gap-2 rounded-md px-1.5 py-2 text-left text-[0.85rem] outline-none transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/25 disabled:cursor-not-allowed disabled:opacity-55',
        props.className,
      )}
    >
      <Icon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="text-muted-foreground">{label}</span>
      <span className="ml-auto min-w-0 text-right font-mono font-medium tabular-nums text-heading">
        {children}
      </span>
    </button>
  )
}

/** 属性值旁的 AI 估算按钮：点击直接触发，失败后点同一按钮重试。 */
function EstimationIconButton({
  slot,
  label,
  busy,
  disabled,
  onStart,
}: {
  slot: EstimationSlot
  label: string
  busy: boolean
  disabled?: boolean
  onStart: () => void
}) {
  const { t } = useI18n()
  const running = slot.running || busy
  const failed = slot.failed

  return (
    <button
      type="button"
      title={failed ? slot.error || t('common.unknownError') : label}
      aria-label={label}
      disabled={disabled || running}
      onClick={onStart}
      className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/25 disabled:cursor-not-allowed disabled:opacity-55"
    >
      {running ? (
        <Loader2 aria-hidden className="size-3.5 animate-spin text-primary" />
      ) : (
        <Sparkles
          aria-hidden
          className={cn('size-3.5', failed ? 'text-destructive' : 'text-primary')}
        />
      )}
    </button>
  )
}

/** 标题行右侧的操作图标按钮（取消 / 删除等） */
function IconButton({
  className,
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      {...props}
      className={cn(
        'inline-flex size-7 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-card-foreground focus-visible:ring-3 focus-visible:ring-ring/25 disabled:cursor-not-allowed disabled:opacity-55',
        className,
      )}
    >
      {children}
    </button>
  )
}

/** 层级里一行「标签 + 引用 chips」 */
function RefRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start gap-2">
      <span className="w-14 shrink-0 pt-1 text-[0.8rem] text-muted-foreground">
        {label}
      </span>
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        {children}
      </div>
    </div>
  )
}

function RefEmpty({ children }: { children: ReactNode }) {
  return (
    <span className="py-1 text-[0.82rem] text-muted-foreground">{children}</span>
  )
}

function DepGroup({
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
  return (
    <div className="flex flex-col gap-1.5">
      <SectionLabel>{title}</SectionLabel>
      {items.length === 0 ? (
        <p className="text-[0.85rem] text-muted-foreground">{empty}</p>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {items.map((item) => {
            const blocked =
              highlightBlocked &&
              (item.status === 'todo' ||
                item.status === 'in_progress' ||
                item.status === 'pending_review')
            return (
              <RefChip
                key={item.id}
                refItem={item}
                cardsById={cardsById}
                onOpenCard={onOpenCard}
                blocked={blocked}
              />
            )
          })}
        </div>
      )}
    </div>
  )
}

/** 任务引用 chip：状态圆点 + 标题；在板上时可点击跳转 */
function RefChip({
  refItem,
  cardsById,
  onOpenCard,
  blocked = false,
}: {
  refItem: BoardTaskRef
  cardsById: Map<string, BoardCard>
  onOpenCard: (id: string) => void
  blocked?: boolean
}) {
  const { t } = useI18n()
  const onBoard = cardsById.has(refItem.id)
  const statusLabel = t(STATUS_LABEL_KEY[refItem.status])

  const inner = (
    <>
      <span
        aria-hidden
        className={cn('size-1.5 shrink-0 rounded-full', STATUS_DOT[refItem.status])}
      />
      <span className="min-w-0 truncate">{refItem.title}</span>
      {blocked ? (
        <Lock aria-hidden className="size-3 shrink-0 text-warning" />
      ) : null}
    </>
  )

  const className = cn(
    'inline-flex max-w-full items-center gap-1.5 rounded-md bg-muted px-2 py-1 text-[0.82rem] text-heading',
    blocked && 'ring-1 ring-warning/50',
  )

  if (!onBoard) {
    return (
      <span className={className} title={statusLabel}>
        {inner}
      </span>
    )
  }

  return (
    <button
      type="button"
      title={statusLabel}
      onClick={() => onOpenCard(refItem.id)}
      className={cn(
        className,
        'cursor-pointer outline-none hover:bg-muted-hover focus-visible:ring-3 focus-visible:ring-ring/25',
      )}
    >
      {inner}
    </button>
  )
}
