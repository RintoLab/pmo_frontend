import { labelCatalogue } from '@/api/labels'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Plus, Search } from 'lucide-react'
import { TASK_PRIORITIES } from '@/types/tasks'
import { formatPriority } from '@/components/board/format'
import { useFlash } from '@/components/ui/flashContext'
import { createRequirement, listRequirements, searchRequirements } from '@/api/requirements'
import { PageHeader } from '@/components/PageHeader'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Select } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Modal } from '@/components/ui/modal'
import { Spinner } from '@/components/ui/spinner'
import { useRequirementCards } from '@/hooks/RequirementCardsContext'
import { useAsync } from '@/hooks/useAsync'
import { useI18n } from '@/i18n/context'
import { loadRequirementSort, saveRequirementSort, requirementSortOptions } from '@/lib/requirementSort'
import { useLabelRevision } from '@/hooks/useLabelRevision'
import { RequirementLabelFilter } from './RequirementLabelFilter'
import { RequirementForm } from './RequirementForm'
import { RequirementList } from './RequirementList'
import { WorkbenchPanel } from '@/components/layout/WorkbenchNavigation'
import { RequirementWorkbenchTree } from './RequirementWorkbenchTree'
import type { OpenRequirement } from './requirementWorkspaceLocation'

import { isLegacyRequirementStatus, requirementStatuses as statuses } from '@/types/requirementLifecycle'

function FilterRow({ label, children }: { label: string; children: ReactNode }) {
  return <div className="grid grid-cols-[3.3rem_minmax(0,1fr)] items-center gap-2 text-xs [&_[data-slot=select]>span]:whitespace-normal"><span>{label}</span>{children}</div>
}

export type RequirementListWorkbench = { active: boolean; search: string; openRequirement: OpenRequirement }

