import { useMemo, useState } from 'react'
import { AlertTriangle, Eye, EyeOff, Lock } from 'lucide-react'
import {
  formatMinutes,
  formatThreePointPreview,
  STATUS_LABEL_KEY,
} from '@/components/board/format'
import { PriorityBadge } from '@/components/board/PriorityBadge'
import { useI18n } from '@/i18n/context'
import { cn } from '@/lib/utils'
import { formatIsoDay } from '@/lib/date'
import {
  BOARD_COLUMN_ORDER,
  BOARD_LIVE_COLUMN_ORDER,
  type BoardCard,
  type BoardTaskStatus,
  type TaskBoard as TaskBoardData,
} from '@/types/board'

/** 看板 / WBS 任务详情在 URL 中的 key：?task=<id> */
export const BOARD_TASK_PARAM = 'task'

/** backlog 列可见性持久化 key（真实任务中 open 且未排期也会归入此列） */
const SHOW_BACKLOG_KEY = 'rinto.board.showBacklog'

/** 单列卡片区默认最大高度：超出后列内滚动，看板整体高度不再随任务数无限增长。 */
const DEFAULT_COLUMN_MAX_HEIGHT = 'clamp(220px, 42vh, 520px)'

function readShowBacklog(): boolean {
  try {
    return localStorage.getItem(SHOW_BACKLOG_KEY) === '1'
  } catch {
    return false
  }
}

/**
 * 项目详情用的 Trello 式状态泳道。
 * 默认四列；backlog（最左）与 cancelled（最右）默认隐藏；点击卡片打开详情。
 */
