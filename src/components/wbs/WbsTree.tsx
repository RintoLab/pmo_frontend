import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Gauge,
  Lock,
} from 'lucide-react'
import {
  formatMinutes,
  formatPriority,
  formatThreePointPreview,
  STATUS_LABEL_KEY,
  statusBadgeVariant,
} from '@/components/board/format'
import { Badge } from '@/components/ui/badge'
import { Alert } from '@/components/ui/alert'
import { WbsEstimationActions } from '@/components/wbs/WbsEstimationActions'
import { useWbsEstimation, type WbsEstimation } from '@/hooks/useWbsEstimation'
import { useI18n } from '@/i18n/context'
import { cn } from '@/lib/utils'
import { formatIsoDay } from '@/lib/date'
import type { WbsForest, WbsNode } from '@/types/wbs'

/**
 * 项目详情用的 WBS 树（design/05 §8）。
 * 点任务打开详情；容器显示合计估时与子树进度。
 */
export function WbsTree({
  forest,
  className,
  onOpenNode,
  onMutated,
}: {
  forest: WbsForest
  className?: string
  onOpenNode?: (id: string) => void
  onMutated?: () => void | Promise<void>
}) {
  const { t } = useI18n()

  const ungrouped = Boolean(forest.ungrouped)
  const roots = useMemo(() => [...forest.scheduled, ...forest.unscheduled], [forest.scheduled, forest.unscheduled])
  const estimation = useWbsEstimation(roots, forest.sample ? undefined : onMutated)
  const allIds = useMemo(
    () => collectIds([...forest.scheduled, ...forest.unscheduled]),
    [forest.scheduled, forest.unscheduled],
  )
  // 默认全部展开；任务列表到达后补齐
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(allIds))
  const allIdsKey = allIds.join('\0')
  useEffect(() => {
    setExpanded(new Set(allIds))
    // allIds 由 allIdsKey 代表
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allIdsKey])

  const allExpanded = allIds.length > 0 && allIds.every((id) => expanded.has(id))

  function toggle(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function toggleAll() {
    setExpanded(allExpanded ? new Set() : new Set(allIds))
  }

  return (
    <div
      className={cn(
        'overflow-hidden rounded-lg border border-border bg-card',
        className,
      )}
      role="region"
      aria-label={
        ungrouped || !forest.iterationName
          ? t('wbs.ariaAll')
          : t('wbs.aria', { name: forest.iterationName })
      }
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-4 py-3">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-serif text-[1.1rem] text-heading">
              {t('wbs.heading')}
            </h2>
            {forest.sample ? (
              <span className="rounded-full bg-warning-soft px-2 py-0.5 text-[0.72rem] font-semibold text-warning">
                {t('wbs.sample')}
              </span>
            ) : null}
          </div>
          <p className="max-w-[64ch] text-[0.88rem] text-muted-foreground">
            {ungrouped ? t('wbs.subtitleLive') : t('wbs.subtitle')}
          </p>
        </div>

        <button
          type="button"
          onClick={toggleAll}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-full border border-transparent px-2.5 py-1',
            'text-[0.75rem] font-semibold text-muted-foreground transition-colors',
            'outline-none hover:bg-muted hover:text-heading focus-visible:ring-3 focus-visible:ring-ring/25',
          )}
        >
          {allExpanded ? (
            <>
              <ChevronsDownUp className="size-3.5" aria-hidden />
              {t('wbs.collapseAll')}
            </>
          ) : (
            <>
              <ChevronsUpDown className="size-3.5" aria-hidden />
              {t('wbs.expandAll')}
            </>
          )}
        </button>
      </div>

      {estimation.missingActor ? (
        <Alert variant="warning" title={t('error.code.no_estimation_ai')}>
          <Link to="/settings/actors" className="underline">
            {t('task.estimation.openSettings')}
          </Link>
        </Alert>
      ) : null}

      <div className="flex flex-col divide-y divide-border">
        {ungrouped ? (
          <WbsSection
            title={t('wbs.section.all')}
            meta=""
            nodes={forest.unscheduled}
            estimation={estimation}
            expanded={expanded}
            onToggle={toggle}
            onOpenNode={onOpenNode}
            emptyLabel={t('wbs.empty.all')}
          />
        ) : (
          <>
            <WbsSection
              title={t('wbs.section.scheduled')}
              meta={
                forest.startsOn
                  ? forest.startsOn === forest.endsOn
                    ? forest.startsOn
                    : `${forest.startsOn} → ${forest.endsOn}`
                  : ''
              }
              nodes={forest.scheduled}
              estimation={estimation}
              expanded={expanded}
              onToggle={toggle}
              onOpenNode={onOpenNode}
              emptyLabel={t('wbs.empty.scheduled')}
            />
            <WbsSection
              title={t('wbs.section.unscheduled')}
              meta={t('wbs.section.unscheduledMeta')}
              nodes={forest.unscheduled}
              estimation={estimation}
              expanded={expanded}
              onToggle={toggle}
              onOpenNode={onOpenNode}
              emptyLabel={t('wbs.empty.unscheduled')}
              emphasize
            />
          </>
        )}
      </div>

      <p className="border-t border-border px-4 py-2 text-[0.78rem] text-muted-foreground">
        {ungrouped ? t('wbs.disclaimerLive') : t('wbs.disclaimer')}
      </p>
    </div>
  )
}

