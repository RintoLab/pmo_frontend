import { useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, Clock3, GitBranch, ListTodo } from 'lucide-react'
import { listProjectTasks } from '@/api/tasks'
import { getRequirement, listRequirements } from '@/api/requirements'
import { TaskCardDetail } from '@/components/board/TaskCardDetail'
import { formatMinutes, formatPriority, STATUS_LABEL_KEY, statusBadgeVariant } from '@/components/board/format'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { useAsync } from '@/hooks/useAsync'
import { useRequirementCards } from '@/hooks/RequirementCardsContext'
import { useSearchParamOverlay } from '@/hooks/useSearchParamOverlay'
import { useI18n } from '@/i18n/context'
import { tasksToDetailCards } from '@/lib/boardFromTasks'
import { requirementTaskGroups, type RequirementTaskGroup } from '@/lib/requirementTaskGroups'
import { RequirementStatusBadge } from '@/pages/requirements/RequirementStatusBadge'
import type { Project } from '@/types/api'

export function ProjectTasksTab({ project }: { project: Project }) {
  const { t } = useI18n()
  const requirementCards = useRequirementCards()
  const { value: selectedId, open: openTask, close: closeTask } = useSearchParamOverlay('task')
  const query = useAsync(async (signal) => {
    const [tasks, requirements] = await Promise.all([
      listProjectTasks(project.slug, {}, signal), listRequirements(project.slug, signal, 'all'),
    ])
    const byId = new Map(requirements.data.map((requirement) => [requirement.id, requirement]))
    // Collection reads omit archives. Resolve task owners and all missing ancestors
    // so historical tasks keep their names and their place in the requirement tree.
    const missing = new Set(tasks.data.filter((task) => task.kind === 'work').map((task) => task.requirement_id))
    for (const requirement of byId.values()) if (requirement.parent_id) missing.add(requirement.parent_id)
    while (missing.size) {
      const batch = [...missing].slice(0, 8)
      const resolved = await Promise.all(batch.filter((id) => !byId.has(id)).map(async (id) => (await getRequirement(project.slug, id, signal)).data))
      for (const id of batch) missing.delete(id)
      for (const requirement of resolved) {
        byId.set(requirement.id, requirement)
        if (requirement.parent_id && !byId.has(requirement.parent_id)) missing.add(requirement.parent_id)
      }
    }
    return { tasks: tasks.data, requirements: [...byId.values()] }
  }, [project.slug, requirementCards.revision])
  const groups = useMemo(() => requirementTaskGroups(query.data?.requirements ?? [], query.data?.tasks ?? []), [query.data])
  const cards = useMemo(() => tasksToDetailCards(query.data?.tasks ?? []), [query.data])
  const selectedTask = query.data?.tasks.find((task) => task.id === selectedId)
  const owner = query.data?.requirements.find((requirement) => requirement.id === selectedTask?.requirement_id)

  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set())
  function renderGroup(group: RequirementTaskGroup) {
    const collapsed = collapsedIds.has(group.requirement.id)
    const { requirement, children, tasks, taskCount } = group
    return <li key={requirement.id} className="min-w-0">
      <div className="flex items-center gap-2 rounded-lg px-3 py-3 hover:bg-muted/40">
        <button type="button" aria-expanded={!collapsed} aria-label={t(collapsed ? 'project.tasks.expand' : 'project.tasks.collapse', { title: requirement.title })}
          onClick={() => setCollapsedIds((previous) => { const next = new Set(previous); if (collapsed) next.delete(requirement.id); else next.add(requirement.id); return next })} className="shrink-0 rounded p-1 text-muted-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
          {collapsed ? <ChevronRight className="size-4" /> : <ChevronDown className="size-4" />}
        </button>
        <button type="button" aria-haspopup="dialog" onClick={() => requirementCards.open({ slug: project.slug, id: requirement.id, title: requirement.title })}
          className="min-w-0 cursor-pointer break-words text-left text-sm font-medium text-heading hover:text-primary focus-visible:ring-2 focus-visible:ring-ring">{requirement.title}</button>
        <div className="ml-auto flex shrink-0 flex-wrap items-center justify-end gap-2">
          <RequirementStatusBadge status={requirement.status} />
          <Badge variant="muted">{formatPriority(requirement.priority)}</Badge>
          {requirement.archived_at ? <Badge variant="muted">{t('status.archived')}</Badge> : null}
          <span className="text-xs tabular-nums text-muted-foreground">{t('project.tasks.count', { count: taskCount })}</span>
        </div>
      </div>
      {!collapsed ? <div className="ml-5 border-l border-border pl-2 sm:ml-6 sm:pl-3">
        {tasks.length ? <ul className="divide-y divide-border/60">{tasks.map((task) => {
          const card = cards.get(task.id)!
          return <li key={task.id}><button type="button" aria-haspopup="dialog" onClick={() => openTask(task.id)}
            className="group flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-3 text-left hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring">
            <ListTodo aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 space-y-1.5">
              <span className="block break-words text-sm text-heading">{task.title}</span>
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                <Badge variant={statusBadgeVariant(card.status)}>{t(STATUS_LABEL_KEY[card.status])}</Badge>
                <span className="inline-flex items-center gap-1"><GitBranch aria-hidden className="size-3" />{project.repos.find((repo) => repo.id === task.repo_id)?.name ?? task.repo_id}</span>
                <span className="inline-flex items-center gap-1"><Clock3 aria-hidden className="size-3" />{task.estimate ? formatMinutes(task.estimate.expected) : t('requirements.workload.unestimated')}</span>
              </span>
            </span>
            <ChevronRight aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
          </button></li>
        })}</ul> : null}
        {children.length ? <ul>{children.map(renderGroup)}</ul> : null}
        {!tasks.length && !children.length ? <p className="px-3 py-3 text-xs text-muted-foreground">{t('project.tasks.noTasks')}</p> : null}
      </div> : null}
    </li>
  }

  return <div className="space-y-3">
    <p className="text-sm text-muted-foreground">{t('project.tasks.subtitle')}</p>
    {query.error ? <Alert variant="error" title={t('common.loadFailed')}>{query.error.summary}<div className="mt-2"><Button size="sm" onClick={() => void query.reload()}>{t('common.retry')}</Button></div></Alert> : null}
    {!query.data && query.status === 'loading' ? <Spinner /> : null}
    {query.data && groups.length === 0 ? <div className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">{t('project.tasks.empty')}</div> : null}
    {groups.length ? <ul className="divide-y divide-border rounded-xl border border-border bg-card p-2" aria-label={t('project.tab.tasks')}>{groups.map(renderGroup)}</ul> : null}
    <TaskCardDetail card={selectedId ? cards.get(selectedId) ?? null : null} cardsById={cards}
      live={project.status === 'active' && !!owner && !owner.archived_at}
      onClose={closeTask} onOpenCard={openTask} onMutated={requirementCards.changed} />
  </div>
}