export function TaskBoard({
  board,
  className,
  projectNames,
  embedded = false,
  fillHeight = false,
  columnMaxHeight = DEFAULT_COLUMN_MAX_HEIGHT,
  onOpenCard,
}: {
  board: TaskBoardData
  className?: string
  projectNames?: ReadonlyMap<string, string>
  /** 嵌入工作区时，去掉自己的外框与重复标题。 */
  embedded?: boolean
  /** 填满父级工作区，任务列表在各泳道内滚动。 */
  fillHeight?: boolean
  /** 单列卡片区最大高度，任意 CSS 长度；超出列内滚动。 */
  columnMaxHeight?: string
  onOpenCard: (id: string) => void
}) {
  const { t } = useI18n()
  const [showCancelled, setShowCancelled] = useState(false)
  const [showBacklog, setShowBacklogState] = useState(readShowBacklog)

  function setShowBacklog(next: boolean | ((v: boolean) => boolean)) {
    setShowBacklogState((prev) => {
      const value = typeof next === 'function' ? next(prev) : next
      try {
        localStorage.setItem(SHOW_BACKLOG_KEY, value ? '1' : '0')
      } catch {
        /* localStorage 不可用时忽略 */
      }
      return value
    })
  }

  const { columns, backlogCount, cancelledCount } = useMemo(() => {
    const buckets: Record<BoardTaskStatus, BoardCard[]> = {
      backlog: [],
      todo: [],
      in_progress: [],
      pending_review: [],
      done: [],
      cancelled: [],
    }
    for (const card of board.cards) {
      buckets[card.status].push(card)
    }
    const order = board.ungrouped ? BOARD_LIVE_COLUMN_ORDER : BOARD_COLUMN_ORDER
    const base = order.map((status) => ({
      status,
      cards: buckets[status],
    }))
    const withBacklog = showBacklog
      ? [{ status: 'backlog' as const, cards: buckets.backlog }, ...base]
      : base
    return {
      backlogCount: buckets.backlog.length,
      cancelledCount: buckets.cancelled.length,
      columns: showCancelled
        ? [
            ...withBacklog,
            { status: 'cancelled' as const, cards: buckets.cancelled },
          ]
        : withBacklog,
    }
  }, [board.cards, board.ungrouped, showBacklog, showCancelled])

  const progressPct = Math.round(Math.min(1, Math.max(0, board.progress)) * 100)
  const ungrouped = Boolean(board.ungrouped)

  return (
    <div
      className={cn(
        'rounded-lg',
        fillHeight && 'flex h-full min-h-0 flex-col',
        !embedded && 'overflow-hidden border border-border bg-card',
        className,
      )}
      role="region"
      aria-label={
        ungrouped ? t('board.ariaAll') : t('board.aria', { name: board.iterationName })
      }
    >
      <div
        className={cn(
          'flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2',
          embedded ? 'pb-2.5' : 'items-start border-b border-border px-4 py-3',
        )}
      >
        {embedded ? null : (
          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-serif text-[1.1rem] text-heading">
                {ungrouped ? t('board.liveTitle') : board.iterationName}
              </span>
              {ungrouped ? null : (
                <span className="text-[0.8rem] text-muted-foreground tabular-nums">
                  {board.startsOn} → {board.endsOn}
                </span>
              )}
              {board.sample ? (
                <span className="rounded-full bg-warning-soft px-2 py-0.5 text-[0.72rem] font-semibold text-warning">
                  {t('board.sample')}
                </span>
              ) : null}
            </div>
            {ungrouped ? (
              <p className="max-w-[62ch] text-[0.88rem] text-muted-foreground">
                {t('board.liveSubtitle')}
              </p>
            ) : board.goal ? (
              <p className="max-w-[62ch] text-[0.88rem] text-muted-foreground">
                {board.goal}
              </p>
            ) : null}
          </div>
        )}

        <div
          className={cn(
            'flex gap-2',
            embedded
              ? 'w-full flex-wrap items-center'
              : 'flex-col items-end',
          )}
        >
          <div
            className={cn(
              'flex gap-1.5',
              embedded
                ? 'min-w-0 flex-1 items-center'
                : 'min-w-[140px] flex-col items-end',
            )}
          >
            <div className="flex items-baseline gap-1.5">
              <span className="text-[0.75rem] font-semibold tracking-wide text-muted-foreground uppercase">
                {t('board.progress')}
              </span>
              <span
                className={cn(
                  'font-serif tabular-nums text-heading',
                  embedded ? 'text-[1rem]' : 'text-[1.15rem]',
                )}
              >
                {progressPct}%
              </span>
            </div>
            <div
              className={cn(
                'h-1.5 overflow-hidden rounded-full bg-muted',
                embedded ? 'min-w-0 max-w-56 flex-1' : 'w-36',
              )}
              role="progressbar"
              aria-valuenow={progressPct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={
                ungrouped
                  ? t('board.progressAriaLive', { pct: progressPct })
                  : t('board.progressAria', { pct: progressPct })
              }
            >
              <div
                className="h-full rounded-full bg-primary transition-[width]"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowBacklog((v) => !v)}
            aria-pressed={showBacklog}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[0.75rem] font-semibold transition-colors',
              'outline-none focus-visible:ring-3 focus-visible:ring-ring/25',
              showBacklog
                ? 'border-border bg-muted text-heading'
                : 'border-transparent text-muted-foreground hover:bg-muted hover:text-heading',
            )}
          >
            {showBacklog ? (
              <EyeOff className="size-3.5" aria-hidden />
            ) : (
              <Eye className="size-3.5" aria-hidden />
            )}
            {showBacklog
              ? t('board.hideBacklog')
              : backlogCount > 0
                ? t('board.showBacklog', { n: backlogCount })
                : t('board.showBacklogEmpty')}
          </button>

          {cancelledCount > 0 ? (
            <button
              type="button"
              onClick={() => setShowCancelled((v) => !v)}
              aria-pressed={showCancelled}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[0.75rem] font-semibold transition-colors',
                'outline-none focus-visible:ring-3 focus-visible:ring-ring/25',
                showCancelled
                  ? 'border-border bg-muted text-heading'
                  : 'border-transparent text-muted-foreground hover:bg-muted hover:text-heading',
              )}
            >
              {showCancelled ? (
                <EyeOff className="size-3.5" aria-hidden />
              ) : (
                <Eye className="size-3.5" aria-hidden />
              )}
              {showCancelled
                ? t('board.hideCancelled')
                : t('board.showCancelled', { n: cancelledCount })}
            </button>
          ) : null}
        </div>
      </div>

      <div className={cn('overflow-x-auto', embedded && 'rounded-lg', fillHeight && 'min-h-0 flex-1')}>
        <div
          className={cn(
            'flex min-w-max items-start gap-3 sm:min-w-0 sm:gap-3.5',
            embedded ? 'p-0' : 'p-3',
            fillHeight && 'h-full items-stretch',
          )}
        >
          {columns.map((col) => (
            <BoardColumn
              key={col.status}
              status={col.status}
              title={t(STATUS_LABEL_KEY[col.status])}
              cards={col.cards}
              projectNames={projectNames}
              maxHeight={columnMaxHeight}
              fillHeight={fillHeight}
              onOpenCard={onOpenCard}
            />
          ))}
        </div>
      </div>

      <p
        className={cn(
          'shrink-0 text-muted-foreground',
          embedded
            ? 'pt-2.5 text-[0.75rem]'
            : 'border-t border-border px-4 py-2 text-[0.78rem]',
        )}
      >
        {ungrouped ? t('board.disclaimerLive') : t('board.disclaimer')}
      </p>
    </div>
  )
}