function WbsSection({
  title,
  meta,
  nodes,
  expanded,
  onToggle,
  onOpenNode,
  emptyLabel,
  emphasize = false,
  estimation,
}: {
  title: string
  meta: string
  nodes: WbsNode[]
  expanded: Set<string>
  onToggle: (id: string) => void
  onOpenNode?: (id: string) => void
  emptyLabel: string
  emphasize?: boolean
  estimation: WbsEstimation
}) {
  const count = countNodes(nodes)

  return (
    <section className={cn(emphasize && 'bg-muted/25')}>
      <header className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 px-4 pt-3.5 pb-2">
        <h3 className="text-[0.82rem] font-semibold tracking-wide text-heading uppercase">
          {title}
        </h3>
        <span className="rounded-full bg-muted px-1.5 py-0.5 text-[0.72rem] font-semibold tabular-nums text-muted-foreground">
          {count}
        </span>
        <span className="text-[0.78rem] text-muted-foreground">{meta}</span>
      </header>

      {nodes.length === 0 ? (
        <p className="px-4 pb-3.5 text-[0.85rem] text-muted-foreground">
          {emptyLabel}
        </p>
      ) : (
        <ul className="flex flex-col px-2 pb-2.5" role="tree">
          {nodes.map((node) => (
            <WbsRow
              key={node.id}
              node={node}
              depth={0}
              expanded={expanded}
              onToggle={onToggle}
              onOpenNode={onOpenNode}
              estimation={estimation}
            />
          ))}
        </ul>
      )}
    </section>
  )
}

