import { ApiError } from '@/api/errors'
import { getActiveLocale, translate } from '@/i18n'
import { formatIsoDay } from '@/lib/date'

export function schedulingErrorMessage(
  error: ApiError,
  titleFor: (taskId: string) => string | undefined,
): string {
  if (error.code === 'dependency_out_of_order') {
    const details = record(error.details)
    const dependsOnId = stringValue(details?.depends_on_id)
    const taskId = stringValue(details?.task_id)
    const prerequisite = dependsOnId
      ? titleFor(dependsOnId) ?? shortId(dependsOnId)
      : translate(getActiveLocale(), 'planning.dependency.unknown')
    const task = taskId ? titleFor(taskId) ?? shortId(taskId) : ''
    const planned = stringValue(details?.depends_on_planned_start_on)
    if (!planned) {
      return translate(getActiveLocale(), 'planning.error.prerequisiteBacklog', {
        prerequisite,
        task,
      })
    }
    return translate(getActiveLocale(), 'planning.error.prerequisiteLater', {
      prerequisite,
      task,
      date: formatIsoDay(planned, getActiveLocale(), {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      }),
    })
  }

  if (error.code === 'invalid_estimate') {
    return translate(getActiveLocale(), 'planning.error.estimateTooLarge')
  }

  return error.summary
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function stringValue(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

function shortId(value: string): string {
  return value.length > 10 ? `${value.slice(0, 8)}…` : value
}
