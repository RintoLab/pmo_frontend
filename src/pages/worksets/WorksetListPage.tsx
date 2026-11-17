import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Layers, Plus } from 'lucide-react'
import { createWorkset, listWorksets } from '@/api/worksets'
import { PageHeader } from '@/components/PageHeader'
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
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const statusParam = params.get('status')
  const status = statusParam === 'completed' || statusParam === 'all' ? statusParam : 'open'
  const q = params.get('q') ?? ''
  const archived = params.get('archived') === 'true'
  const query = useAsync(async (signal) => (await listWorksets({ status: status === 'all' ? undefined : status, q, archived }, signal)).data, [status, q, archived])
  const [creating, setCreating] = useState(false)
  const [busy, setBusy] = useState(false)

  function filter(key: string, value: string) {
    setParams((current) => {
      const next = new URLSearchParams(current)
      if (value) next.set(key, value); else next.delete(key)
      return next
    }, { replace: true })
  }

  return <div className="flex flex-col gap-5">
    <PageHeader title={t('worksets.title')} description={t('worksets.subtitle')} actions={
      <Button variant="primary" onClick={() => setCreating(true)}><Plus className="size-4" />{t('worksets.new')}</Button>
    } />
    <div className="flex flex-wrap gap-3 rounded-xl border border-border bg-muted/30 p-3">
      <Select className="sm:w-48" aria-label={t('worksets.status')} value={status} onValueChange={(value) => filter('status', value === 'open' ? '' : value)} options={[{ value: 'open', label: t('worksets.status.open') }, { value: 'completed', label: t('worksets.status.completed') }, { value: 'all', label: t('worksets.allStatuses') }]} />
      <Input className="min-w-48 flex-1" type="search" aria-label={t('worksets.search')} placeholder={t('worksets.search')} value={q} onChange={(e) => filter('q', e.target.value)} />
      <Select className="sm:w-40" aria-label={t('worksets.scope')} value={archived ? 'archived' : 'active'} onValueChange={(value) => filter('archived', value === 'archived' ? 'true' : '')} options={[{ value: 'active', label: t('worksets.active') }, { value: 'archived', label: t('worksets.archived') }]} />
    </div>
    {query.error ? <Alert variant="error">{query.error.summary}<Button size="sm" onClick={() => void query.reload()}>{t('common.retry')}</Button></Alert> : null}
    {query.status === 'loading' ? <Spinner /> : null}
    {query.status === 'success' && query.data.length === 0 ? <p className="rounded-xl border border-dashed border-border p-12 text-center text-muted-foreground">{t('worksets.empty')}</p> : null}
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {(query.data ?? []).map((workset) => <Link key={workset.id} to={`/worksets/${workset.id}`} className="flex flex-col gap-3 rounded-xl border border-border bg-card p-5 text-inherit no-underline transition-colors hover:border-primary/50 hover:no-underline">
        <div className="flex items-center gap-2 text-sm text-muted-foreground"><Layers className="size-4" /><Badge variant={workset.status === 'completed' ? 'success' : 'accent'}>{t(`worksets.status.${workset.status}`)}</Badge>{workset.archived_at ? <span className="ml-auto">{t('worksets.archived')}</span> : null}</div>
        <h2 className="break-words text-lg font-semibold">{workset.title}</h2>
        <p className="line-clamp-3 whitespace-pre-wrap text-sm text-muted-foreground">{workset.description || t('worksets.noDescription')}</p>
        <div className="mt-auto flex justify-between gap-2 text-xs text-muted-foreground"><span>{t('worksets.documentCount', { n: workset.document_count })}</span><time dateTime={workset.updated_at}>{new Date(workset.updated_at).toLocaleString(locale)}</time></div>
      </Link>)}
    </div>
    <Modal open={creating} title={t('worksets.new')} onClose={() => { if (!busy) setCreating(false) }}>
      {creating ? <WorksetForm initial={{ title: '', description: '' }} onBusyChange={setBusy} onCancel={() => setCreating(false)} onSubmit={async (input) => {
        const { data } = await createWorkset(input)
        navigate(`/worksets/${data.id}`)
      }} /> : null}
    </Modal>
  </div>
}
