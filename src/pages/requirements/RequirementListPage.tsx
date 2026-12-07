import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Folder, Plus, Search } from 'lucide-react'
import { TASK_PRIORITIES } from '@/types/tasks'
import { formatPriority } from '@/components/board/format'
import { listProjects } from '@/api/projects'
import { createRequirement, listRequirementOverview, listRequirementLabels, searchRequirements } from '@/api/requirements'
import { PageHeader } from '@/components/PageHeader'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Field, Select } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Modal } from '@/components/ui/modal'
import { Spinner } from '@/components/ui/spinner'
import { useRequirementCards } from '@/hooks/RequirementCardsContext'
import { useAsync } from '@/hooks/useAsync'
import { useI18n } from '@/i18n/context'
import { loadRequirementSort, saveRequirementSort, requirementSortOptions } from '@/lib/requirementSort'
import { RequirementLabelFilter } from './RequirementLabelFilter'
import { RequirementForm } from './RequirementForm'
import { RequirementList } from './RequirementList'
import { WorkbenchPanel } from '@/components/layout/WorkbenchNavigation'
import { RequirementWorkbenchTree } from './RequirementWorkbenchTree'
import type { OpenRequirement } from './requirementWorkspaceLocation'

import { requirementStatuses as statuses } from '@/types/requirementLifecycle'

function FilterRow({ label, children }: { label: string; children: ReactNode }) {
  return <div className="grid grid-cols-[3.3rem_minmax(0,1fr)] items-center gap-2 text-xs [&_[data-slot=select]>span]:whitespace-normal"><span>{label}</span>{children}</div>
}

export type RequirementListWorkbench = { active: boolean; search: string; openRequirement: OpenRequirement }

