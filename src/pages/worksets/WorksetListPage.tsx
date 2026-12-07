import { useContext, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Layers, Plus } from 'lucide-react'
import { createWorkset, listWorksets } from '@/api/worksets'
import { WorkbenchContext } from '@/components/layout/WorkbenchContext'
import { WorkbenchPanel } from '@/components/layout/WorkbenchNavigation'
import { workbenchListState } from '@/components/layout/workbenchListReturn'
import { MarkdownSummary } from '@/components/docs/MarkdownContent'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Modal } from '@/components/ui/modal'
import { Spinner } from '@/components/ui/spinner'
import { useAsync } from '@/hooks/useAsync'
import { useI18n } from '@/i18n/context'
import { WorksetForm } from './WorksetForm'

export function WorksetListPage() {
  const { t, locale } = useI18n()
  const workbench = useContext(WorkbenchContext)
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const listState = workbenchListState(useLocation())
  const statusParam = params.get('status')
  const status = statusParam === 'completed' || statusParam === 'all' ? statusParam : 'open'
  const q = params.get('q') ?? ''
  const archived = params.get('archived') === 'true'
  const query = useAsync(async (signal) => (await listWorksets({ status: status === 'all' ? undefined : status, q, archived }, signal)).data, [status, q, archived])
  const [creating, setCreating] = useState(false)
  const [busy, setBusy] = useState(false)
  const [focusRequest, setFocusRequest] = useState(0)
  const search = useRef<HTMLInputElement>(null)
  const showPanel = workbench?.showPanel
  const createButton = useRef<HTMLButtonElement>(null)
  const resultCount = query.status === 'success' ? t('worksets.results', { n: query.data.length }) : null

  useEffect(() => {
    function focusSearch(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || !(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey || event.key.toLowerCase() !== 'k') return
      if (document.querySelector('[data-slot="dialog-content"][data-state="open"], [role="menu"][data-state="open"]')) return
      event.preventDefault()
      showPanel?.()
      setFocusRequest((request) => request + 1)
    }
    window.addEventListener('keydown', focusSearch)
    return () => window.removeEventListener('keydown', focusSearch)
  }, [showPanel])

  // After the shell opens the panel (and focuses the drawer on narrow screens).
  useEffect(() => {
    if (focusRequest) search.current?.focus()
  }, [focusRequest])

  function filter(key: string, value: string) {
    setParams((current) => {
      const next = new URLSearchParams(current)
      if (value) next.set(key, value); else next.delete(key)
      return next
    }, { replace: true })
  }

  const statusOptions = [
    { value: 'open', label: t('worksets.status.open') },
    { value: 'completed', label: t('worksets.status.completed') },
    { value: 'all', label: t('worksets.allStatuses') },
  ]
  const scopeOptions = [
    { value: 'active', label: t('worksets.active') },
    { value: 'archived', label: t('worksets.archived') },
  ]
  const scope = archived ? 'archived' : 'active'
  const controlClass = 'min-w-0 min-h-8 max-[640px]:min-h-11'
  const filters = <div className="workset-context grid grid-cols-[4.5em_minmax(0,1fr)] items-center gap-x-2 gap-y-2 p-3 text-xs">
    <label htmlFor="workset-keyword">{t('worksets.keyword')}</label>
    <Input id="workset-keyword" ref={search} className={controlClass} type="search" placeholder={t('worksets.search')}
      aria-keyshortcuts="Control+K Meta+K" value={q} onChange={(e) => filter('q', e.target.value)} />
    <span aria-hidden>{t('worksets.status')}</span>
    <Select className={controlClass} aria-label={`${t('worksets.status')}: ${statusOptions.find((option) => option.value === status)?.label}`}
      value={status} options={statusOptions} onValueChange={(value) => filter('status', value === 'open' ? '' : value)} />
    <span aria-hidden>{t('worksets.scope')}</span>
    <Select className={controlClass} aria-label={`${t('worksets.scope')}: ${t(archived ? 'worksets.archived' : 'worksets.active')}`}
      value={scope} options={scopeOptions} onValueChange={(value) => filter('archived', value === 'archived' ? 'true' : '')} />
  </div>

  return <div className="workset-workbench">
    <WorkbenchPanel>{filters}</WorkbenchPanel>
    <header className="flex min-h-[56px] flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-border px-2.5 py-2 min-[641px]:px-4">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <h1 className="font-sans text-lg font-semibold">{t('worksets.title')}</h1>
        <span role="status" className="text-xs text-muted-foreground">{resultCount}</span>
      </div>
      <Button ref={createButton} variant="primary" className="max-[640px]:size-11" aria-label={t('worksets.new')} title={t('worksets.new')} onClick={() => setCreating(true)}>
        <Plus aria-hidden className="size-3.5" /><span className="hidden min-[641px]:inline">{t('worksets.new')}</span>
      </Button>
    </header>
    {query.error ? <Alert className="m-3" variant="error">{query.error.summary}<Button size="sm" onClick={() => void query.reload()}>{t('common.retry')}</Button></Alert> : null}
    {query.status === 'loading' ? <div className="p-4"><Spinner /></div> : null}
    {query.status === 'success' && query.data.length === 0 ? <p className="p-4 text-muted-foreground">{t('worksets.empty')}</p> : null}
    {!!query.data?.length && <table className="w-full table-fixed text-left" aria-label={t('worksets.title')}>
      <thead className="border-b border-border bg-muted text-[11px] text-muted-foreground">
        <tr>
          <th scope="col" className="h-[30px] w-[90px] pl-2.5 font-medium min-[641px]:w-[106px] min-[641px]:pl-4">{t('worksets.column.status')}</th>
          <th scope="col" className="px-1.5 font-medium">{t('worksets.name')}</th>
          <th scope="col" className="hidden w-[110px] px-2 font-medium min-[641px]:table-cell">{t('nav.documents')}</th>
          <th scope="col" className="hidden w-[140px] px-2 font-medium min-[641px]:table-cell min-[901px]:w-[170px]">{t('worksets.updated')}</th>
        </tr>
      </thead>
      <tbody>
        {query.data.map((workset) => <tr key={workset.id} className="workset-row relative h-[46px] border-b border-border hover:bg-muted focus-within:bg-primary-soft max-[640px]:h-[54px]">
          <td className="py-1 pl-2.5 min-[641px]:pl-4">
            <Badge className="max-w-full gap-1 text-[10px]" variant={workset.status === 'completed' ? 'muted' : 'success'}>
              <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-current" />{t(`worksets.status.${workset.status}`)}
            </Badge>
            {workset.archived_at && <div className="mt-0.5 text-[10px] text-muted-foreground">{t('worksets.archived')}</div>}
          </td>
          <td className="px-1.5 py-1 pr-2">
            <div className="flex min-w-0 items-center gap-2">
              <Layers aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
              <div className="min-w-0">
                <Link className="block truncate font-semibold text-heading no-underline after:absolute after:inset-0" to={`/draft-books/${workset.id}`} state={listState} title={workset.title}>{workset.title}</Link>
                <p className="truncate text-[11px] text-muted-foreground" title={workset.description}>{workset.description ? <MarkdownSummary text={workset.description} /> : t('worksets.noDescription')}</p>
              </div>
            </div>
          </td>
          <td className="hidden px-2 font-mono text-[11px] text-muted-foreground min-[641px]:table-cell">{t('worksets.documentCount', { n: workset.document_count })}</td>
          <td className="hidden px-2 font-mono text-[11px] text-muted-foreground min-[641px]:table-cell"><time className="block truncate" dateTime={workset.updated_at} title={new Date(workset.updated_at).toLocaleString(locale)}>{new Date(workset.updated_at).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' })}</time></td>
        </tr>)}
      </tbody>
    </table>}
    <Modal open={creating} title={t('worksets.new')} headerClassName="mb-1 border-b border-border pb-3" onClose={() => { if (!busy) setCreating(false) }} onCloseAutoFocus={(event) => {
      if (!createButton.current?.isConnected) return
      event.preventDefault()
      createButton.current.focus()
    }}>
      {creating ? <WorksetForm initial={{ title: '', description: '' }} onBusyChange={setBusy} onCancel={() => setCreating(false)} onSubmit={async (input) => {
        const { data } = await createWorkset(input)
        navigate(`/draft-books/${data.id}`, { state: listState })
      }} /> : null}
    </Modal>
  </div>
}
