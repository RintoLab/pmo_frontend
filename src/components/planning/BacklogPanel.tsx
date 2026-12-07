import { useMemo } from 'react'
import { listRequirementLabels, searchRequirements } from '@/api/requirements'
import { formatPriority } from '@/components/board/format'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { useAsync } from '@/hooks/useAsync'
import { useI18n } from '@/i18n/context'
import { planningRequirementGroups, type PlanningRequirementGroup } from '@/lib/planningRequirements'
import { requirementSortOptions } from '@/lib/requirementSort'
import { RequirementLabelFilter } from '@/pages/requirements/RequirementLabelFilter'
import { requirementStatuses } from '@/types/requirementLifecycle'
import type { RequirementOverview } from '@/types/requirements'
import { TASK_PRIORITIES, type Task } from '@/types/tasks'
import { backlogFilters } from './backlogFilters'
import { DropList, PlanningTaskCard, RequirementGroup } from './ScheduleBoard'

const fieldRow = 'grid grid-cols-[3.2rem_minmax(0,1fr)] items-center gap-1.5'

export function BacklogPanel({ params, change, tasks, requirements, projectNames, busy, movingTaskId, movingRequirementId, loading, error, reload, onOpenTask, onReturn }: {
  params: URLSearchParams; change: (next: URLSearchParams) => void; tasks: Task[]; requirements: RequirementOverview[];
  projectNames: Map<string, string>; busy: boolean; movingTaskId: string | null; movingRequirementId: string | null;
  loading: boolean; error?: string; reload: () => void; onOpenTask: (id: string) => void; onReturn: (id: string) => void
}) {
  const { t } = useI18n()
  const { filters, filtered, sort } = backlogFilters(params)
  const searchKey = params.toString()
  const matches = useAsync(async signal => filtered ? {
    key: searchKey, ids: (await searchRequirements(filters, sort, undefined, signal)).data.map(row => row.id),
  } : null, [searchKey, requirements])
  const labels = useAsync(async signal => (await listRequirementLabels(undefined, signal)).data, [])
  function update(key: string, value: string | readonly string[]) {
    const next = new URLSearchParams(params)
    next.delete(key)
    for (const item of typeof value === 'string' ? [value] : value) if (item) next.append(key, item)
    change(next)
  }
  const { groups, ungrouped } = useMemo(() => planningRequirementGroups(requirements, tasks), [requirements, tasks])
  const groupIndex = useMemo(() => {
    const byId = new Map<string, PlanningRequirementGroup>()
    function visit(group: PlanningRequirementGroup) { byId.set(group.requirement.id, group); group.children.forEach(visit) }
    groups.forEach(visit)
    return byId
  }, [groups])
  const ids = matches.data?.key === searchKey ? matches.data.ids : undefined
  // Search is a flat, ordered result across all levels. A group's preview count and
  // server command still refer to its whole subtree, even when children don't match.
  const visible = filtered ? (ids ?? []).flatMap(id => {
    const group = groupIndex.get(id)
    return group ? [group] : []
  }) : groups
  const matchIds = new Set(ids)
  const independent = filtered ? ungrouped.filter(task => matchIds.has(task.requirement_id)) : ungrouped
  const failure = error || (filtered && matches.error?.summary)
  return <aside aria-label="Backlog" className="min-w-0">
    <header className="flex items-center justify-between border-b border-border px-2.5 py-2"><h2 className="font-serif text-base">Backlog</h2><span className="text-xs">{t('planning.pendingTotal', { n: tasks.length })}</span></header>
    <div className="grid gap-2 border-b border-border p-2 text-xs">
      <label className={fieldRow}><span>{t('requirements.form.title')}</span><Input type="search" aria-label={t('requirements.list.search')} value={filters.name} onChange={e => update('name', e.target.value)} /></label>
      <label className={fieldRow}><span>{t('task.priority')}</span>
        <Select aria-label={t('task.priority')} value={String(filters.priority ?? '')} onValueChange={v => update('priority', v)} options={[{ value: '', label: t('requirements.list.allPriorities') }, ...TASK_PRIORITIES.map(p => ({ value: String(p), label: formatPriority(p) }))]} />
      </label>
      <label className={fieldRow}><span>{t('requirements.filters.status')}</span>
        <Select aria-label={t('requirements.list.status')} value={filters.status ?? ''} onValueChange={v => update('status', v)} options={[{ value: '', label: t('requirements.list.allStatuses') }, ...requirementStatuses.map(s => ({ value: s, label: t(`requirements.status.${s}`) }))]} />
      </label>
      {labels.error && <Alert variant="error">{labels.error.summary}<Button onClick={() => void labels.reload()}>{t('common.retry')}</Button></Alert>}
      <RequirementLabelFilter candidates={labels.data ?? []} ids={[...filters.labelIds]} mode={filters.match} onMode={v => update('match', v)} onIds={v => update('label', v)} />
      <label className={fieldRow}><span>{t('requirements.filters.sort')}</span>
        <Select aria-label={t('requirements.list.sort')} value={sort} onValueChange={v => update('sort', v)} options={requirementSortOptions.map(s => ({ value: s, label: t(`requirements.list.sort.${s}`) }))} />
      </label>
      <Button size="sm" variant="ghost" disabled={!filtered} onClick={() => change(new URLSearchParams({ sort }))}>{t('docs.filter.clear')}</Button>
    </div>
    {failure ? <Alert variant="error">{failure}<Button onClick={() => { reload(); void matches.reload() }}>{t('common.retry')}</Button></Alert>
      : loading || (filtered && (!ids || matches.status === 'loading')) ? <Spinner /> : <>
        <p className="px-2 pt-2 text-xs">{t(filtered ? 'planning.matchCount' : 'planning.pendingCount', { n: visible.length })}</p>
        <DropList className="min-h-32 p-2" empty={t(filtered ? ids?.length ? 'planning.noPending' : 'planning.noMatches' : 'planning.backlogEmpty')} disabled={busy} onDropTask={onReturn}>
          {[...visible.map(group => <RequirementGroup key={group.requirement.id} {...{ group, busy, movingTaskId, movingRequirementId, projectNames, onOpenTask }} />),
            ...independent.map(task => <PlanningTaskCard key={task.id} task={task} projectName={projectNames.get(task.project_id)} moving={movingTaskId === task.id} onOpen={() => onOpenTask(task.id)} />)]}
        </DropList>
      </>}
  </aside>
}