export function RequirementListPage({ embedded = false, workbench }: { embedded?: boolean; workbench?: RequirementListWorkbench }) {
  const { t } = useI18n()
  const cards = useRequirementCards()
  const flash = useFlash()
  const [routeParams, setSearchParams] = useSearchParams()
  const searchParams = workbench ? new URLSearchParams(workbench.search) : routeParams
  const useAll = !!workbench
  const latestWorkbenchSearch = useRef(workbench?.search ?? '')
  useLayoutEffect(() => {
    if (workbench?.active) latestWorkbenchSearch.current = workbench.search
  }, [workbench?.active, workbench?.search])
  const requestedStatus = searchParams.get('status')
  const status = statuses.find(value => value === requestedStatus) ?? ''
  const location = useLocation()
  const navigate = useNavigate()
  const active = !workbench || workbench.active
  // The list stays mounted behind a detail route. Never normalize the detail URL.
  useEffect(() => {
    if (!active || !requestedStatus || !isLegacyRequirementStatus(requestedStatus)) return
    const params = new URLSearchParams(location.search)
    if (params.get('status') !== requestedStatus) return
    params.delete('status')
    void navigate({ pathname: location.pathname, search: params.toString(), hash: location.hash }, {
      replace: true, state: { ...location.state, removedRequirementStatus: requestedStatus },
    })
  }, [active, location, navigate, requestedStatus])
  const removedStatus = location.state?.removedRequirementStatus
  const legacyNotice = active && !requestedStatus && isLegacyRequirementStatus(removedStatus)
    ? <Alert>{t('requirements.lifecycle.legacyFilter', { status: removedStatus })}</Alert> : null
  const priority = useAll ? TASK_PRIORITIES.find((p) => String(p) === searchParams.get('priority')) : undefined
  const titleQuery = searchParams.get('q') ?? ''
  const [sort, setSort] = useState(loadRequirementSort)
  const query = useAsync(async (signal) => (await listRequirements(signal, useAll ? 'all' : undefined, sort)).data, [cards.revision, sort, useAll])
  const [creating, setCreating] = useState(false)
  const [busy, setBusy] = useState(false)
  const labelIds = [...new Set((searchParams.get('label_ids') ?? '').split(',').filter(Boolean))]
  const mode = searchParams.get('label_match') === 'all' ? 'all' : 'any'
  const filtered = !!(status || priority || titleQuery.trim() || labelIds.length)
  const searchKey = JSON.stringify([sort, titleQuery.trim(), status, priority, labelIds, mode])
  const revision = useLabelRevision()
  const matches = useAsync(async signal => useAll && filtered
    ? { key: searchKey, rows: (await searchRequirements({ name: titleQuery, priority, status: status || undefined, labelIds, match: mode }, sort, signal)).data }
    : null, [useAll, filtered, searchKey, cards.revision, revision])
  const labels = useAsync(async signal => useAll ? labelCatalogue(signal) : null,
    [useAll, cards.revision, revision])
  const items = useMemo(() => {
    const search = titleQuery.trim().toLocaleLowerCase()
    return (query.data ?? []).filter((requirement) => {
      if (useAll && requirement.parent_id) return false
      if (!useAll && status && requirement.status !== status) return false
      if (!useAll && search && !requirement.title.toLocaleLowerCase().includes(search)) return false
      return true
    })
  }, [query.data, status, titleQuery, useAll])
  const matched = matches.status === 'success' && matches.data?.key === searchKey ? matches.data.rows : []
  const visible = filtered ? matched : items
  const allRows = query.data ?? []
  const matchIds = new Set(matched.map(row => row.id))
  const treeRows = filtered ? [...matched, ...allRows.filter(row => !matchIds.has(row.id))] : allRows


  function updateFilters(nextStatus: string, q = titleQuery) {
    const params = new URLSearchParams(searchParams)
    for (const key of ['status', 'q', 'priority', 'task']) params.delete(key)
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
      {creating ? <RequirementForm creating initial={{ title: '', description: '' }} onBusyChange={setBusy} onCancel={() => setCreating(false)} onSubmit={async (input) => {
        const result = await createRequirement(input)
        setCreating(false)
        cards.changed()
        if (result.result === 'committed') { flash.success(t('draftBusiness.committed')); return }
        cards.open({ id: result.id, title: result.title })
      }} /> : null}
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
      {labels.status === 'loading' ? <Spinner /> : null}
      {labels.error ? <Alert variant="error">{labels.error.summary}<Button onClick={() => void labels.reload()}>{t('common.retry')}</Button></Alert> : null}
      {labels.status === 'success' && <RequirementLabelFilter candidates={labels.data ?? []} ids={labelIds} mode={mode}
        onIds={ids => changeWorkbenchFilters({ label_ids: ids.join(',') })} onMode={value => changeWorkbenchFilters({ label_match: value })} />}
      <hr className="border-border" />
      <FilterRow label={t('requirements.filters.sort')}><Select aria-label={t('requirements.list.sort')} value={sort} onValueChange={(value) => {
        const next = requirementSortOptions.find((option) => option === value)
        if (next) { setSort(next); saveRequirementSort(next) }
      }} options={requirementSortOptions.map((value) => ({ value, label: t(`requirements.list.sort.${value}`) }))} /></FilterRow>
    </div></WorkbenchPanel> : null}
    {workbench.active ? legacyNotice : null}
    <RequirementWorkbenchTree rows={visible} all={treeRows} filtered={filtered} onOpen={workbench.openRequirement}
      actions={<Button variant="primary" size="sm" onClick={openCreate}><Plus aria-hidden className="size-3.5" />{t('requirements.new')}</Button>} />
    {workbench.active ? createModal : null}
    {query.error ? <Alert variant="error" title={t('common.loadFailed')}>{query.error.summary}<Button size="sm" onClick={() => void query.reload()}>{t('common.retry')}</Button></Alert> : null}
    {filtered && matches.error ? <Alert variant="error">{matches.error.summary}<Button onClick={() => void matches.reload()}>{t('common.retry')}</Button></Alert> : null}
    {(query.status === 'loading' && !query.data || filtered && matches.status === 'loading') ? <Spinner /> : null}
    {query.status === 'success' && (!filtered || (matches.status === 'success' && matches.data?.key === searchKey)) && visible.length === 0 ? <div className="p-5"><EmptyState
      title={t(filtered ? 'requirements.list.noMatches' : 'requirements.emptyTitle')}
      action={filtered ? <Button onClick={() => changeWorkbenchFilters({ q: '', status: '', priority: '', label_ids: '', label_match: '' })}>{t('requirements.list.clearFilters')}</Button> : undefined} /></div> : null}
  </div>

  return <div className="flex flex-col gap-5">
    {embedded ? <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold tracking-tight text-heading">{t('requirements.title')}</h2>
        <p className="text-xs text-muted-foreground">{t('requirements.list.description')}</p>
      </div>
      <Button variant="primary" className="text-sm font-medium" onClick={openCreate}><Plus aria-hidden className="size-4" />{t('requirements.new')}</Button>
    </div> : <PageHeader title={t('requirements.title')} description={t('requirements.list.description')} actions={
      <Button variant="primary" onClick={openCreate}><Plus aria-hidden className="size-4" />{t('requirements.new')}</Button>
    } />}
    {legacyNotice}
    <div role="group" aria-label={t('requirements.list.filters')} className="flex flex-wrap items-center gap-2">
      <Select aria-label={t('requirements.list.status')} className="min-w-0 flex-1 rounded-full border-border/75 bg-card/60 px-3 py-2 text-xs text-muted-foreground sm:w-auto sm:max-w-48 sm:flex-none" value={status} onValueChange={(value) => updateFilters(value)} options={[
        { value: '', label: t('requirements.list.allStatuses') },
        ...statuses.map((value) => ({ value, label: t(`requirements.status.${value}`) })),
      ]} />
      <label className="relative min-w-0 basis-full sm:ml-auto sm:w-60 sm:basis-auto">
        <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input type="search" className="rounded-full border-border/75 bg-card/60 py-2 pl-9 text-xs" aria-label={t('requirements.list.search')} placeholder={t('requirements.list.search')} value={titleQuery} onChange={(event) => updateFilters(status, event.target.value)} />
      </label>
    </div>
    {query.error ? <Alert variant="error" title={t('common.loadFailed')}>{query.error.summary}<div className="mt-2"><Button size="sm" onClick={() => void query.reload()}>{t('common.retry')}</Button></div></Alert> : null}
    {query.status === 'loading' && !query.data ? <Spinner /> : null}
    {query.data ? <>
      {items.length === 0 ? renderListHeader(null) : null}
      {items.length > 0 ? <RequirementList items={items} presentation="rows" sort={sort} renderHeader={renderListHeader} /> : <EmptyState
        title={t(query.data.length === 0 ? 'requirements.emptyTitle' : 'requirements.list.noMatches')}
        description={t(query.data.length === 0 ? 'requirements.emptyDescription' : 'requirements.list.noMatchesHint')}
        action={status || titleQuery ? <Button onClick={() => updateFilters('', '')}>{t('requirements.list.clearFilters')}</Button> : undefined}
      />}
    </> : null}
    {createModal}
  </div>
}
