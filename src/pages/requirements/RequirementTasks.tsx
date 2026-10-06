import { useMemo, useState } from 'react'
import { ChevronRight, Clock3, GitBranch, ListTodo } from 'lucide-react'
import { getRequirement, listRequirements } from '@/api/requirements'
import { listProjectTasks } from '@/api/tasks'
import { TaskCardDetail } from '@/components/board/TaskCardDetail'
import { formatMinutes, STATUS_LABEL_KEY, statusBadgeVariant } from '@/components/board/format'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { useAsync } from '@/hooks/useAsync'
import { useRequirementCards } from '@/hooks/RequirementCardsContext'
import { useI18n } from '@/i18n/context'
import { tasksToDetailCards } from '@/lib/boardFromTasks'
import type { Project } from '@/types/api'
import type { Requirement } from '@/types/requirements'
import { RequirementEstimation } from './RequirementEstimation'

export function RequirementTasks({ project, requirement, canEstimate, disabled }: {
  project: Project
  requirement: Requirement
  canEstimate: boolean
  disabled: boolean
}) {
  const { t } = useI18n()
  const cards = useRequirementCards()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const query = useAsync(async (signal) => {
    const [tasks, requirements] = await Promise.all([
      listProjectTasks(project.slug, {}, signal),
      listRequirements(project.slug, signal, 'all'),
    ])
    // Task history can refer to archived requirements omitted by the collection.
    // Resolve those and their ancestors so this list matches the workload rollup.
    const byId = new Map(requirements.data.map((item) => [item.id, item]))
    byId.set(requirement.id, requirement)
    const missing = new Set(tasks.data.map((task) => task.requirement_id).filter((id) => !byId.has(id)))
    while (missing.size > 0) {
      const batch = [...missing].slice(0, 8)
      const resolved = await Promise.all(batch.map(async (id) => (await getRequirement(project.slug, id, signal)).data))
      for (const item of resolved) { byId.set(item.id, item); missing.delete(item.id) }
      for (const item of resolved) {
        if (item.parent_id && !byId.has(item.parent_id)) missing.add(item.parent_id)
      }
    }
    return { tasks: tasks.data, requirements: [...byId.values()] }
  }, [project.slug, requirement.id, cards.revision])
  const taskCards = useMemo(() => tasksToDetailCards(query.data?.tasks ?? []), [query.data?.tasks])
  const requirements = new Map(query.data?.requirements.map((item) => [item.id, item]) ?? [])
  // The detail can still be opened after archival; the collection omits archives.
  requirements.set(requirement.id, requirement)
  const children = new Map<string, string[]>()
  for (const item of requirements.values()) {
    if (item.parent_id) children.set(item.parent_id, [...(children.get(item.parent_id) ?? []), item.id])
  }
  const ids = new Set<string>()
  const pending = [requirement.id]
  while (pending.length) {
    const id = pending.pop()!
    if (ids.has(id)) continue
    ids.add(id)
    pending.push(...(children.get(id) ?? []))
  }
  const tasks = query.data?.tasks.filter((task) => task.kind === 'work' && ids.has(task.requirement_id)) ?? []
  const selected = selectedId ? taskCards.get(selectedId) ?? null : null
  const selectedTask = query.data?.tasks.find((task) => task.id === selectedId)
  const selectedRequirement = selectedTask ? requirements.get(selectedTask.requirement_id) : undefined
  const heading = <div className="flex items-center gap-2">
    <h2 id="requirement-tasks" className="font-[family-name:var(--ui)] text-[0.72rem] font-semibold tracking-wide text-muted-foreground uppercase">{t('requirements.tasks.title')}</h2>
    {query.data ? <span className="rounded bg-muted px-1.5 py-0.5 text-[0.7rem] tabular-nums text-muted-foreground">{tasks.length}</span> : null}
  </div>

  return <section aria-labelledby="requirement-tasks" className="space-y-3 border-t border-border pt-5">
    {canEstimate ? <RequirementEstimation ids={[requirement.id]} heading={heading} disabled={disabled || !query.data || tasks.length === 0} /> : heading}
    {requirement.child_count > 0 ? <p className="text-xs text-muted-foreground">{t('requirements.tasks.includesChildren')}</p> : null}
    {query.error ? <Alert variant="error" title={t('common.loadFailed')}>
      {query.error.summary}
      <div className="mt-2"><Button size="sm" onClick={() => void query.reload()}>{t('common.retry')}</Button></div>
    </Alert> : null}
    {!query.data && query.status === 'loading' ? <Spinner /> : null}
    {query.data && tasks.length === 0 ? <div className="flex gap-3 rounded-xl bg-muted/35 px-4 py-5">
      <ListTodo aria-hidden className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
      <div className="space-y-1">
        <p className="text-sm font-medium text-heading">{t('requirements.tasks.empty')}</p>
        <p className="text-xs leading-relaxed text-muted-foreground">{t('requirements.tasks.emptyHint')}</p>
      </div>
    </div> : null}
    {tasks.length > 0 ? <ul className="divide-y divide-border rounded-xl border border-border">
      {tasks.map((task) => {
        const card = taskCards.get(task.id)!
        return <li key={task.id}>
          <button type="button" aria-haspopup="dialog" disabled={disabled} onClick={() => setSelectedId(task.id)}
            className="group flex w-full cursor-pointer items-center gap-3 rounded-lg px-3.5 py-3 text-left outline-none transition-colors hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/25 disabled:cursor-default disabled:opacity-60">
            <span className="min-w-0 flex-1 space-y-1.5">
              <span className="block break-words text-[0.88rem] font-medium text-heading">{task.title}</span>
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
                <Badge variant={statusBadgeVariant(card.status)}>{t(STATUS_LABEL_KEY[card.status])}</Badge>
                <span className="inline-flex items-center gap-1.5"><Clock3 aria-hidden className="size-3.5" />{task.estimate ? formatMinutes(task.estimate.expected) : t('requirements.workload.unestimated')}</span>
                <span className="inline-flex items-center gap-1.5" title={task.repo_id}><GitBranch aria-hidden className="size-3.5" />{project.repos.find((repo) => repo.id === task.repo_id)?.name ?? task.repo_id}</span>
                {task.requirement_id !== requirement.id ? <span className="break-words">{requirements.get(task.requirement_id)?.title}</span> : null}
              </span>
            </span>
            <ChevronRight aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
          </button>
        </li>
      })}
    </ul> : null}
    <TaskCardDetail card={selected} cardsById={taskCards}
      live={project.status === 'active' && !!selectedRequirement && !selectedRequirement.archived_at}
      onClose={() => setSelectedId(null)} onOpenCard={setSelectedId} onMutated={cards.changed} />
  </section>
}
