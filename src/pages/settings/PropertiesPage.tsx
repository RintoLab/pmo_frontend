import { CircleCheck, Plus, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { getProperty, listProperties, type PropertyKey } from '@/api/properties'
import { PageHeader } from '@/components/PageHeader'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Modal } from '@/components/ui/modal'
import { Spinner } from '@/components/ui/spinner'
import { useAsync } from '@/hooks/useAsync'
import { labelsChanged } from '@/hooks/useLabelRevision'
import { useT } from '@/i18n/context'
import { PropertyEditorForm } from './PropertyEditorForm'

export function PropertiesPage() {
  const t = useT()
  const list = useAsync(listProperties)
  const [editing, setEditing] = useState<string | null>(null)
  const [saved, setSaved] = useState('')
  const trigger = useRef<HTMLButtonElement | null>(null)

  function open(id: string, button: HTMLButtonElement) {
    trigger.current = button
    setSaved('')
    setEditing(id)
  }

  function finish(key?: PropertyKey) {
    if (key) {
      list.updateData(rows => [...rows.filter(row => row.id !== key.id), key].sort((a, b) => a.name.localeCompare(b.name)))
      setSaved(key.name)
      labelsChanged()
    }
    setEditing(null)
  }

  return <section className="min-w-0 space-y-5 text-[13px]">
    <PageHeader title={t('properties.title')} description={t('properties.desc')} actions={
      <Button variant="primary" disabled={list.status !== 'success'} onClick={e => open('new', e.currentTarget)}>
        <Plus aria-hidden="true" />{t('properties.create')}
      </Button>
    } />
    {saved && (
      <div className="flex items-center gap-2 rounded-md border border-success/25 bg-success-soft px-3 py-2 text-success">
        <CircleCheck aria-hidden="true" className="size-4 shrink-0" />
        <p role="status" className="min-w-0 flex-1 [overflow-wrap:anywhere]">
          {t('properties.saved')} <span className="uppercase">{saved}</span>
        </p>
        <Button variant="ghost" size="icon" aria-label={t('common.close')} onClick={() => setSaved('')}>
          <X aria-hidden="true" />
        </Button>
      </div>
    )}
    {list.status === 'loading' && <Spinner />}
    {list.error && <LoadError message={list.error.summary} retry={list.reload} />}
    {list.data?.length === 0 && <EmptyState title={t('properties.empty')} description={t('properties.emptyDesc')} />}
    {!!list.data?.length && (
      <ul className="divide-y divide-border rounded-md border border-border bg-card">
        {list.data.map(row => (
          <li key={row.id}>
            <article className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-2 px-4 py-3.5">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <h2 className="font-sans text-sm font-semibold uppercase [overflow-wrap:anywhere]">{row.name}</h2>
                <Badge variant="muted" className="whitespace-normal">{t('properties.type')}</Badge>
              </div>
              <Button size="sm" className="sm:row-span-2" onClick={e => open(row.id, e.currentTarget)}>
                {t('common.edit')}
              </Button>
              {row.options.length > 0 && (
                <ol className="col-span-2 flex flex-wrap gap-1.5 sm:col-span-1">
                  {row.options.map(option => (
                    <li key={option.id} className="rounded border border-border bg-muted px-2 py-0.5 text-xs uppercase [overflow-wrap:anywhere]">
                      {option.value}
                    </li>
                  ))}
                </ol>
              )}
            </article>
          </li>
        ))}
      </ul>
    )}
    {editing && <Editor key={editing} id={editing} finish={finish} restore={() => trigger.current?.focus()} />}
  </section>
}

function LoadError({ message, retry }: { message: string; retry: () => void }) {
  const t = useT()
  return <Alert variant="error" title={t('common.loadFailed')} className="[overflow-wrap:anywhere]">
    {message}
    <div className="mt-2">
      <Button size="sm" onClick={retry}>{t('common.retry')}</Button>
    </div>
  </Alert>
}

function Editor({ id, finish, restore }: {
  id: string; finish: (key?: PropertyKey) => void; restore: () => void
}) {
  const t = useT()
  const query = useAsync(signal => id === 'new' ? Promise.resolve(null) : getProperty(id, signal), [id])
  if (query.status === 'success') return <PropertyEditorForm base={query.data} finish={finish} restore={restore} />
  return <Modal open title={t(id === 'new' ? 'properties.create' : 'properties.edit')} onClose={() => finish()}
    onCloseAutoFocus={event => { event.preventDefault(); restore() }}
    footer={<Button onClick={() => finish()}>{t('common.close')}</Button>}>
    {query.error ? <LoadError message={query.error.summary} retry={query.reload} /> : <Spinner />}
  </Modal>
}
