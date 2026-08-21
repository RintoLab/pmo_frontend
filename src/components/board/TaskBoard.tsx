import { useMemo, useState } from 'react'
import { AlertTriangle, Eye, EyeOff, Lock } from 'lucide-react'
import { TaskCardDetail } from '@/components/board/TaskCardDetail'
import {
  formatEstimate,
  STATUS_LABEL_KEY,
} from '@/components/board/format'
import { useSearchParamOverlay } from '@/hooks/useSearchParamOverlay'
import { useI18n } from '@/i18n/context'
import { cn } from '@/lib/utils'
import {
  BOARD_COLUMN_ORDER,
  BOARD_LIVE_COLUMN_ORDER,
  type BoardCard,
  type BoardTaskStatus,
  type TaskBoard as TaskBoardData,
} from '@/types/board'

/** 看板任务详情在 URL 中的 key：?task=<cardId>，支持前进后退开合 */
export const BOARD_TASK_PARAM = 'task'

/**
 * 项目详情用的只读 Trello 式状态泳道。
 * 默认四列；cancelled 默认隐藏；点击卡片打开只读详情（写入 URL，可后退关闭）。
 */
export function TaskBoard({
  board,
  className,
}: {
  board: TaskBoardData
  className?: string
}) {
  const { t } = useI18n()
  const [showCancelled, setShowCancelled] = useState(false)
  const {
    value: selectedId,
    open: openCard,
    close: closeCard,
  } = useSearchParamOverlay(BOARD_TASK_PARAM)

  const cardsById = useMemo(() => {
    const map = new Map<string, BoardCard>()
    for (const card of board.cards) map.set(card.id, card)
    return map
  }, [board.cards])

  const selectedCard = selectedId ? (cardsById.get(selectedId) ?? null) : null

  const { columns, cancelledCount } = useMemo(() => {
    const buckets: Record<BoardTaskStatus, BoardCard[]> = {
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
    return {
      cancelledCount: buckets.cancelled.length,
      columns: showCancelled
        ? [
            ...base,
            { status: 'cancelled' as const, cards: buckets.cancelled },
          ]
        : base,
    }
  }, [board.cards, board.ungrouped, showCancelled])

  const progressPct = Math.round(Math.min(1, Math.max(0, board.progress)) * 100)
  const ungrouped = Boolean(board.ungrouped)

  return (
    <div
      className={cn(
        'overflow-hidden rounded-lg border border-border bg-card',
        className,
      )}
      role="region"
      aria-label={
        ungrouped ? t('board.ariaAll') : t('board.aria', { name: board.iterationName })
      }
    >
      {/* 顶栏：迭代信息 + 进度 + 已取消开关 */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-4 py-3">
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

        <div className="flex flex-col items-end gap-2">
          <div className="flex min-w-[140px] flex-col items-end gap-1.5">
            <div className="flex items-baseline gap-1.5">
              <span className="text-[0.75rem] font-semibold tracking-wide text-muted-foreground uppercase">
                {t('board.progress')}
              </span>
              <span className="font-serif text-[1.15rem] tabular-nums text-heading">
                {progressPct}%
              </span>
            </div>
            <div
              className="h-1.5 w-36 overflow-hidden rounded-full bg-muted"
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

      {/* 泳道 */}
      <div className="overflow-x-auto">
        <div className="flex min-w-max items-start gap-3 p-3 sm:min-w-0 sm:gap-3.5">
          {columns.map((col) => (
            <BoardColumn
              key={col.status}
              status={col.status}
              title={t(STATUS_LABEL_KEY[col.status])}
              cards={col.cards}
              onOpenCard={openCard}
            />
          ))}
        </div>
      </div>

      <p className="border-t border-border px-4 py-2 text-[0.78rem] text-muted-foreground">
        {ungrouped ? t('board.disclaimerLive') : t('board.disclaimer')}
      </p>

      <TaskCardDetail
        card={selectedCard}
        cardsById={cardsById}
        live={ungrouped}
        onClose={closeCard}
        onOpenCard={openCard}
      />
    </div>
  )
}

function BoardColumn({
  status,
  title,
  cards,
  onOpenCard,
}: {
  status: BoardTaskStatus
  title: string
  cards: BoardCard[]
  onOpenCard: (id: string) => void
}) {
  const { t } = useI18n()
  const isCancelled = status === 'cancelled'

  return (
    <section
      className={cn(
        'flex w-[min(260px,78vw)] shrink-0 flex-col rounded-lg sm:w-0 sm:min-w-0 sm:flex-1',
        isCancelled ? 'bg-muted/30 opacity-75' : 'bg-muted/55',
        status === 'done' && 'opacity-90',
      )}
      aria-label={`${title} (${cards.length})`}
    >
      <header className="flex items-center gap-2 px-2.5 pt-2.5 pb-2">
        <ColumnDot status={status} />
        <h3
          className={cn(
            'text-[0.82rem] font-semibold tracking-wide uppercase',
            isCancelled ? 'text-muted-foreground' : 'text-heading',
          )}
        >
          {title}
        </h3>
        <span className="ml-auto rounded-full bg-card px-1.5 py-0.5 text-[0.72rem] font-semibold tabular-nums text-muted-foreground shadow-sm">
          {cards.length}
        </span>
      </header>

      <ul className="flex min-h-[120px] flex-col gap-2 px-2 pb-2.5">
        {cards.length === 0 ? (
          <li className="rounded-md border border-dashed border-border/80 px-3 py-6 text-center text-[0.78rem] text-muted-foreground">
            {t('board.emptyColumn')}
          </li>
        ) : (
          cards.map((card) => (
            <BoardCardView
              key={card.id}
              card={card}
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
  onOpen,
}: {
  card: BoardCard
  onOpen: () => void
}) {
  const { t } = useI18n()
  const showEstimate = card.estimateConfirmed || card.estimateHours > 0
  const estimateLabel = formatEstimate(card.estimateHours, card.estimateConfirmed)
  const isCancelled = card.status === 'cancelled'

  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className={cn(
          'flex w-full flex-col gap-2 rounded-md border border-border bg-card px-3 py-2.5 text-left shadow-card',
          'outline-none transition hover:-translate-y-px hover:border-primary/40 focus-visible:ring-3 focus-visible:ring-ring/25',
          isCancelled && 'bg-muted/40 shadow-none hover:border-border',
          !isCancelled && card.blocked && 'border-l-[3px] border-l-warning',
          !isCancelled &&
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

        <div className="flex flex-wrap items-center gap-1.5">
          {showEstimate ? (
            <span
              className={cn(
                'rounded bg-muted px-1.5 py-0.5 font-mono text-[0.72rem] tabular-nums text-muted-foreground',
                !isCancelled &&
                  !card.estimateConfirmed &&
                  'bg-warning-soft text-warning',
              )}
              title={
                card.estimateConfirmed
                  ? t('board.estimate')
                  : t('board.estimateUnconfirmed')
              }
            >
              {estimateLabel}
            </span>
          ) : null}

          {!isCancelled && card.blocked ? (
            <span
              className="inline-flex items-center gap-0.5 rounded bg-warning-soft px-1.5 py-0.5 text-[0.72rem] font-semibold text-warning"
              title={t('board.blockedBy', { n: card.blockedBy.length })}
            >
              <Lock className="size-3" aria-hidden />
              {card.blockedBy.length > 0 ? card.blockedBy.length : null}
              <span className="sr-only">{t('board.blocked')}</span>
            </span>
          ) : null}

          {!isCancelled && card.sourceChanged ? (
            <span
              className="inline-flex items-center gap-0.5 rounded bg-info-soft px-1.5 py-0.5 text-[0.72rem] font-semibold text-info"
              title={t('board.sourceChanged')}
            >
              <AlertTriangle className="size-3" aria-hidden />
              <span className="sr-only">{t('board.sourceChanged')}</span>
            </span>
          ) : null}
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
