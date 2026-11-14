import { useState, type ReactNode } from 'react'
import { ApiError } from '@/api/errors'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Field, TextArea, TextInput } from '@/components/ui/field'
import { useI18n } from '@/i18n/context'
import type { ReviewInput } from '@/types/reviews'

export function ReviewForm({ initial, children, disabled, onSubmit, onCancel, onBusyChange }: {
  initial: ReviewInput
  children?: ReactNode
  disabled?: boolean
  onSubmit: (input: ReviewInput) => Promise<void>
  onCancel: () => void
  onBusyChange: (busy: boolean) => void
}) {
  const { t } = useI18n()
  const [form, setForm] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  return <form className="flex flex-col gap-4" onSubmit={async (event) => {
    event.preventDefault()
    if (busy || disabled || !form.title.trim()) return
    setBusy(true)
    onBusyChange(true)
    setError('')
    try { await onSubmit({ ...form, title: form.title.trim() }) }
    catch (err) { setError(err instanceof ApiError ? err.summary : t('common.saveFailed')) }
    finally { setBusy(false); onBusyChange(false) }
  }}>
    {error ? <Alert variant="error">{error}</Alert> : null}
    <fieldset disabled={busy} className="flex min-w-0 flex-col gap-4">
      {children}
      <Field label={t('reviews.name')}><TextInput value={form.title} maxLength={255} required autoFocus onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
      <Field label={t('reviews.description')}><TextArea value={form.description} rows={5} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
    </fieldset>
    <div className="flex justify-end gap-2">
      <Button disabled={busy} onClick={onCancel}>{t('common.cancel')}</Button>
      <Button type="submit" variant="primary" loading={busy} disabled={disabled || !form.title.trim()}>{t('common.save')}</Button>
    </div>
  </form>
}
