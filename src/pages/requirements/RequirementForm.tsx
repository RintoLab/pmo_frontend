import { useState } from 'react'
import { ApiError } from '@/api/errors'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Field, TextArea, TextInput } from '@/components/ui/field'
import { useI18n } from '@/i18n/context'
import type { RequirementInput } from '@/types/requirements'

export function RequirementForm({ initial, creating = false, onSubmit, onCancel, onBusyChange }: {
  initial: RequirementInput
  creating?: boolean
  onSubmit: (input: RequirementInput) => Promise<void>
  onCancel: () => void
  onBusyChange?: (busy: boolean) => void
}) {
  const { t } = useI18n()
  const [form, setForm] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (busy || !form.title.trim()) return
    setBusy(true)
    onBusyChange?.(true)
    setError(null)
    try {
      await onSubmit({ title: form.title.trim(), description: form.description })
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError({ status: 0, code: 'unknown', message: t('common.saveFailed') }))
    } finally {
      setBusy(false)
      onBusyChange?.(false)
    }
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={submit}>
      {error ? <Alert variant="error">{error.summary}</Alert> : null}
      <Field label={t('requirements.form.title')} error={error?.fieldErrors.title}>
        <TextInput
          value={form.title}
          onChange={(event) => setForm({ ...form, title: event.target.value })}
          placeholder={t('requirements.form.titlePlaceholder')}
          maxLength={255}
          required
          autoFocus
          disabled={busy}
        />
      </Field>
      <Field label={t('requirements.form.description')} hint={t('requirements.form.descriptionHint')} error={error?.fieldErrors.description}>
        <TextArea
          value={form.description}
          onChange={(event) => setForm({ ...form, description: event.target.value })}
          placeholder={t('requirements.form.descriptionPlaceholder')}
          rows={10}
          disabled={busy}
        />
      </Field>
      <div className="flex justify-end gap-2">
        <Button type="button" onClick={onCancel} disabled={busy}>{t('common.cancel')}</Button>
        <Button type="submit" variant="primary" loading={busy} disabled={!form.title.trim()}>
          {t(creating ? 'common.create' : 'common.save')}
        </Button>
      </div>
    </form>
  )
}
