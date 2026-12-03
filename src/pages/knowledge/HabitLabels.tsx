import { useEffect, useRef, useState } from 'react'
import { Tag } from 'lucide-react'
import { ApiError } from '@/api/errors'
import { bindHabitLabel, listHabitLabels, listLabels, unbindHabitLabel, type HabitLabel } from '@/api/knowledge'
import { Button } from '@/components/ui/button'
import { Field, Select, TextInput } from '@/components/ui/field'
import { useAsync } from '@/hooks/useAsync'
import { useT } from '@/i18n/context'
import { KnowledgeError, KnowledgeLoading, RecordSection } from './KnowledgeUI'

function labelOption({ id, name, value }: HabitLabel) {
  return { value: id, label: `${name}=${value}` }
}

export function HabitLabelFilter({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const t = useT()
  const catalogue = useAsync(listLabels)
  return <>
    <Field label={t('knowledge.labels.filter')}>
      <Select aria-label={t('knowledge.labels.filter')} value={value} placeholder={value} onValueChange={onChange}
        options={[{ value: '', label: t('knowledge.all') }, ...(catalogue.data ?? []).map(labelOption)]} />
    </Field>
    {catalogue.status === 'error' && <KnowledgeError error={catalogue.error} retry={catalogue.reload} />}
  </>
}

export function HabitLabels({ habitId }: { habitId: string }) {
  const t = useT()
  const query = useAsync(async signal => {
    const [bound, catalogue] = await Promise.all([listHabitLabels(habitId, signal), listLabels(signal)])
    const boundIds = new Set(bound.map(label => label.id))
    return { bound, options: catalogue.filter(label => !boundIds.has(label.id)).map(labelOption) }
  }, [habitId])
  const [selection, setSelection] = useState('')
  const [name, setName] = useState('')
  const [value, setValue] = useState('')
  const [error, setError] = useState<ApiError | null>(null)
  const [busy, setBusy] = useState(false)
  const pending = useRef<AbortController | null>(null)
  useEffect(() => () => pending.current?.abort(), [])

  async function mutate(run: (signal: AbortSignal) => Promise<unknown>, onSaved?: () => void) {
    if (pending.current || query.status !== 'success') return
    const controller = new AbortController()
    pending.current = controller
    setBusy(true)
    setError(null)
    try {
      await run(controller.signal)
      if (!controller.signal.aborted) onSaved?.()
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof ApiError ? cause : new ApiError({
        status: 0, code: 'unknown', message: t('common.unknownError'),
      }))
    } finally {
      // Reconcile even after an ambiguous response or a label cleaned before binding by ID.
      if (!controller.signal.aborted) await query.reload()
      pending.current = null
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  const selected = query.data?.options.some(option => option.value === selection) ? selection : ''
  return <RecordSection title={t('knowledge.labels')} icon={<Tag aria-hidden />}>
    {error && <KnowledgeError error={error} />}
    {query.status === 'error' && <KnowledgeError error={query.error} retry={query.reload} />}
    {query.status === 'loading' && <KnowledgeLoading />}
    {query.status === 'success' && <>
      {query.data.bound.length ? <ul className="space-y-1">
        {query.data.bound.map(label => <li key={label.id} className="flex flex-wrap items-center gap-2">
          <span>{labelOption(label).label}</span>
          <Button size="sm" disabled={busy} aria-label={`${t('knowledge.labels.unbind')}: ${labelOption(label).label}`}
            onClick={() => void mutate(signal => unbindHabitLabel(habitId, label.id, signal))}>{t('knowledge.labels.unbind')}</Button>
        </li>)}
      </ul> : <p>{t('knowledge.labels.empty')}</p>}
      {query.data.options.length > 0 && <div className="flex flex-wrap items-end gap-2">
        <Field label={t('knowledge.labels.existing')}>
          <Select aria-label={t('knowledge.labels.existing')} disabled={busy} value={selected} onValueChange={setSelection}
            options={query.data.options} placeholder={t('knowledge.labels.choose')} />
        </Field>
        <Button disabled={busy || !selected} onClick={() => void mutate(signal => bindHabitLabel(habitId, { label_id: selected }, signal), () => setSelection(''))}>
          {t('knowledge.labels.bind')}
        </Button>
      </div>}
      <form className="flex flex-wrap items-end gap-2" onSubmit={event => {
        event.preventDefault()
        if (!name.trim() || !value.trim()) return
        void mutate(signal => bindHabitLabel(habitId, { name: name.trim(), value: value.trim() }, signal), () => {
          setName(''); setValue('')
        })
      }}>
        <Field label={t('knowledge.labels.name')}><TextInput required disabled={busy} value={name} onChange={e => setName(e.target.value)} /></Field>
        <Field label={t('knowledge.labels.value')}><TextInput required disabled={busy} value={value} onChange={e => setValue(e.target.value)} /></Field>
        <Button type="submit" disabled={busy || !name.trim() || !value.trim()}>{t('knowledge.labels.createBind')}</Button>
      </form>
    </>}
  </RecordSection>
}
