/**
 * 扁平任务 → 甘特。
 *
 * 真实任务没有迭代、没有平级依赖，CPM 画不出来。
 * 有 due_on 才有计划条；有 started_at 才有实际条。落库任务两者通常都空。
 */
import type { GanttBar, GanttSchedule, GanttTaskStatus } from '@/types/gantt'
import type { Task, TaskStatus } from '@/types/tasks'

const MS_PER_DAY = 86_400_000
const MIN_HORIZON_DAYS = 14

export function tasksToGantt(tasks: readonly Task[], now = new Date()): GanttSchedule {
  const byId = new Map(tasks.map((task) => [task.id, task]))
  const childrenOf = new Map<string, Task[]>()
  const roots: Task[] = []

  for (const task of tasks) {
    if (task.parent_id && byId.has(task.parent_id)) {
      const siblings = childrenOf.get(task.parent_id) ?? []
      siblings.push(task)
      childrenOf.set(task.parent_id, siblings)
    } else {
      roots.push(task)
    }
  }

  const todayMs = utcDayMs(now.toISOString()) ?? Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
  )
  const dayMs: number[] = [todayMs]
  for (const task of tasks) {
    for (const value of [task.due_on, task.started_at, task.completed_at, task.inserted_at]) {
      const ms = utcDayMs(value)
      if (ms != null) dayMs.push(ms)
    }
  }

  const originMs = Math.min(...dayMs)
  const lastMs = Math.max(...dayMs)
  const horizonDays = Math.max(
    MIN_HORIZON_DAYS,
    Math.round((lastMs - originMs) / MS_PER_DAY) + 2,
  )

  const bars: GanttBar[] = []
  function walk(task: Task, depth: number) {
    bars.push(toBar(task, depth, originMs, todayMs))
    for (const child of childrenOf.get(task.id) ?? []) walk(child, depth + 1)
  }
  for (const root of roots) walk(root, 0)

  return {
    iterationName: '',
    startsOn: isoDate(originMs),
    endsOn: isoDate(originMs + horizonDays * MS_PER_DAY),
    horizonDays,
    boundaryDay: horizonDays,
    bars,
    sample: false,
    ungrouped: true,
  }
}

function toBar(
  task: Task,
  depth: number,
  originMs: number,
  todayMs: number,
): GanttBar {
  const dueMs = utcDayMs(task.due_on)
  const startedMs = utcDayMs(task.started_at)
  const completedMs = utcDayMs(task.completed_at)
  const insertedMs = utcDayMs(task.inserted_at)

  let planStart: number | null = null
  let planEnd: number | null = null
  if (dueMs != null) {
    const startMs = insertedMs ?? startedMs ?? dueMs
    planStart = toDay(Math.min(startMs, dueMs), originMs)
    planEnd = Math.max(toDay(dueMs, originMs), planStart)
  }

  let actualStart: number | null = null
  let actualEnd: number | null = null
  if (startedMs != null) {
    actualStart = toDay(startedMs, originMs)
    const endMs =
      completedMs ??
      (task.status === 'done' ? startedMs : todayMs)
    actualEnd = Math.max(toDay(endMs, originMs), actualStart)
  }

  return {
    id: task.id,
    title: task.title,
    depth,
    status: mapStatus(task.status),
    planStart,
    planEnd,
    actualStart,
    actualEnd,
    sigma: 0,
    critical: false,
    unconfirmed: false,
  }
}

function mapStatus(status: TaskStatus): GanttTaskStatus {
  return status === 'open' ? 'todo' : status
}

function utcDayMs(value: string | null | undefined): number | null {
  if (!value) return null
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return null
  return Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate())
}

function toDay(ms: number, originMs: number): number {
  return (ms - originMs) / MS_PER_DAY
}

function isoDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10)
}