function BoardColumn({
  status,
  title,
  cards,
  projectNames,
  maxHeight,
  fillHeight,
  onOpenCard,
}: {
  status: BoardTaskStatus
  title: string
  cards: BoardCard[]
  projectNames?: ReadonlyMap<string, string>
  maxHeight: string
  fillHeight: boolean
  onOpenCard: (id: string) => void
}) {
  const { t } = useI18n()
  const isCancelled = status === 'cancelled'
  const isBacklog = status === 'backlog'

  return (
    <section
      className={cn(
        'flex w-[min(260px,78vw)] shrink-0 flex-col rounded-lg sm:w-0 sm:min-w-0 sm:flex-1',
        fillHeight && 'min-h-0',
        // 用底色深浅表达「弱化」，不要用 opacity：整段透明会把 text-muted
        // 往页面底色上混，正文对比度掉到 WCAG AA 4.5:1 以下。
        isCancelled ? 'bg-muted/25' : status === 'done' ? 'bg-muted/40' : 'bg-muted/55',
      )}
      aria-label={`${title} (${cards.length})`}
    >
      <header className="flex shrink-0 items-center gap-2 px-2.5 pt-2.5 pb-2">
        <ColumnDot status={status} />
        <h3
          className={cn(
            'text-[0.82rem] font-semibold tracking-wide uppercase',
            isCancelled || isBacklog
              ? 'text-muted-foreground'
              : 'text-heading',
          )}
        >
          {title}
        </h3>
        <span className="ml-auto rounded-full bg-card px-1.5 py-0.5 text-[0.72rem] font-semibold tabular-nums text-muted-foreground shadow-sm">
          {cards.length}
        </span>
      </header>

      <ul
        className={cn(
          'flex min-h-[120px] flex-col gap-2 overflow-y-auto overscroll-contain px-2 pb-2.5',
          fillHeight && 'min-h-0 flex-1',
        )}
        style={fillHeight ? undefined : { maxHeight }}
      >
        {cards.length === 0 ? (
          <li className="rounded-md border border-dashed border-border/80 px-3 py-6 text-center text-[0.78rem] text-muted-foreground">
            {t('board.emptyColumn')}
          </li>
        ) : (
          cards.map((card) => (
            <BoardCardView
              key={card.id}
              card={card}
              projectName={card.projectId ? projectNames?.get(card.projectId) : undefined}
              onOpen={() => onOpenCard(card.id)}
            />
          ))
        )}
      </ul>
    </section>
  )
}

