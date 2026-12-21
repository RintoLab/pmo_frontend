import { useState } from 'react'
import { createDocumentCategory, deleteDocumentCategory, updateDocumentCategory } from '@/api/documents'
import { ApiError } from '@/api/errors'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Field, Select, TextInput } from '@/components/ui/field'
import { Modal } from '@/components/ui/modal'
import { useT } from '@/i18n/context'
import type { DocumentCategory } from '@/types/documentPolicy'

export function DocumentCategories({ categories, reload }: {
  categories: DocumentCategory[]
  reload: () => Promise<unknown>
}) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const [id, setId] = useState('')
  const [name, setName] = useState('')
  const [position, setPosition] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  function choose(value: string) {
    const match = categories.find(c => c.id === value)
    setId(value)
    setName(match?.name ?? '')
    setPosition(match?.position ?? 0)
    setError('')
  }
  async function submit(remove: boolean) {
    if (busy || (remove && (!id || !window.confirm(t('pub.delete', { name: categories.find(c => c.id === id)?.name ?? id }))))) return
    setBusy(true)
    setError('')
    try {
      const input = { name: name.trim(), position }
      if (remove) await deleteDocumentCategory(id)
      else if (id) await updateDocumentCategory(id, input)
      else await createDocumentCategory(input)
      await reload()
      choose('')
      setOpen(false)
    } catch (e) {
      setError(e instanceof ApiError ? e.summary : t('common.saveFailed'))
    } finally { setBusy(false) }
  }
  return <>
    <Button variant="secondary" onClick={() => { choose(''); setOpen(true) }}>{t('pub.manage')}</Button>
    <Modal title={t('pub.manage')} open={open} onClose={() => !busy && setOpen(false)}>
      <form className="space-y-4" onSubmit={e => { e.preventDefault(); void submit(false) }}>
        <Select aria-label={t('pub.category')} disabled={busy} value={id} onValueChange={choose}
          options={[{ value: '', label: t('common.create') }, ...categories.map(c => ({ value: c.id, label: c.name }))]} />
        <Field label={t('docs.library.name')}><TextInput required disabled={busy} value={name} onChange={e => setName(e.target.value)} /></Field>
        <Field label={t('pub.position')}><TextInput type="number" min={0} required disabled={busy} value={position} onChange={e => setPosition(Number(e.target.value))} /></Field>
        {error && <Alert variant="error">{error}</Alert>}
        <div className="flex gap-2">
          <Button type="submit" loading={busy} disabled={!name.trim()}>{t(id ? 'common.save' : 'common.create')}</Button>
          {id && <Button type="button" disabled={busy} onClick={() => void submit(true)}>{t('common.delete')}</Button>}
        </div>
      </form>
    </Modal>
  </>
}
