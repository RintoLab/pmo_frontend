import { Clock3 } from 'lucide-react'
import { formatMinutes } from '@/components/board/format'
import { useI18n } from '@/i18n/context'
import type { RequirementWorkload as Workload } from '@/types/requirements'

export function RequirementWorkload({ workload, detailed = false }: { workload: Workload; detailed?: boolean }) {
  const { t } = useI18n()
  if (!workload) return null
  const { estimate } = workload
  return <div className="space-y-2 text-xs text-muted-foreground">
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
      <span className="inline-flex items-center gap-1.5"><Clock3 aria-hidden className="size-3.5" />{estimate.total
        ? t('requirements.workload.known', { value: formatMinutes(estimate.total.expected) })
        : t(workload.task_count === 0 ? 'requirements.workload.unplanned' : 'requirements.workload.unestimated')}</span>
      {workload.task_count > 0 ? <span>{t('requirements.workload.tasks', { count: workload.task_count })}</span> : null}
      {estimate.unestimated_tasks > 0 ? <span className="text-amber-700 dark:text-amber-400">{t('requirements.workload.missing', { count: estimate.unestimated_tasks })}</span> : null}
      {workload.unplanned_requirement_count > 0 && workload.task_count > 0 ? <span className="text-amber-700 dark:text-amber-400">{t('requirements.workload.unplannedCount', { count: workload.unplanned_requirement_count })}</span> : null}
    </div>
    {detailed ? <>
      <p>{t('requirements.workload.remaining', { value: estimate.remaining ? formatMinutes(estimate.remaining.expected) : '—', count: workload.remaining_task_count })}</p>
      {estimate.total ? <p>{t('requirements.workload.range', { optimistic: formatMinutes(estimate.total.optimistic), likely: formatMinutes(estimate.total.likely), pessimistic: formatMinutes(estimate.total.pessimistic) })}</p> : null}
      <p className="leading-relaxed">{t('requirements.workload.hint')}</p>
    </> : null}
  </div>
}
