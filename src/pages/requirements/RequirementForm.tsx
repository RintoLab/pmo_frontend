import { useState } from 'react'
import { ApiError } from '@/api/errors'
import { normalizedRequirementDescription } from '@/api/requirementBody'
import { writeProblem } from '@/lib/businessRevision'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Field, Select, TextArea, TextInput } from '@/components/ui/field'
import { MarkdownContent } from '@/components/docs/MarkdownContent'
import { TASK_PRIORITIES, type TaskPriority } from '@/types/tasks'
import { formatPriority } from '@/components/board/format'
import { useI18n } from '@/i18n/context'
import type { RequirementInput } from '@/types/requirements'

export function RequirementForm({ initial, creating = false, submitDisabled = false, onSubmit, onCancel, onBusyChange }: {
  initial: RequirementInput
  creating?: boolean
  submitDisabled?: boolean
  onSubmit: (input: RequirementInput) => Promise<void>
  onCancel: () => void
  onBusyChange?: (busy: boolean) => void
}) {
  const { t } = useI18n()
  const [form, setForm] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const [unknown, setUnknown] = useState(false)
  const [preview, setPreview] = useState<string>()

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (busy || unknown || submitDisabled || preview !== undefined || !form.title.trim()) return
    setBusy(true)
    onBusyChange?.(true)
    setError(null)
    try {
      await onSubmit({ title: form.title.trim(), description: form.description, priority: form.priority ?? 3 })
    } catch (err) {
      const normalized = normalizedRequirementDescription(err)
      if (normalized !== undefined) setPreview(normalized)
      else if (writeProblem(err) === 'unknown') setUnknown(true)
      else setError(err instanceof ApiError ? err : new ApiError({ status: 0, code: 'unknown', message: t('common.saveFailed') }))
    } finally {
      setBusy(false)
      onBusyChange?.(false)
    }
  }

  return <>
    <form className="flex flex-col gap-4" onSubmit={submit}>
      {unknown ? <Alert>{t('draftBusiness.unknown')}</Alert> : error ? <Alert variant="error">{error.summary}</Alert> : null}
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
      <Field label={t('task.priority')} hint={t('requirements.priorityHint')} error={error?.fieldErrors.priority}>
        <Select value={String(form.priority ?? 3)} disabled={busy}
          onValueChange={(value) => setForm({ ...form, priority: Number(value) as TaskPriority })}
          options={TASK_PRIORITIES.map((priority) => ({ value: String(priority), label: `${formatPriority(priority)} · ${t(`task.priority.${priority}`)}` }))} />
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
      {form.description.trim() ? <details className="rounded-lg border border-border p-3">
        <summary className="cursor-pointer text-sm font-medium text-heading">{t('requirements.form.preview')}</summary>
        <MarkdownContent text={form.description} className="mt-3 max-h-80 overflow-auto" />
      </details> : null}
      <div className="flex justify-end gap-2">
        <Button type="button" onClick={onCancel} disabled={busy}>{t('common.cancel')}</Button>
        <Button type="submit" variant="primary" loading={busy} disabled={submitDisabled || unknown || !form.title.trim()}>
          {t(creating ? 'common.create' : 'common.save')}
        </Button>
      </div>
    </form>
    {preview !== undefined && <ConfirmDialog open danger={false} title={t('draftBusiness.normalization')}
      confirmLabel={t('draftBusiness.useNormalized')} onCancel={() => setPreview(undefined)} onConfirm={() => {
        setForm(previous => ({ ...previous, description: preview }))
        setPreview(undefined)
      }}>
      <span className="block max-h-60 overflow-auto whitespace-pre-wrap wrap-anywhere font-mono">{preview}</span>
    </ConfirmDialog>}
  </>
}