export function RequirementListPage({ embedded = false, workbench }: { embedded?: boolean; workbench?: RequirementListWorkbench }) {
  const { t } = useI18n()
  const cards = useRequirementCards()
  const [routeParams, setSearchParams] = useSearchParams()
  const searchParams = workbench ? new URLSearchParams(workbench.search) : routeParams
  const useAll = !!workbench
  const latestWorkbenchSearch = useRef(workbench?.search ?? '')
  useLayoutEffect(() => {
    if (workbench?.active) latestWorkbenchSearch.current = workbench.search
  }, [workbench?.active, workbench?.search])
  const projectSlug = searchParams.get('project') ?? ''
  const status = statuses.find((value) => value === searchParams.get('status')) ?? ''
  const priority = useAll ? TASK_PRIORITIES.find((p) => String(p) === searchParams.get('priority')) : undefined
  const titleQuery = searchParams.get('q') ?? ''
  const [sort, setSort] = useState(loadRequirementSort)
  const query = useAsync(async (signal) => {
    const [requirements, projects] = await Promise.all([listRequirementOverview(signal, sort, useAll ? 'all' : undefined), listProjects(signal)])
    return { requirements: requirements.data, projects: projects.data }
  }, [cards.revision, sort, useAll])
  const [creating, setCreating] = useState(false)
  const [busy, setBusy] = useState(false)
  const [createProjectSlug, setCreateProjectSlug] = useState('')
  const projects = [...new Map([
    ...(query.data?.projects ?? []).map((project) => [project.id, project] as const),
    ...(query.data?.requirements ?? []).map(({ project }) => [project.id, project] as const),
  ]).values()]
  const labelIds = [...new Set((searchParams.get('label_ids') ?? '').split(',').filter(Boolean))]
  const mode = searchParams.get('label_match') === 'all' ? 'all' : 'any'
  const scope = projects.find(p => p.slug === projectSlug || p.id === projectSlug)?.slug
  const ready = !projectSlug || !!scope
  const filtered = !!(status || priority || titleQuery.trim() || labelIds.length)
  const searchKey = JSON.stringify([scope, sort, titleQuery.trim(), status, priority, labelIds, mode])
  const matches = useAsync(async signal => useAll && ready && filtered
    ? { key: searchKey, rows: (await searchRequirements({ name: titleQuery, priority, status: status || undefined, labelIds, match: mode }, sort, scope, signal)).data }
    : null, [useAll, ready, filtered, searchKey, cards.revision])
  const labels = useAsync(async signal => useAll && ready ? { scope, rows: (await listRequirementLabels(scope, signal)).data } : null,
    [useAll, ready, scope, cards.revision])
  const activeProjects = projects.filter((project) => project.status === 'active')
  const selectedProject = activeProjects.find((project) => project.slug === createProjectSlug)
  const items = useMemo(() => {
    const search = titleQuery.trim().toLocaleLowerCase()
    return (query.data?.requirements ?? []).flatMap((requirement) => {
      const project = requirement.project
      if (projectSlug && project.slug !== projectSlug && project.id !== projectSlug) return []
      if (useAll && requirement.parent_id) return []
      if (!useAll && status && requirement.status !== status) return []
      if (!useAll && search && !requirement.title.toLocaleLowerCase().includes(search)) return []
      return [{ requirement, project }]
    })
  }, [query.data, projectSlug, status, titleQuery, useAll])
  const matched = ready && matches.status === 'success' && matches.data?.key === searchKey ? matches.data.rows : []
  const visible = filtered ? matched : items.map(({ requirement }) => requirement)
  const allRows = (query.data?.requirements ?? []).filter(({ project }) => !projectSlug || project.slug === projectSlug || project.id === projectSlug)
  const matchIds = new Set(matched.map(row => row.id))
  const treeRows = filtered ? [...matched, ...allRows.filter(row => !matchIds.has(row.id))] : allRows


  function updateFilters(project: string, nextStatus: string, q = titleQuery) {
    const params = new URLSearchParams(searchParams)
    for (const key of ['project', 'status', 'q', 'priority', 'task']) params.delete(key)
    if (project) params.set('project', project)
    if (nextStatus) params.set('status', nextStatus)
    if (q) params.set('q', q)
    setSearchParams(params, { replace: true })
  }

  // A dropdown can finish an interaction with an earlier render's callback. Change only its own field.
  function changeWorkbenchFilters(fields: Record<string, string>) {
    const next = new URLSearchParams(latestWorkbenchSearch.current)
    for (const [field, value] of Object.entries(fields)) {
      if (value) next.set(field, value)
      else next.delete(field)
    }
    latestWorkbenchSearch.current = next.toString()
    setSearchParams(next, { replace: true })
  }

  function openCreate() {
    if (workbench) setCreateProjectSlug('')
    else setCreateProjectSlug(activeProjects.find((project) => project.slug === projectSlug || project.id === projectSlug)?.slug ?? '')
    setCreating(true)
  }

  function renderListHeader(expansionControl: ReactNode) {
    return <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
      <div className="flex items-center gap-3">
        <p className="text-xs text-muted-foreground">{t('requirements.list.count', { count: items.length })}</p>
        {expansionControl ? <><span aria-hidden className="h-3 w-px bg-border" />{expansionControl}</> : null}
      </div>
      <Select aria-label={t('requirements.list.sort')} className="ml-auto w-auto max-w-full rounded-full border-transparent bg-transparent px-2 py-1 text-xs text-muted-foreground hover:bg-muted/60" value={sort} onValueChange={(value) => {
        const next = requirementSortOptions.find((option) => option === value)
        if (!next) return
        setSort(next)
        saveRequirementSort(next)
      }} options={requirementSortOptions.map((value) => ({ value, label: t(`requirements.list.sort.${value}`) }))} />
    </div>
  }

  const createModal = <Modal open={creating} title={t('requirements.new')} onClose={() => !busy && setCreating(false)}>
      {creating ? <div className="space-y-4">
        <Field label={t('requirements.meta.project')}>
          <Select aria-label={t('requirements.meta.project')} value={createProjectSlug} disabled={busy} onValueChange={setCreateProjectSlug} options={[
            { value: '', label: t('requirements.list.selectProject') },
            ...activeProjects.map((project) => ({ value: project.slug, label: project.name })),
          ]} />
        </Field>
        <RequirementForm creating initial={{ title: '', description: '' }} submitDisabled={!selectedProject} onBusyChange={setBusy} onCancel={() => setCreating(false)} onSubmit={async (input) => {
          if (!selectedProject) return
          const { data } = await createRequirement(selectedProject.slug, input)
          setCreating(false)
          cards.changed()
          cards.open({ slug: selectedProject.slug, id: data.id, title: data.title })
        }} />
      </div> : null}
    </Modal>

  if (workbench) return <div className="min-w-0">
    {workbench.active ? <WorkbenchPanel><div className="requirement-filters space-y-3 px-3 py-3">
      <div className="flex items-center justify-between"><strong className="text-xs">{t('requirements.filters.basic')}</strong>
        <Button variant="ghost" size="sm" disabled={!status && !priority && !titleQuery} onClick={() => changeWorkbenchFilters({ q: '', status: '', priority: '' })}>{t('docs.filter.clear')}</Button></div>
      <FilterRow label={t('requirements.form.title')}><div className="relative"><Search aria-hidden className="pointer-events-none absolute left-1.5 top-1/2 size-3 -translate-y-1/2" /><Input className="pl-6" type="search" aria-label={t('requirements.list.search')} placeholder={t('requirements.list.search')} value={titleQuery} onChange={(event) => changeWorkbenchFilters({ q: event.target.value })} /></div></FilterRow>
      <FilterRow label={t('task.priority')}><Select aria-label={t('task.priority')} value={priority ? String(priority) : ''} onValueChange={(value) => changeWorkbenchFilters({ priority: value })} options={[
        { value: '', label: t('requirements.list.allPriorities') }, ...TASK_PRIORITIES.map((p) => ({ value: String(p), label: formatPriority(p) })),
      ]} /></FilterRow>
      <FilterRow label={t('requirements.filters.status')}><Select aria-label={t('requirements.list.status')} value={status} onValueChange={(value) => changeWorkbenchFilters({ status: value })} options={[
        { value: '', label: t('requirements.list.allStatuses') }, ...statuses.map((value) => ({ value, label: t(`requirements.status.${value}`) })),
      ]} /></FilterRow>
      {labels.status === 'loading' && ready ? <Spinner /> : null}
      {labels.error ? <Alert variant="error">{labels.error.summary}<Button onClick={() => void labels.reload()}>{t('common.retry')}</Button></Alert> : null}
      <RequirementLabelFilter candidates={ready && labels.status === 'success' && labels.data?.scope === scope ? labels.data?.rows ?? [] : []} ids={labelIds} mode={mode}
        onIds={ids => changeWorkbenchFilters({ label_ids: ids.join(',') })} onMode={value => changeWorkbenchFilters({ label_match: value })} />
      <hr className="border-border" />
      <FilterRow label={t('requirements.filters.sort')}><Select aria-label={t('requirements.list.sort')} value={sort} onValueChange={(value) => {
        const next = requirementSortOptions.find((option) => option === value)
        if (next) { setSort(next); saveRequirementSort(next) }
      }} options={requirementSortOptions.map((value) => ({ value, label: t(`requirements.list.sort.${value}`) }))} /></FilterRow>
    </div></WorkbenchPanel> : null}
    <RequirementWorkbenchTree rows={visible} all={treeRows} filtered={filtered} onOpen={workbench.openRequirement}
      actions={<Button variant="primary" size="sm" disabled={!activeProjects.length} onClick={openCreate}><Plus aria-hidden className="size-3.5" />{t('requirements.new')}</Button>} />
    {workbench.active ? createModal : null}
    {query.error ? <Alert variant="error" title={t('common.loadFailed')}>{query.error.summary}<Button size="sm" onClick={() => void query.reload()}>{t('common.retry')}</Button></Alert> : null}
    {filtered && matches.error ? <Alert variant="error">{matches.error.summary}<Button onClick={() => void matches.reload()}>{t('common.retry')}</Button></Alert> : null}
    {(query.status === 'loading' && !query.data || filtered && ready && matches.status === 'loading') ? <Spinner /> : null}
    {query.status === 'success' && (!filtered || !ready || (matches.status === 'success' && matches.data?.key === searchKey)) && visible.length === 0 ? <div className="p-5"><EmptyState
      title={t(filtered || projectSlug ? 'requirements.list.noMatches' : 'requirements.emptyTitle')}
      action={filtered ? <Button onClick={() => changeWorkbenchFilters({ q: '', status: '', priority: '', label_ids: '', label_match: '' })}>{t('requirements.list.clearFilters')}</Button> : undefined} /></div> : null}
  </div>

  return <div className="flex flex-col gap-5">
    {embedded ? <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold tracking-tight text-heading">{t('requirements.title')}</h2>
        <p className="text-xs text-muted-foreground">{t('requirements.list.description')}</p>
      </div>
      <Button variant="primary" className="text-sm font-medium" disabled={activeProjects.length === 0} onClick={openCreate}><Plus aria-hidden className="size-4" />{t('requirements.new')}</Button>
    </div> : <PageHeader title={t('requirements.title')} description={t('requirements.list.description')} actions={
      <Button variant="primary" disabled={activeProjects.length === 0} onClick={openCreate}><Plus aria-hidden className="size-4" />{t('requirements.new')}</Button>
    } />}
    <div role="group" aria-label={t('requirements.list.filters')} className="flex flex-wrap items-center gap-2">
      <Select aria-label={t('requirements.list.project')} className="min-w-0 flex-1 rounded-full border-border/75 bg-card/60 px-3 py-2 text-xs text-muted-foreground sm:w-auto sm:max-w-64 sm:flex-none" value={projects.find((project) => project.slug === projectSlug || project.id === projectSlug)?.slug ?? projectSlug} onValueChange={(value) => updateFilters(value, status)} options={[
        { value: '', label: <span className="flex items-center gap-1.5"><Folder aria-hidden className="size-3.5 shrink-0" />{t('requirements.list.allProjects')}</span> },
        ...projects.map((project) => ({ value: project.slug, label: project.name })),
      ]} />
      <Select aria-label={t('requirements.list.status')} className="min-w-0 flex-1 rounded-full border-border/75 bg-card/60 px-3 py-2 text-xs text-muted-foreground sm:w-auto sm:max-w-48 sm:flex-none" value={status} onValueChange={(value) => updateFilters(projectSlug, value)} options={[
        { value: '', label: t('requirements.list.allStatuses') },
        ...statuses.map((value) => ({ value, label: t(`requirements.status.${value}`) })),
      ]} />
      <label className="relative min-w-0 basis-full sm:ml-auto sm:w-60 sm:basis-auto">
        <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input type="search" className="rounded-full border-border/75 bg-card/60 py-2 pl-9 text-xs" aria-label={t('requirements.list.search')} placeholder={t('requirements.list.search')} value={titleQuery} onChange={(event) => updateFilters(projectSlug, status, event.target.value)} />
      </label>
    </div>
    {query.error ? <Alert variant="error" title={t('common.loadFailed')}>{query.error.summary}<div className="mt-2"><Button size="sm" onClick={() => void query.reload()}>{t('common.retry')}</Button></div></Alert> : null}
    {query.status === 'loading' && !query.data ? <Spinner /> : null}
    {query.data ? <>
      {items.length === 0 ? renderListHeader(null) : null}
      {items.length > 0 ? <RequirementList items={items} showProject presentation="rows" sort={sort} renderHeader={renderListHeader} /> : <EmptyState
        title={t(query.data.requirements.length === 0 ? 'requirements.emptyTitle' : 'requirements.list.noMatches')}
        description={t(query.data.requirements.length === 0 ? 'requirements.emptyDescription' : 'requirements.list.noMatchesHint')}
        action={projectSlug || status || titleQuery ? <Button onClick={() => updateFilters('', '', '')}>{t('requirements.list.clearFilters')}</Button> : undefined}
      />}
      {activeProjects.length === 0 ? <p className="text-sm text-muted-foreground">{t('requirements.list.noActiveProjects')}</p> : null}
    </> : null}
    {createModal}
  </div>
}
