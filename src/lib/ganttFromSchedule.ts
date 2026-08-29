import { addDays, daysBetween, todayIso } from '@/lib/date'
import type { GanttBar, GanttEdge, GanttSchedule, GanttTaskStatus } from '@/types/gantt'
import type { HistoryRecord, ScheduleWeek, TaskEdge } from '@/types/schedule'
import type { Task, TaskStatus } from '@/types/tasks'

type PlanSpan = { task: Task; start: string; endExclusive: string }

type GanttOptions = {
  projectId?: string
  today?: string
  viewport?: { startsOn: string; endsOn: string }
}

export function scheduleAndHistoryToGantt(
  history: readonly HistoryRecord[],
  weeks: readonly ScheduleWeek[],
  edges: readonly TaskEdge[],
  options: GanttOptions = {},
): GanttSchedule {
  const today = options.today ?? todayIso()
  const historyRows = options.projectId
    ? history.filter((row) => row.task.project_id === options.projectId)
    : [...history]
  const plans = collectPlanSpans(weeks, options.projectId)
  const historyById = new Map(historyRows.map((row) => [row.task.id, row]))
  const tasksById = new Map<string, Task>()
  for (const row of historyRows) tasksById.set(row.task.id, row.task)
  for (const span of plans.values()) tasksById.set(span.task.id, span.task)

  const dates: string[] = [today]
  for (const row of historyRows) {
    dates.push(row.started_on)
    dates.push(row.completed_on ? addDays(row.completed_on, 1) : addDays(today, 1))
  }
  for (const span of plans.values()) dates.push(span.start, span.endExclusive)
  dates.sort()
  const startsOn = options.viewport?.startsOn ?? dates[0] ?? today
  const finalDate = options.viewport
    ? addDays(options.viewport.endsOn, 1)
    : dates[dates.length - 1] ?? addDays(today, 14)
  const horizonDays = options.viewport
    ? Math.max(1, daysBetween(startsOn, finalDate))
    : Math.max(14, daysBetween(startsOn, finalDate) + 1)

  const depthMemo = new Map<string, number>()
  const depthOf = (task: Task, seen = new Set<string>()): number => {
    const cached = depthMemo.get(task.id)
    if (cached !== undefined) return cached
    if (!task.parent_id || seen.has(task.id)) return 0
    const parent = tasksById.get(task.parent_id)
    if (!parent) return 0
    const nextSeen = new Set(seen).add(task.id)
    const depth = depthOf(parent, nextSeen) + 1
    depthMemo.set(task.id, depth)
    return depth
  }

  const bars: GanttBar[] = [...tasksById.values()].map((task) => {
    const plan = plans.get(task.id)
    const actual = historyById.get(task.id)
    return {
      id: task.id,
      title: task.title,
      depth: depthOf(task),
      status: mapStatus(task.status),
      planStart: plan ? daysBetween(startsOn, plan.start) : null,
      planEnd: plan ? daysBetween(startsOn, plan.endExclusive) : null,
      actualStart: actual ? daysBetween(startsOn, actual.started_on) : null,
      actualEnd: actual
        ? daysBetween(
            startsOn,
            actual.completed_on ? addDays(actual.completed_on, 1) : addDays(today, 1),
          )
        : null,
      sigma: 0,
      critical: false,
      unconfirmed: false,
      projectId: task.project_id,
      slipWeeks: actual?.slip_weeks,
      expectedMinutes: actual?.expected_minutes ?? task.estimate?.expected ?? null,
      actualMinutes: actual?.actual_minutes ?? task.actual_minutes,
    }
  })

  bars.sort((left, right) => {
    const leftStart = left.actualStart ?? left.planStart ?? Number.MAX_SAFE_INTEGER
    const rightStart = right.actualStart ?? right.planStart ?? Number.MAX_SAFE_INTEGER
    return leftStart - rightStart || left.title.localeCompare(right.title)
  })

  const visibleIds = new Set(bars.map((bar) => bar.id))
  const mappedEdges: GanttEdge[] = edges.map((edge) => ({
    taskId: edge.task_id,
    dependsOnId: edge.depends_on_id,
    visible: visibleIds.has(edge.task_id) && visibleIds.has(edge.depends_on_id),
  }))

  return {
    iterationName: '',
    startsOn,
    endsOn: options.viewport?.endsOn ?? addDays(startsOn, horizonDays),
    horizonDays,
    boundaryDay: daysBetween(startsOn, today),
    bars,
    edges: mappedEdges.filter((edge) => edge.visible),
    externalEdges: mappedEdges.filter(
      (edge) => !edge.visible && (visibleIds.has(edge.taskId) || visibleIds.has(edge.dependsOnId)),
    ),
    sample: false,
    ungrouped: true,
  }
}

function collectPlanSpans(
  weeks: readonly ScheduleWeek[],
  projectId?: string,
): Map<string, PlanSpan> {
  const spans = new Map<string, PlanSpan>()
  for (const week of weeks) {
    for (const day of week.days) {
      for (const allocation of day.tasks) {
        const task = allocation.task
        if (projectId && task.project_id !== projectId) continue
        const existing = spans.get(task.id)
        const endExclusive = addDays(day.day, 1)
        spans.set(task.id, {
          task,
          start: existing && existing.start < day.day ? existing.start : day.day,
          endExclusive:
            existing && existing.endExclusive > endExclusive
              ? existing.endExclusive
              : endExclusive,
        })
      }
    }
  }
  return spans
}

function mapStatus(status: TaskStatus): GanttTaskStatus {
  return status === 'open' ? 'todo' : status
}
