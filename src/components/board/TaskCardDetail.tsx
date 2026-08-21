import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, Lock } from 'lucide-react'
import { TaskMarkdown } from '@/components/board/TaskMarkdown'
import { Badge } from '@/components/ui/badge'
import { Modal } from '@/components/ui/modal'
import { useI18n } from '@/i18n/context'
import { formatDateTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { BoardCard, BoardTaskRef } from '@/types/board'
import {
  formatEstimate,
  formatHours,
  STATUS_LABEL_KEY,
  statusBadgeVariant,
} from '@/components/board/format'

/**
 * 卡片详情（design/05 §7）：只读。
 * 依赖 / 父任务引用可点，在已加载的看板卡片间跳转。
 */
export function TaskCardDetail({
  card,
  cardsById,
  live = false,
  onClose,
  onOpenCard,
}: {
  card: BoardCard | null
  cardsById: Map<string, BoardCard>
  live?: boolean
  onClose: () => void
  onOpenCard: (id: string) => void
}) {
  const { t, locale } = useI18n()
  if (!card) return null

  const isCancelled = card.status === 'cancelled'
  const hasEstimate = card.estimateConfirmed || card.estimateHours > 0

  return (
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
        {/* 正文 */}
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

        {/* 三点估时 */}
        <section className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <SectionLabel>{t('board.detail.estimate')}</SectionLabel>
            {hasEstimate && !card.estimateConfirmed ? (
              <Badge variant="warning">{t('board.estimateUnconfirmed')}</Badge>
            ) : null}
          </div>
          {hasEstimate ? (
            <>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <EstimateCell
                  label={t('board.detail.estimateO')}
                  value={formatHours(card.estimateOptimistic)}
                />
                <EstimateCell
                  label={t('board.detail.estimateM')}
                  value={formatHours(card.estimateLikely)}
                />
                <EstimateCell
                  label={t('board.detail.estimateP')}
                  value={formatHours(card.estimatePessimistic)}
                />
                <EstimateCell
                  label={t('board.detail.estimateE')}
                  value={formatEstimate(card.estimateHours, card.estimateConfirmed)}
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

        {/* 层级 */}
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

        {/* 依赖：API 还没有平级前置，真实数据不展示空壳 */}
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

        {/* 来源 */}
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

        {/* 时间 */}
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
    // 容器或未上板任务：只展示，不可跳转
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
