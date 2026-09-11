import { mondayOf } from '@/lib/date'
import type { HistoryRecord } from '@/types/schedule'

/** 使用服务端的实际完成日期归周，跨周任务只在完成周出现。 */
export function completedHistoryByWeek(
  history: readonly HistoryRecord[],
  weeks: readonly string[],
): Map<string, HistoryRecord[]> {
  const grouped = new Map(weeks.map((week) => [week, [] as HistoryRecord[]]))
  for (const record of history) {
    if (record.task.kind !== 'work' || record.task.status !== 'done' || !record.completed_on) continue
    grouped.get(mondayOf(record.completed_on))?.push(record)
  }
  for (const records of grouped.values()) {
    records.sort((a, b) =>
      b.completed_on!.localeCompare(a.completed_on!) ||
      (b.task.completed_at ?? '').localeCompare(a.task.completed_at ?? '') ||
      a.task.id.localeCompare(b.task.id),
    )
  }
  return grouped
}
