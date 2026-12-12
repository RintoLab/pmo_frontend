import { useContext, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { CalendarX2 } from 'lucide-react'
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
import { useLabelRevision } from '@/hooks/useLabelRevision'
import { RequirementLabelFilter } from '@/pages/requirements/RequirementLabelFilter'
import type { PlanningRequirement } from '@/types/requirementSchedule'
import { TASK_PRIORITIES } from '@/types/tasks'
import { backlogFilters } from './backlogFilters'
import { BacklogRequirement } from './BacklogRequirement'
import { PlanningDropZone } from './PlanningDrag'
import { PlanningActions } from './planningActions'

const fieldRow = 'grid grid-cols-[3.2rem_minmax(0,1fr)] items-center gap-1.5'

export function BacklogPanel({ params, change, requirements, loading, error, reload }: {
  params: URLSearchParams
  change: (next: URLSearchParams) => void
  requirements: readonly PlanningRequirement[]
  loading: boolean
  error?: string
  reload: () => void
}) {
  const { t } = useI18n()
  const actions = useContext(PlanningActions)
  const { filters, filtered, sort } = backlogFilters(params)
  const searchKey = params.toString()
  const revision = useLabelRevision()
  const matches = useAsync(async signal => filtered ? {
    key: searchKey, ids: (await searchRequirements(filters, sort, signal)).data.map(row => row.id),
  } : null, [searchKey, requirements, revision])
  const labels = useAsync(async signal => (await listRequirementLabels(signal)).data, [revision])
  function update(key: string, value: string | readonly string[]) {
    const next = new URLSearchParams(params)
    next.delete(key)
    for (const item of typeof value === 'string' ? [value] : value) if (item) next.append(key, item)
    change(next)
  }
  const { eligible: groups, blocked } = useMemo(() => planningRequirementGroups(requirements), [requirements])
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
  const visibleBlocked = filtered ? blocked.filter(row => ids?.includes(row.id)) : blocked
  const pendingLeaves = groups.reduce((sum, group) => sum + group.pendingCount, 0)
  const failure = error || (filtered && matches.error?.summary)
  return <aside aria-label="Backlog" className="min-w-0">
    <header className="flex items-center justify-between border-b border-border px-2.5 py-2"><h2 className="font-serif text-base">Backlog</h2><span className="text-xs">{t('planning.pendingTotal', { n: pendingLeaves })}</span></header>
    <div className="grid gap-2 border-b border-border p-2 text-xs">
      <label className={fieldRow}><span>{t('requirements.form.title')}</span><Input type="search" aria-label={t('requirements.list.search')} value={filters.name} onChange={e => update('name', e.target.value)} /></label>
      <label className={fieldRow}><span>{t('task.priority')}</span>
        <Select aria-label={t('task.priority')} value={String(filters.priority ?? '')} onValueChange={v => update('priority', v)} options={[{ value: '', label: t('requirements.list.allPriorities') }, ...TASK_PRIORITIES.map(p => ({ value: String(p), label: formatPriority(p) }))]} />
      </label>
      {labels.error && <Alert variant="error">{labels.error.summary}<Button onClick={() => void labels.reload()}>{t('common.retry')}</Button></Alert>}
      {labels.status === 'loading' && <span role="status">{t('common.loading')}</span>}
      {labels.status === 'success' && <RequirementLabelFilter candidates={labels.data ?? []} ids={[...filters.labelIds]} mode={filters.match} onMode={v => update('match', v)} onIds={v => update('label', v)} />}
      <label className={fieldRow}><span>{t('requirements.filters.sort')}</span>
        <Select aria-label={t('requirements.list.sort')} value={sort} onValueChange={v => update('sort', v)} options={requirementSortOptions.map(s => ({ value: s, label: t(`requirements.list.sort.${s}`) }))} />
      </label>
      <Button size="sm" variant="ghost" disabled={!filtered} onClick={() => change(new URLSearchParams({ sort }))}>{t('docs.filter.clear')}</Button>
    </div>
    {failure ? <Alert variant="error">{failure}<Button onClick={() => { reload(); void matches.reload() }}>{t('common.retry')}</Button></Alert>
      : loading || (filtered && (!ids || matches.status === 'loading')) ? <Spinner /> : <>
        <p className="px-2 pt-2 text-xs">{t(filtered ? 'planning.matchCount' : 'planning.pendingCount', { n: visible.length })}</p>
        <PlanningDropZone className="min-h-32 p-2" disabled={!actions || actions.busy} onMove={id => actions?.remove(id)}>
          {visible.length ? visible.map(group => <BacklogRequirement key={group.requirement.id} group={group} />)
            : <div className="flex min-h-28 flex-col items-center justify-center gap-2 text-center text-[0.78rem] text-muted-foreground">
              <CalendarX2 className="size-5" aria-hidden />
              {t(filtered ? 'planning.noMatches' : 'planning.backlogEmpty')}
            </div>}
        </PlanningDropZone>
        {visibleBlocked.length > 0 ? <section className="border-t p-2">
          <h3>{t('requirements.lifecycle.closedAncestor')}</h3>
          <ul>{visibleBlocked.map(row => <li key={row.id} data-blocked-requirement-id={row.id}>
            <Link to={`/requirements/${encodeURIComponent(row.id)}`}>{row.title}</Link>
          </li>)}</ul>
        </section> : null}
      </>}
  </aside>
}
