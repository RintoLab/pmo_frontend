import { Clock3 } from 'lucide-react'
import { formatMinutes } from '@/components/board/format'
import { useI18n } from '@/i18n/context'
import type { RequirementWorkload as Workload } from '@/types/requirements'

export function RequirementWorkload({ workload, detailed = false }: { workload: Workload; detailed?: boolean }) {
  const { t } = useI18n()
  if (!workload) return null
  const { estimate } = workload
  if (detailed) return <dl className="space-y-2.5 text-xs">
    {(['optimistic', 'likely', 'pessimistic'] as const).map((dimension) => <div key={dimension} className="flex items-center justify-between gap-3">
      <dt className="text-muted-foreground">{t(`requirements.workload.${dimension}`)}</dt>
      <dd className="font-medium text-heading tabular-nums">{estimate.total ? formatMinutes(estimate.total[dimension]) : '—'}</dd>
    </div>)}
  </dl>
  return <div className="space-y-2 text-xs text-muted-foreground">
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
      <span className="inline-flex items-center gap-1.5"><Clock3 aria-hidden className="size-3.5" />{estimate.total
        ? t('requirements.workload.known', { value: formatMinutes(estimate.total.expected) })
        : t(workload.task_count === 0 ? 'requirements.workload.unplanned' : 'requirements.workload.unestimated')}</span>
      {workload.task_count > 0 ? <span>{t('requirements.workload.tasks', { count: workload.task_count })}</span> : null}
      {estimate.unestimated_tasks > 0 ? <span className="text-amber-700 dark:text-amber-400">{t('requirements.workload.missing', { count: estimate.unestimated_tasks })}</span> : null}
      {workload.unplanned_requirement_count > 0 && workload.task_count > 0 ? <span className="text-amber-700 dark:text-amber-400">{t('requirements.workload.unplannedCount', { count: workload.unplanned_requirement_count })}</span> : null}
    </div>
  </div>
}