function WbsRow({
  node,
  depth,
  expanded,
  onToggle,
  onOpenNode,
  estimation,
}: {
  node: WbsNode
  depth: number
  expanded: Set<string>
  onToggle: (id: string) => void
  onOpenNode?: (id: string) => void
  estimation: WbsEstimation
}) {
  const { t, locale } = useI18n()
  const isOpen = expanded.has(node.id)
  const hasKids = node.isContainer && node.children.length > 0
  const progressPct = Math.round(
    Math.min(1, Math.max(0, node.progress)) * 100,
  )
  const estimateLabel = !node.hasEstimate
    ? t('board.estimateNone')
    : node.isContainer
      ? `Σ ${formatMinutes(node.estimateHours)}`
      : formatMinutes(node.estimateHours)
  const estimateTitle = node.hasEstimate
    ? formatThreePointPreview(
        node.estimateOptimistic,
        node.estimateLikely,
        node.estimatePessimistic,
      )
    : t('board.estimateNone')
  const isCancelled = node.status === 'cancelled'
  const hasDifficulty = !node.isContainer && node.difficulty != null
  const difficultyLabel = node.isContainer
    ? (node.unratedTasks ?? 0) > 0
      ? '~'
      : '—'
    : node.difficulty ?? '~'
  const difficultyTitle = node.isContainer
    ? `${t('task.difficulty')} · ${t('task.unrated', { n: node.unratedTasks ?? 0 })}`
    : hasDifficulty
      ? t('task.difficulty')
      : `${t('task.difficulty')} · ${t('task.difficultyNone')}`

  return (
    <li role="treeitem" aria-expanded={hasKids ? isOpen : undefined}>
      <div
        className={cn(
          'group flex flex-wrap items-center gap-2 rounded-md py-1.5 pr-2',
          'hover:bg-muted/60',
          isCancelled && 'opacity-60',
        )}
        style={{ paddingLeft: 8 + depth * 16 }}
      >
        {hasKids ? (
          <button
            type="button"
            onClick={() => onToggle(node.id)}
            className={cn(
              'inline-flex size-6 shrink-0 items-center justify-center rounded-md',
              'text-muted-foreground outline-none transition-colors',
              'hover:bg-muted hover:text-heading focus-visible:ring-3 focus-visible:ring-ring/25',
            )}
            aria-label={
              isOpen ? t('wbs.collapseNode') : t('wbs.expandNode')
            }
          >
            {isOpen ? (
              <ChevronDown className="size-3.5" aria-hidden />
            ) : (
              <ChevronRight className="size-3.5" aria-hidden />
            )}
          </button>
        ) : (
          <span className="inline-flex size-6 shrink-0" aria-hidden />
        )}

        <button
          type="button"
          className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 rounded text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/25"
          onClick={() => onOpenNode?.(node.id)}
        >
          <span
            className={cn(
              'truncate text-[0.92rem] font-medium text-heading',
              onOpenNode && 'hover:underline',
              isCancelled &&
                'text-muted-foreground line-through decoration-muted-foreground/50',
            )}
            title={node.title}
          >
            {node.title}
          </span>

          {node.isContainer ? (
            <Badge variant="muted">{t('wbs.container')}</Badge>
          ) : null}

          <Badge variant={statusBadgeVariant(node.status)}>
            {t(STATUS_LABEL_KEY[node.status])}
          </Badge>

          <span className="inline-flex shrink-0 items-center gap-1">
            <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[0.68rem] font-semibold tabular-nums text-heading">
              {formatPriority(node.priority)}
            </span>
            <Badge
              variant={hasDifficulty ? 'accent' : 'muted'}
              className={cn(
                'gap-1 rounded-md border px-1.5 text-[0.68rem]',
                hasDifficulty
                  ? 'border-primary/15 font-mono tabular-nums'
                  : 'border-dashed border-border bg-transparent font-medium',
              )}
              title={difficultyTitle}
            >
              <Gauge className="size-3 shrink-0" aria-hidden />
              <span className="sr-only">{t('task.difficulty')} · </span>
              {difficultyLabel}
            </Badge>
          </span>
          <span className="text-[0.7rem] text-muted-foreground">
            {node.plannedStartOn
              ? formatIsoDay(node.plannedStartOn, locale)
              : t('task.backlog')}
          </span>
          {node.isContainer && (node.unscheduledTasks ?? 0) > 0 ? (
            <span className="text-[0.7rem] text-warning">
              {t('task.unscheduled', { n: node.unscheduledTasks ?? 0 })}
            </span>
          ) : null}

          {node.blocked ? (
            <span
              className="inline-flex items-center gap-0.5 rounded bg-warning-soft px-1.5 py-0.5 text-[0.72rem] font-semibold text-warning"
              title={t('wbs.blocked')}
            >
              <Lock className="size-3" aria-hidden />
              <span className="sr-only">{t('wbs.blocked')}</span>
            </span>
          ) : null}
        </button>

        <div className="ml-auto flex flex-wrap items-center justify-end gap-2.5 sm:gap-3">
          <WbsEstimationActions node={node} estimation={estimation} />
          <button
            type="button"
            className={cn(
              'min-w-[3.2rem] text-right font-mono text-[0.75rem] tabular-nums outline-none',
              node.hasEstimate
                ? 'text-heading'
                : 'text-muted-foreground',
              node.isContainer && node.hasEstimate && 'font-semibold',
            )}
            title={estimateTitle}
            onClick={() => onOpenNode?.(node.id)}
          >
            <span className="block">{estimateLabel}</span>
            {node.hasEstimate ? (
              <span className="block text-[0.65rem] font-normal text-muted-foreground">
                {formatThreePointPreview(
                  node.estimateOptimistic,
                  node.estimateLikely,
                  node.estimatePessimistic,
                )}
              </span>
            ) : null}
          </button>

          <div
            className="hidden w-20 flex-col gap-0.5 sm:flex"
            title={t('wbs.progressAria', { pct: progressPct })}
          >
            <div
              className="h-1.5 overflow-hidden rounded-full bg-muted"
              role="progressbar"
              aria-valuenow={progressPct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={t('wbs.progressAria', { pct: progressPct })}
            >
              <div
                className={cn(
                  'h-full rounded-full transition-[width]',
                  isCancelled ? 'bg-muted-foreground/40' : 'bg-primary',
                )}
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>

          <span className="w-9 text-right text-[0.75rem] tabular-nums text-muted-foreground">
            {progressPct}%
          </span>
        </div>
      </div>

      {hasKids && isOpen ? (
        <ul role="group">
          {node.children.map((child) => (
            <WbsRow
              key={child.id}
              node={child}
              depth={depth + 1}
              expanded={expanded}
              onToggle={onToggle}
              onOpenNode={onOpenNode}
              estimation={estimation}
            />
          ))}
        </ul>
      ) : null}
    </li>
  )
}

function collectIds(nodes: WbsNode[]): string[] {
  const ids: string[] = []
  function walk(list: WbsNode[]) {
    for (const n of list) {
      if (n.isContainer) {
        ids.push(n.id)
        walk(n.children)
      }
    }
  }
  walk(nodes)
  return ids
}

function countNodes(nodes: WbsNode[]): number {
  let n = 0
  function walk(list: WbsNode[]) {
    for (const node of list) {
      n += 1
      walk(node.children)
    }
  }
  walk(nodes)
  return n
}