function BoardCardView({
  card,
  projectName,
  onOpen,
}: {
  card: BoardCard
  projectName?: string
  onOpen: () => void
}) {
  const { t, locale } = useI18n()
  const hasEstimate = card.estimateConfirmed || card.estimateHours > 0
  const isCancelled = card.status === 'cancelled'
  const isBacklog = card.status === 'backlog'

  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className={cn(
          'flex w-full flex-col gap-2 rounded-md border border-border bg-card px-3 py-2.5 text-left shadow-card',
          'outline-none transition hover:-translate-y-px hover:border-primary/40 focus-visible:ring-3 focus-visible:ring-ring/25',
          isCancelled && 'bg-muted/40 shadow-none hover:border-border',
          isBacklog && 'border-dashed bg-muted/20 shadow-none',
          !isCancelled &&
            !isBacklog &&
            card.blocked &&
            'border-l-[3px] border-l-warning',
          !isCancelled &&
            !isBacklog &&
            card.sourceChanged &&
            !card.blocked &&
            'border-l-[3px] border-l-info',
        )}
      >
        <p
          className={cn(
            'text-[0.92rem] leading-snug font-medium text-heading',
            isCancelled &&
              'text-muted-foreground line-through decoration-muted-foreground/50',
          )}
        >
          {card.title}
        </p>

        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[0.72rem] text-muted-foreground">
          <PriorityBadge
            priority={card.priority}
            muted={isCancelled || isBacklog}
          />
          {projectName ? (
            <span
              className="min-w-0 max-w-full truncate rounded bg-primary-soft px-1.5 py-0.5 font-semibold text-primary"
              title={projectName}
            >
              {projectName}
            </span>
          ) : null}
          <span
            className={cn(
              'font-mono text-[0.72rem] tabular-nums',
              card.difficulty != null ? 'text-heading' : 'text-muted-foreground',
            )}
            title={t('task.difficulty')}
          >
            {card.difficulty != null ? card.difficulty : t('task.difficultyNone')}
          </span>

          {!isCancelled && !isBacklog && card.blocked ? (
            <span
              className="inline-flex items-center gap-0.5 rounded bg-warning-soft px-1.5 py-0.5 text-[0.72rem] font-semibold text-warning"
              title={t('board.blockedBy', { n: card.blockedBy.length })}
            >
              <Lock className="size-3" aria-hidden />
              {card.blockedBy.length > 0 ? card.blockedBy.length : null}
              <span className="sr-only">{t('board.blocked')}</span>
            </span>
          ) : null}

          {!isCancelled && !isBacklog && card.sourceChanged ? (
            <span
              className="inline-flex items-center gap-0.5 rounded bg-info-soft px-1.5 py-0.5 text-[0.72rem] font-semibold text-info"
              title={t('board.sourceChanged')}
            >
              <AlertTriangle className="size-3" aria-hidden />
              <span className="sr-only">{t('board.sourceChanged')}</span>
            </span>
          ) : null}
        </div>

        <div className="flex items-start justify-between gap-2 text-[0.72rem] text-muted-foreground">
          <span className="shrink-0">
            {card.plannedStartOn
              ? formatIsoDay(card.plannedStartOn, locale)
              : t('task.backlog')}
          </span>
          <span className="flex min-w-0 flex-col items-end gap-0.5 text-right">
            {hasEstimate ? (
              <>
                <span
                  className={cn(
                    'font-mono text-[0.78rem] tabular-nums text-heading',
                    !isCancelled && !card.estimateConfirmed && 'text-warning',
                  )}
                >
                  {formatMinutes(card.estimateHours)}
                </span>
                <span
                  className="font-mono text-[0.7rem] tabular-nums text-muted-foreground"
                  title={t('board.detail.estimate')}
                >
                  {formatThreePointPreview(
                    card.estimateOptimistic,
                    card.estimateLikely,
                    card.estimatePessimistic,
                  )}
                </span>
              </>
            ) : (
              <span className="text-[0.72rem] text-muted-foreground">
                {t('board.estimateNone')}
              </span>
            )}
          </span>
        </div>

        {card.parent ? (
          <p
            className="truncate text-[0.75rem] text-muted-foreground"
            title={card.parent.title}
          >
            <span className="text-muted-foreground/70">↑ </span>
            {card.parent.title}
          </p>
        ) : null}
      </button>
    </li>
  )
}

function ColumnDot({ status }: { status: BoardTaskStatus }) {
  return (
    <span
      className={cn(
        'size-2 shrink-0 rounded-full',
        status === 'backlog' &&
          'border border-dashed border-muted-foreground/60',
        status === 'todo' && 'bg-muted-foreground/50',
        status === 'in_progress' && 'bg-info',
        status === 'pending_review' && 'bg-warning',
        status === 'done' && 'bg-success',
        status === 'cancelled' &&
          'bg-muted-foreground/35 ring-1 ring-muted-foreground/30 ring-inset',
      )}
      aria-hidden
    />
  )
}
