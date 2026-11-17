import { useState } from 'react'
import { ApiError } from '@/api/errors'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Field, TextArea, TextInput } from '@/components/ui/field'
import { useI18n } from '@/i18n/context'
import type { WorksetInput } from '@/types/worksets'

export function WorksetForm({ initial, onSubmit, onCancel, onBusyChange }: {
  initial: WorksetInput
  onSubmit: (input: WorksetInput) => Promise<void>
  onCancel: () => void
  onBusyChange: (busy: boolean) => void
}) {
  const { t } = useI18n()
  const [form, setForm] = useState({ title: initial.title, description: initial.description })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  return <form className="flex flex-col gap-4" onSubmit={async (event) => {
    event.preventDefault()
    if (busy || !form.title.trim()) return
    setBusy(true)
    onBusyChange(true)
    setError('')
    try { await onSubmit({ ...form, title: form.title.trim() }) }
    catch (err) { setError(err instanceof ApiError ? err.summary : t('common.saveFailed')) }
    finally { setBusy(false); onBusyChange(false) }
  }}>
    {error ? <Alert variant="error">{error}</Alert> : null}
    <fieldset disabled={busy} className="flex min-w-0 flex-col gap-4">
      <Field label={t('worksets.name')}><TextInput value={form.title} maxLength={255} required autoFocus onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
      <Field label={t('worksets.description')}><TextArea aria-label={t('worksets.description')} value={form.description} rows={5} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
    </fieldset>
    <div className="flex justify-end gap-2">
      <Button disabled={busy} onClick={onCancel}>{t('common.cancel')}</Button>
      <Button type="submit" variant="primary" loading={busy} disabled={!form.title.trim()}>{t('common.save')}</Button>
    </div>
  </form>
}
