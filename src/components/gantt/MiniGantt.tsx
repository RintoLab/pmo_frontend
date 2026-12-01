import { useMemo, type ReactNode } from 'react'
import { formatMinutes } from '@/components/board/format'
import { useI18n } from '@/i18n/context'
import { addDays, formatIsoDay } from '@/lib/date'
import { cn } from '@/lib/utils'
import type { GanttBar, GanttSchedule } from '@/types/gantt'

const LABEL_WIDTH = 224
const ROW_H = 42
const HEAD_H = 28

function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n))
}

function pct(day: number, horizon: number) {
  if (horizon <= 0) return 0
  return clamp((day / horizon) * 100, 0, 100)
}

function formatDayLabel(startsOn: string, day: number, locale: string): string {
  const base = new Date(`${startsOn}T12:00:00`)
  if (Number.isNaN(base.getTime())) return `D${Math.round(day)}`
  base.setDate(base.getDate() + Math.round(day))
  return base.toLocaleDateString(locale, { month: 'numeric', day: 'numeric' })
}

/**
 * 紧凑只读甘特。真实数据画计划条、实际条、滑动量与依赖箭头；
 * 旧示例模型仍兼容 σ / 关键路径字段，但真实排期不会在前端推导它们。
 */
export function MiniGantt({
  schedule,
  className,
  headerActions,
  showDateRange = true,
  onOpenTask,
}: {
  schedule: GanttSchedule
  className?: string
  headerActions?: ReactNode
  showDateRange?: boolean
  onOpenTask?: (taskId: string) => void
}) {
  const { t, locale } = useI18n()
  const { horizonDays, boundaryDay, bars, startsOn } = schedule
  const ungrouped = Boolean(schedule.ungrouped)

  const tickDays = useMemo(() => {
    const step = horizonDays <= 10 ? 2 : horizonDays <= 20 ? 3 : 5
    const ticks: number[] = []
    for (let d = 0; d <= horizonDays; d += step) ticks.push(d)
    if (ticks[ticks.length - 1] !== horizonDays) ticks.push(horizonDays)
    return ticks
  }, [horizonDays])

  const chartH = HEAD_H + bars.length * ROW_H
  const chartMinWidth = Math.max(640, LABEL_WIDTH + horizonDays * 16)
  const dependencyPaths = useMemo(() => {
    const rowById = new Map(bars.map((bar, index) => [bar.id, { bar, index }]))
    return (schedule.edges ?? []).flatMap((edge) => {
      const prerequisite = rowById.get(edge.dependsOnId)
      const dependent = rowById.get(edge.taskId)
      if (!prerequisite || !dependent) return []
      const fromDay = prerequisite.bar.planEnd ?? prerequisite.bar.actualEnd
      const toDay = dependent.bar.planStart ?? dependent.bar.actualStart
      if (fromDay == null || toDay == null) return []
      const x1 = pct(fromDay, horizonDays)
      const x2 = pct(toDay, horizonDays)
      const y1 = prerequisite.index * ROW_H + ROW_H / 2
      const y2 = dependent.index * ROW_H + ROW_H / 2
      const bend = Math.max(1.5, Math.abs(x2 - x1) * 0.45)
      return [{
        key: `${edge.taskId}:${edge.dependsOnId}`,
        d: `M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}`,
        x: x2,
        y: y2,
      }]
    })
  }, [bars, horizonDays, schedule.edges])

  return (
    <div
      className={cn(
        'min-w-0 overflow-hidden rounded-[3px] border border-border bg-card',
        className,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border bg-muted px-3 py-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="text-[13px] font-semibold text-heading">
            {ungrouped ? t('gantt.liveTitle') : schedule.iterationName}
          </span>
          {showDateRange ? (
            <span className="text-[0.8rem] text-muted-foreground">
              {schedule.startsOn} → {schedule.endsOn}
            </span>
          ) : null}
          {schedule.sample ? (
            <span className="rounded-full bg-warning-soft px-2 py-0.5 text-[0.72rem] font-semibold text-warning">
              {t('gantt.sample')}
            </span>
          ) : null}
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Legend live={ungrouped} />
          {headerActions}
        </div>
      </div>

      {bars.length === 0 ? (
        <p className="px-4 py-6 text-center text-[0.88rem] text-muted-foreground">
          {t('gantt.empty')}
        </p>
      ) : (
      <div
        className="overflow-x-auto focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary focus-visible:outline-none"
        tabIndex={0}
        role="region"
        aria-label={
          ungrouped ? t('gantt.ariaAll') : t('gantt.aria', { name: schedule.iterationName })
        }
      >
        <div
          className="relative"
          style={{ height: chartH, minWidth: chartMinWidth }}
          role={onOpenTask ? 'group' : 'img'}
          aria-label={
            ungrouped
              ? t('gantt.ariaAll')
              : t('gantt.aria', { name: schedule.iterationName })
          }
        >
          {/* 左侧任务名 */}
          <div
            className="absolute top-0 left-0 z-10 border-r border-border bg-card/95 backdrop-blur-[2px]"
            style={{ width: LABEL_WIDTH, height: chartH }}
          >
            <div
              className="flex items-end px-3 pb-1 text-[0.72rem] font-semibold tracking-wide text-muted-foreground uppercase"
              style={{ height: HEAD_H }}
            >
              {t('gantt.task')}
            </div>
            {bars.map((bar) => (
              <button
                key={bar.id}
                type="button"
                disabled={!onOpenTask}
                className={cn(
                  'flex w-full items-center gap-1.5 overflow-hidden px-3 text-left text-[0.84rem] text-heading outline-none',
                  onOpenTask && 'cursor-pointer transition-colors hover:bg-muted/65 focus-visible:bg-primary-soft focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/40',
                )}
                style={{
                  height: ROW_H,
                  paddingLeft: 12 + bar.depth * 12,
                }}
                title={bar.title}
                onClick={() => onOpenTask?.(bar.id)}
              >
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate">{bar.title}</span>
                  {bar.expectedMinutes !== undefined || bar.actualMinutes !== undefined ? (
                    <span className="truncate font-mono text-[0.6rem] font-normal tabular-nums text-muted-foreground">
                      {t('gantt.expectedMinutes', {
                        value: bar.expectedMinutes == null ? '—' : formatMinutes(bar.expectedMinutes),
                      })}
                      {' · '}
                      {t('gantt.actualMinutes', {
                        value: bar.actualMinutes == null ? '—' : formatMinutes(bar.actualMinutes),
                      })}
                    </span>
                  ) : null}
                </span>
                {bar.slipWeeks !== undefined ? (
                  <SlipBadge weeks={bar.slipWeeks} />
                ) : null}
                {bar.unconfirmed ? (
                  <span
                    className="shrink-0 rounded bg-warning-soft px-1 text-[0.65rem] font-bold text-warning"
                    title={t('gantt.unconfirmed')}
                  >
                    ?
                  </span>
                ) : null}
              </button>
            ))}
          </div>

          {/* 时间轴区域 */}
          <div
            className="absolute top-0 right-0"
            style={{ left: LABEL_WIDTH, height: chartH, right: 0 }}
          >
            {/* 表头刻度 */}
            <div
              className="relative border-b border-border"
              style={{ height: HEAD_H }}
            >
              {tickDays.map((d) => (
                <span
                  key={d}
                  className={cn(
                    'absolute top-1/2 -translate-y-1/2 text-[0.72rem] text-muted-foreground tabular-nums',
                    d === 0
                      ? 'translate-x-0'
                      : d === horizonDays
                        ? '-translate-x-full'
                        : '-translate-x-1/2',
                  )}
                  style={{ left: `${pct(d, horizonDays)}%` }}
                >
                  {formatDayLabel(startsOn, d, locale)}
                </span>
              ))}
            </div>

            {/* 网格 + 边界 */}
            <div className="absolute inset-0 top-[28px]">
              {tickDays.map((d) => (
                <div
                  key={`g-${d}`}
                  className="absolute top-0 bottom-0 w-px bg-border/70"
                  style={{ left: `${pct(d, horizonDays)}%` }}
                />
              ))}
              {ungrouped ? null : (
                <>
                  <div
                    className="absolute top-0 bottom-0 z-[1] w-0 border-l-2 border-dashed border-destructive/70"
                    style={{ left: `${pct(boundaryDay, horizonDays)}%` }}
                    title={t('gantt.boundary')}
                  />
                  <div
                    className="pointer-events-none absolute top-1 z-[1] -translate-x-1/2 rounded bg-destructive-soft px-1.5 py-0.5 text-[0.65rem] font-semibold text-destructive"
                    style={{ left: `${pct(boundaryDay, horizonDays)}%` }}
                  >
                    {t('gantt.boundary')}
                  </div>
                </>
              )}
            </div>

            {/* 依赖箭头：只画两端都在当前图里的边。 */}
            {dependencyPaths.length > 0 ? (
              <svg
                className="pointer-events-none absolute right-0 left-0 z-[1] overflow-visible"
                style={{ top: HEAD_H, height: bars.length * ROW_H }}
                viewBox={`0 0 100 ${bars.length * ROW_H}`}
                preserveAspectRatio="none"
                aria-hidden
              >
                {dependencyPaths.map((path) => (
                  <g key={path.key}>
                    <path
                      d={path.d}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.2"
                      vectorEffect="non-scaling-stroke"
                      className="text-muted-foreground/45"
                    />
                    <circle
                      cx={path.x}
                      cy={path.y}
                      r="1.5"
                      vectorEffect="non-scaling-stroke"
                      className="fill-muted-foreground/55"
                    />
                  </g>
                ))}
              </svg>
            ) : null}

            {/* 任务行 */}
            {bars.map((bar, i) => (
              <GanttRow
                key={bar.id}
                bar={bar}
                horizon={horizonDays}
                boundary={boundaryDay}
                showBoundary={!ungrouped}
                startsOn={startsOn}
                locale={locale}
                top={HEAD_H + i * ROW_H}
                onOpenTask={onOpenTask}
              />
            ))}
          </div>
        </div>
      </div>
      )}

      <p className="border-t border-border px-4 py-2 text-[0.78rem] text-muted-foreground">
        {ungrouped ? t('gantt.disclaimerLive') : t('gantt.disclaimer')}
        {(schedule.externalEdges?.length ?? 0) > 0
          ? ` ${t('gantt.externalDependencies', { n: schedule.externalEdges?.length ?? 0 })}`
          : ''}
      </p>
    </div>
  )
}

function GanttRow({
  bar,
  horizon,
  boundary,
  showBoundary,
  startsOn,
  locale,
  top,
  onOpenTask,
}: {
  bar: GanttBar
  horizon: number
  boundary: number
  showBoundary: boolean
  startsOn: string
  locale: string
  top: number
  onOpenTask?: (taskId: string) => void
}) {
  const { t } = useI18n()
  const hasPlan = bar.planStart != null && bar.planEnd != null
  const planLeft = hasPlan ? pct(bar.planStart!, horizon) : 0
  const planWidth = hasPlan
    ? Math.max(pct(bar.planEnd!, horizon) - planLeft, 0.8)
    : 0
  const sigmaWidth = pct(bar.sigma, horizon)

  const overdueStart = hasPlan ? Math.max(bar.planStart!, boundary) : 0
  const hasOverdue = showBoundary && hasPlan && bar.planEnd! > boundary
  const overdueLeft = pct(overdueStart, horizon)
  const overdueWidth = hasOverdue
    ? Math.max(pct(bar.planEnd!, horizon) - overdueLeft, 0)
    : 0

  const hasActual = bar.actualStart != null && bar.actualEnd != null
  const actLeft = hasActual ? pct(bar.actualStart!, horizon) : 0
  const actWidth = hasActual
    ? Math.max(pct(bar.actualEnd!, horizon) - actLeft, 0.8)
    : 0

  const completed = bar.status === 'done' && bar.actualEnd != null
  const expectedDate = bar.planEnd == null
    ? null
    : formatGanttDay(startsOn, bar.planEnd, locale, true)
  const completedDate = !completed
    ? null
    : formatGanttDay(startsOn, bar.actualEnd!, locale, true)
  const actualStartDate = bar.actualStart == null
    ? null
    : formatGanttDay(startsOn, bar.actualStart, locale)
  const planRange = hasPlan
    ? `${formatGanttDay(startsOn, bar.planStart!, locale)} – ${expectedDate}`
    : null
  const occupiedStarts = [bar.planStart, bar.actualStart].filter(
    (day): day is number => day != null,
  )
  const occupiedEnds = [bar.planEnd, bar.actualEnd].filter(
    (day): day is number => day != null,
  )
  const occupiedStart = occupiedStarts.length > 0 ? Math.min(...occupiedStarts) : null
  const occupiedEnd = occupiedEnds.length > 0 ? Math.max(...occupiedEnds) : null
  const occupiedLeft = occupiedStart == null ? 0 : pct(occupiedStart, horizon)
  const occupiedWidth = occupiedStart == null || occupiedEnd == null
    ? 0
    : Math.max(pct(occupiedEnd, horizon) - occupiedLeft, 0.8)
  const hoverAnchor = pct(
    completed
      ? bar.actualEnd!
      : (bar.planEnd ?? bar.actualEnd ?? bar.actualStart ?? horizon / 2),
    horizon,
  )
  const primaryLabel = completed
    ? t('gantt.hover.completedOn')
    : expectedDate
      ? t('gantt.hover.expectedOn')
      : t('gantt.hover.unscheduled')
  const primaryValue = completedDate ?? expectedDate
  const secondary = completed && expectedDate
    ? `${t('gantt.hover.expectedOn')} ${expectedDate}`
    : actualStartDate
      ? `${t('gantt.hover.startedOn')} ${actualStartDate}`
      : planRange
        ? `${t('gantt.hover.planRange')} ${planRange}`
        : null
  const minutes = completed ? bar.actualMinutes : bar.expectedMinutes
  const minutesLabel = minutes == null
    ? null
    : completed
      ? t('gantt.actualMinutes', { value: formatMinutes(minutes) })
      : t('gantt.expectedMinutes', { value: formatMinutes(minutes) })

  return (
    <div
      className="absolute right-0 left-0 border-b border-border/50"
      style={{ top, height: ROW_H }}
    >
      {onOpenTask && occupiedStart != null && occupiedEnd != null ? (
        <button
          type="button"
          className="peer/bar absolute top-[5px] z-10 h-6 cursor-pointer rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-primary/45 focus-visible:ring-offset-2"
          style={{
            left: `${occupiedLeft}%`,
            width: `max(${occupiedWidth}%, 8px)`,
          }}
          aria-label={t('gantt.hover.openTask', { title: bar.title })}
          onClick={() => onOpenTask(bar.id)}
        />
      ) : null}
      {/* σ 误差范围（计划条尾部浅影） */}
      {hasPlan && bar.sigma > 0 ? (
        <div
          className="absolute top-1/2 h-3 -translate-y-1/2 rounded-sm bg-muted-foreground/15 transition-all duration-150 peer-hover/bar:bg-muted-foreground/25 peer-focus-visible/bar:bg-muted-foreground/25"
          style={{
            left: `calc(${planLeft}% + ${planWidth}% - 2px)`,
            width: `max(${sigmaWidth}%, 4px)`,
          }}
        />
      ) : null}

      {hasPlan ? (
        <div
          className={cn(
            'absolute top-[8px] h-[10px] rounded-sm transition-all duration-150 peer-hover/bar:top-[6px] peer-hover/bar:h-[14px] peer-hover/bar:brightness-110 peer-focus-visible/bar:top-[6px] peer-focus-visible/bar:h-[14px] peer-focus-visible/bar:brightness-110',
            bar.critical
              ? 'bg-primary/55 ring-1 ring-primary/40'
              : 'bg-muted-foreground/35',
          )}
          style={{ left: `${planLeft}%`, width: `${planWidth}%` }}
        />
      ) : null}

      {hasOverdue && overdueWidth > 0 ? (
        <div
          className="absolute top-[8px] h-[10px] rounded-r-sm bg-destructive/70 transition-all duration-150 peer-hover/bar:top-[6px] peer-hover/bar:h-[14px] peer-hover/bar:brightness-110 peer-focus-visible/bar:top-[6px] peer-focus-visible/bar:h-[14px] peer-focus-visible/bar:brightness-110"
          style={{ left: `${overdueLeft}%`, width: `${overdueWidth}%` }}
        />
      ) : null}

      {/* 实际条 */}
      {hasActual ? (
        <div
          className={cn(
            'absolute top-[20px] h-[7px] rounded-sm transition-all duration-150 peer-hover/bar:top-[18px] peer-hover/bar:h-[10px] peer-hover/bar:brightness-110 peer-focus-visible/bar:top-[18px] peer-focus-visible/bar:h-[10px] peer-focus-visible/bar:brightness-110',
            bar.status === 'done' ? 'bg-success' : 'bg-info',
          )}
          style={{ left: `${actLeft}%`, width: `${actWidth}%` }}
        />
      ) : null}

      <div
        className="pointer-events-none absolute top-1/2 z-20 flex h-9 w-60 max-w-[calc(100%-8px)] -translate-x-1/2 -translate-y-[calc(50%-3px)] items-center gap-2.5 rounded-md border border-border/90 bg-popover/95 px-2.5 text-left shadow-card opacity-0 backdrop-blur-sm transition-all duration-150 peer-hover/bar:-translate-y-1/2 peer-hover/bar:opacity-100 peer-focus-visible/bar:-translate-y-1/2 peer-focus-visible/bar:opacity-100"
        style={{ left: `clamp(7.5rem, ${hoverAnchor}%, calc(100% - 7.5rem))` }}
        aria-hidden
      >
        <span
          className={cn(
            'size-2 shrink-0 rounded-full ring-4',
            completed
              ? 'bg-success ring-success-soft'
              : expectedDate
                ? 'bg-primary ring-primary-soft'
                : 'bg-muted-foreground ring-muted',
          )}
        />
        <span className="min-w-0 flex-1 leading-tight">
          <span className="flex items-baseline gap-1.5">
            <span className="shrink-0 text-[0.66rem] font-medium text-muted-foreground">
              {primaryLabel}
            </span>
            {primaryValue ? (
              <span className="truncate text-[0.76rem] font-semibold text-heading tabular-nums">
                {primaryValue}
              </span>
            ) : null}
          </span>
          {secondary || minutesLabel ? (
            <span className="block truncate text-[0.61rem] text-muted-foreground">
              {[secondary, minutesLabel].filter(Boolean).join(' · ')}
            </span>
          ) : null}
        </span>
      </div>
    </div>
  )
}

function formatGanttDay(
  startsOn: string,
  day: number,
  locale: string,
  endExclusive = false,
): string {
  return formatIsoDay(addDays(startsOn, Math.round(day) - (endExclusive ? 1 : 0)), locale, {
    month: 'short',
    day: 'numeric',
  })
}

function SlipBadge({ weeks }: { weeks: number | null }) {
  const { t } = useI18n()
  const label =
    weeks === null
      ? t('gantt.slip.never')
      : weeks < 0
        ? t('gantt.slip.early', { n: Math.abs(weeks) })
        : weeks > 0
          ? t('gantt.slip.late', { n: weeks })
          : t('gantt.slip.onTime')
  return (
    <span
      className={cn(
        'shrink-0 rounded px-1 py-0.5 text-[0.62rem] font-semibold',
        weeks === null
          ? 'bg-muted text-muted-foreground'
          : weeks > 0
            ? 'bg-destructive-soft text-destructive'
            : weeks < 0
              ? 'bg-info-soft text-info'
              : 'bg-success-soft text-success',
      )}
      title={label}
    >
      {weeks === null ? '—' : weeks > 0 ? `+${weeks}w` : weeks < 0 ? `${weeks}w` : '0w'}
    </span>
  )
}

function Legend({ live = false }: { live?: boolean }) {
  const { t } = useI18n()
  const items: { label: string; className: string }[] = [
    { label: t('gantt.legend.plan'), className: 'bg-muted-foreground/40' },
    ...(live
      ? []
      : [{ label: t('gantt.legend.critical'), className: 'bg-primary/70' }]),
    { label: t('gantt.legend.actual'), className: 'bg-info' },
    ...(live
      ? [{ label: t('gantt.legend.dependency'), className: 'bg-muted-foreground/50' }]
      : [{ label: t('gantt.legend.overdue'), className: 'bg-destructive/70' }]),
  ]
  return (
    <ul className="hidden flex-wrap items-center gap-x-3 gap-y-1 sm:flex">
      {items.map((item) => (
        <li
          key={item.label}
          className="flex items-center gap-1.5 text-[0.72rem] text-muted-foreground"
        >
          <span className={cn('inline-block h-2 w-3.5 rounded-sm', item.className)} />
          {item.label}
        </li>
      ))}
    </ul>
  )
}
