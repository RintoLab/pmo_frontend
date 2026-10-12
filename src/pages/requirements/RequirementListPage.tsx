import { useMemo, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Folder, Plus, Search } from 'lucide-react'
import { listProjects } from '@/api/projects'
import { createRequirement, listRequirementOverview } from '@/api/requirements'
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
import { RequirementForm } from './RequirementForm'
import { RequirementList } from './RequirementList'

const statuses = ['draft', 'analyzed', 'active', 'completed', 'cancelled'] as const

export function RequirementListPage({ embedded = false }: { embedded?: boolean }) {
  const { t } = useI18n()
  const cards = useRequirementCards()
  const [searchParams, setSearchParams] = useSearchParams()
  const projectSlug = searchParams.get('project') ?? ''
  const status = statuses.find((value) => value === searchParams.get('status')) ?? ''
  const titleQuery = searchParams.get('q') ?? ''
  const [sort, setSort] = useState(loadRequirementSort)
  const query = useAsync(async (signal) => {
    const [requirements, projects] = await Promise.all([listRequirementOverview(signal, sort), listProjects(signal)])
    return { requirements: requirements.data, projects: projects.data }
  }, [cards.revision, sort])
  const [creating, setCreating] = useState(false)
  const [busy, setBusy] = useState(false)
  const [createProjectSlug, setCreateProjectSlug] = useState('')
  const projects = [...new Map([
    ...(query.data?.projects ?? []).map((project) => [project.id, project] as const),
    ...(query.data?.requirements ?? []).map(({ project }) => [project.id, project] as const),
  ]).values()]
  const activeProjects = projects.filter((project) => project.status === 'active')
  const selectedProject = activeProjects.find((project) => project.slug === createProjectSlug)
  const items = useMemo(() => {
    const search = titleQuery.trim().toLocaleLowerCase()
    return (query.data?.requirements ?? []).flatMap((requirement) => {
      const project = requirement.project
      if (projectSlug && project.slug !== projectSlug && project.id !== projectSlug) return []
      if (status && requirement.status !== status) return []
      if (search && !requirement.title.toLocaleLowerCase().includes(search)) return []
      return [{ requirement, project }]
    })
  }, [query.data, projectSlug, status, titleQuery])


  function updateFilters(project: string, nextStatus: string, q = titleQuery) {
    const params = new URLSearchParams(searchParams)
    for (const key of ['project', 'status', 'q', 'task']) params.delete(key)
    if (project) params.set('project', project)
    if (nextStatus) params.set('status', nextStatus)
    if (q) params.set('q', q)
    setSearchParams(params, { replace: true })
  }

  function openCreate() {
    setCreateProjectSlug(activeProjects.find((project) => project.slug === projectSlug || project.id === projectSlug)?.slug ?? '')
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
    <Modal open={creating} title={t('requirements.new')} onClose={() => !busy && setCreating(false)}>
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
  </div>
}
