import { useLayoutEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { WorkbenchLocation } from '@/components/layout/WorkbenchNavigation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useT } from '@/i18n/context'
import { buildCaseReturnState } from '@/lib/cases/returnLocation'
import { LibraryPanel } from '../knowledge/LibraryPanel'
import { CaseForm } from './CaseForm'
import { CaseCard, More, panel, selectClass } from './CaseViews'
import { CASE_LIST_MAX_LABELS, useCaseList } from './useCaseList'

export function CasesPage() {
  const t = useT()
  const navigate = useNavigate()
  const { pathname, search, state } = useLocation()
  const title = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => { if (state?.deleted) title.current?.focus() }, [state])
  const list = useCaseList()
  const { filters, labels } = list
  const [registering, setRegistering] = useState(false)
  return <div className="mx-auto max-w-4xl space-y-4">
    <LibraryPanel />
    <WorkbenchLocation current={t('cases.case')} />
    <header className="flex flex-wrap items-center justify-between gap-2">
      <h1 ref={title} tabIndex={-1}>{t('cases.case')}</h1>
      <Button variant="primary" onClick={() => setRegistering(true)}>{t('cases.register')}</Button>
    </header>
    {state?.deleted && <p role="status">{t('cases.deleted')}</p>}
    <section className={panel}>
      <div className="flex flex-wrap items-center gap-2">
        <form role="search" key={search} className="flex min-w-0 flex-1 basis-56 gap-2" onSubmit={event => {
          event.preventDefault()
          list.setQuery(String(new FormData(event.currentTarget).get('q') ?? ''))
        }}>
          <Input type="search" name="q" defaultValue={filters.q} aria-label={t('cases.search')} placeholder={t('cases.search')} />
          <Button type="submit">{t('cases.apply')}</Button>
        </form>
        <select aria-label={t('cases.filter')} className={selectClass} value={String(filters.pendingDelete)}
          onChange={e => list.setPendingDelete(e.target.value === 'undefined' ? undefined : e.target.value === 'true')}>
          <option value="undefined">{t('cases.all')}</option>
          <option value="true">{t('cases.pending_delete')}</option>
          <option value="false">{t('cases.normal')}</option>
        </select>
        {list.hasActiveFilters && <Button onClick={list.clearFilters}>{t('cases.clear')}</Button>}
      </div>
      <details>
        <summary className="cursor-pointer select-none">{t('labels.title')} · {filters.labelIds.length}/{CASE_LIST_MAX_LABELS}
          {filters.labelIds.length > 0 && ` · ${t(filters.labelMatch === 'all' ? 'cases.every' : 'cases.any')}`}
        </summary>
        {!labels && <p role="status">{t('common.loading')}</p>}
        {labels?.length === 0 && <p>{t('cases.none')}</p>}
        <div className="mt-2 flex max-h-56 flex-wrap items-center gap-3 overflow-auto">
          <select className={selectClass} disabled={!filters.labelIds.length} aria-label={t('cases.match')} value={filters.labelMatch}
            onChange={e => list.setLabelMatch(e.target.value === 'any' ? 'any' : 'all')}>
            <option value="all">{t('cases.every')}</option><option value="any">{t('cases.any')}</option>
          </select>
          {labels?.map(label => {
            const checked = filters.labelIds.includes(label.id)
            return <label key={label.id} className="flex items-center gap-1">
              <input type="checkbox" checked={checked} disabled={!checked && filters.labelIds.length >= CASE_LIST_MAX_LABELS}
                onChange={() => list.setLabelIds(checked ? filters.labelIds.filter(id => id !== label.id) : [...filters.labelIds, label.id])} />
              {label.name}: {label.value}
            </label>
          })}
        </div>
      </details>
    </section>
    {list.queryValidationError ? <p role="alert">{t('cases.queryLimit')}</p> : list.status === 'loading' ? <p role="status">{t('common.loading')}</p> :
      list.status === 'error' ? <p role="alert">{list.error?.summary} <Button onClick={list.reload}>{t('common.retry')}</Button></p> :
      list.status === 'empty' ? <p role="status">{t(list.hasActiveFilters ? 'cases.noResults' : 'cases.empty')}</p> : <>
        {list.items.map(item => <CaseCard key={item.id} item={item} returnState={buildCaseReturnState(pathname, search, t('cases.case'))} />)}
        <More page={list} onMore={list.loadMore} />
      </>}
    {registering && <CaseForm initial={null} onClose={() => setRegistering(false)} onSaved={id => navigate(`/cases/${id}`)} />}
  </div>
}
