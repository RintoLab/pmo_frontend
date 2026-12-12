import { useRef, useState } from 'react'
import { getProperty, listProperties, type PropertyKey } from '@/api/properties'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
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

  return <section className="mx-auto w-full max-w-3xl space-y-4 p-4">
    <header className="flex items-center justify-between">
      <h1 className="text-xl font-semibold">{t('properties.title')}</h1>
      <Button disabled={list.status !== 'success'} onClick={e => open('new', e.currentTarget)}>{t('properties.create')}</Button>
    </header>
    {saved && <p role="status">{t('properties.saved')} <span className="uppercase [overflow-wrap:anywhere]">{saved}</span></p>}
    {list.status === 'loading' && <p role="status">{t('common.loading')}</p>}
    {list.error && <Alert variant="error">{list.error.summary} <Button onClick={list.reload}>{t('common.retry')}</Button></Alert>}
    {list.data?.length === 0 && <p>{t('properties.empty')}</p>}
    {list.data?.map(row => <article key={row.id} className="rounded border border-border p-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold uppercase [overflow-wrap:anywhere]">{row.name}</h2>
        <Button onClick={e => open(row.id, e.currentTarget)}>{t('common.edit')}</Button>
      </div>
      <p className="text-sm text-muted-foreground">{t('properties.type')}</p>
      <ol className="flex flex-wrap gap-2">{row.options.map(option =>
        <li key={option.id} className="rounded bg-muted px-2 uppercase [overflow-wrap:anywhere]">{option.value}</li>)}</ol>
    </article>)}
    {editing && <Editor key={editing} id={editing} finish={finish} restore={() => trigger.current?.focus()} />}
  </section>
}

function Editor({ id, finish, restore }: {
  id: string; finish: (key?: PropertyKey) => void; restore: () => void
}) {
  const t = useT()
  const query = useAsync(signal => id === 'new' ? Promise.resolve(null) : getProperty(id, signal), [id])
  if (query.status === 'success') return <PropertyEditorForm base={query.data} finish={finish} restore={restore} />
  return <Modal open title={t(id === 'new' ? 'properties.create' : 'properties.edit')} onClose={() => finish()}
    onCloseAutoFocus={event => { event.preventDefault(); restore() }}>
    {query.error ? <Alert variant="error">{query.error.summary} <Button onClick={query.reload}>{t('common.retry')}</Button></Alert>
      : <p role="status">{t('common.loading')}</p>}
  </Modal>
}
