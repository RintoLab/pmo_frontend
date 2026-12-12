import { useRef, useState, type FormEvent } from 'react'
import { useBeforeUnload, useBlocker } from 'react-router-dom'
import { ApiError } from '@/api/errors'
import { changedOptions, isProperty, saveProperty, type PropertyKey } from '@/api/properties'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Modal } from '@/components/ui/modal'
import { useT } from '@/i18n/context'

type Row = { key: string; id?: string; value: string }

function draftRows(base: PropertyKey | null): Row[] {
  return base?.options.map(({ id, value }) => ({ key: id, id, value })) ?? []
}

export function PropertyEditorForm({ base, finish, restore }: {
  base: PropertyKey | null; finish: (key?: PropertyKey) => void; restore: () => void
}) {
  const t = useT()
  const [original, setOriginal] = useState(base)
  const [name, setName] = useState(base?.name ?? '')
  const [options, setOptions] = useState(() => draftRows(base))
  const [busy, setBusy] = useState(false)
  const [conflict, setConflict] = useState<PropertyKey | null>(null)
  const [error, setError] = useState('')
  const [denied, setDenied] = useState(false)
  const nameInput = useRef<HTMLInputElement>(null)
  const nextRow = useRef(0)
  const dirty = original ? name !== original.name || changedOptions(original, { name, options }) : !!name || options.length > 0
  const valid = !!name.trim() && options.every(row => row.value.trim()) &&
    (!original || name.trim() !== original.name || changedOptions(original, { name, options }))
  const mayLeave = () => !busy && (!dirty || window.confirm(t('properties.discard')))
  useBlocker(() => !mayLeave())
  useBeforeUnload(event => {
    if (dirty) { event.preventDefault(); event.returnValue = true }
  })

  function move(index: number, to: number) {
    const next = [...options]
    next.splice(to, 0, ...next.splice(index, 1))
    setOptions(next)
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || denied || !valid || conflict) return
    setBusy(true)
    setError('')
    try {
      finish(await saveProperty(original, { name, options }))
    } catch (err) {
      if (!(err instanceof ApiError)) return setError(t('common.saveFailed'))
      if (err.status === 401 || err.status === 403) setDenied(true)
      switch (err.code) {
        case 'property_version_conflict': {
          const current = (err.details as { current?: unknown } | null)?.current
          if (isProperty(current) && current.id === original?.id) setConflict(current)
          else setError(t('labels.invalid'))
          break
        }
        case 'property_name_conflict':
          setError(t('properties.duplicate'))
          requestAnimationFrame(() => nameInput.current?.focus())
          break
        case 'incomplete_option_set': setError(t('properties.incomplete')); break
        case 'property_option_mismatch': setError(t('properties.mismatch')); break
        case 'validation_error': setError(t('properties.validation')); break
        default: setError(err.summary)
      }
    } finally {
      setBusy(false)
    }
  }

  return <Modal open wide title={t(original ? 'properties.edit' : 'properties.create')}
    onClose={() => { if (mayLeave()) finish() }}
    onCloseAutoFocus={event => { event.preventDefault(); restore() }}
    footer={<>
      <Button disabled={busy} onClick={() => { if (mayLeave()) finish() }}>{t('common.cancel')}</Button>
      <Button form="property-form" type="submit" loading={busy} disabled={!valid || !!conflict || denied}>{t('common.save')}</Button>
    </>}>
    <p className="mb-3 text-sm text-muted-foreground">{t('properties.warning')}</p>
    <div className={conflict ? 'grid gap-4 sm:grid-cols-2' : ''}>
      <form id="property-form" onSubmit={submit}>
        <fieldset disabled={busy || denied} className="min-w-0 space-y-3">
          <label className="block">{t('properties.name')}
            <Input ref={nameInput} required value={name} onChange={e => setName(e.target.value)} />
          </label>
          <p>{t('properties.type')}</p>
          <h3>{t('properties.options')}</h3>
          {options.map((row, i) => <div key={row.key} className="flex flex-wrap items-center gap-1">
            <Input className="min-w-24 flex-1" aria-label={t('properties.row', { n: i + 1 })} required value={row.value}
              onChange={e => setOptions(options.map(item => item === row ? { ...row, value: e.target.value } : item))} />
            <Button size="sm" disabled={!i} onClick={() => move(i, i - 1)}>{t('properties.up')}</Button>
            <Button size="sm" disabled={i === options.length - 1} onClick={() => move(i, i + 1)}>{t('properties.down')}</Button>
            {!row.id && <Button size="sm" onClick={() => setOptions(options.filter(item => item !== row))}>{t('properties.removeDraft')}</Button>}
          </div>)}
          <Button onClick={() => setOptions([...options, { key: 'draft-' + nextRow.current++, value: '' }])}>{t('properties.add')}</Button>
        </fieldset>
        {error && <p role="alert" className="text-destructive">{error}</p>}
      </form>
      {conflict && <aside className="space-y-2 break-all rounded border border-border p-2">
        <p role="alert">{t('properties.conflict')}</p>
        <strong>{conflict.name}</strong>
        <ol>{conflict.options.map(row => <li key={row.id}>{row.value}</li>)}</ol>
        <Button onClick={() => {
          if (!window.confirm(t('properties.discard'))) return
          setOriginal(conflict)
          setName(conflict.name)
          setOptions(draftRows(conflict))
          setConflict(null)
          nameInput.current?.focus()
        }}>{t('properties.reload')}</Button>
      </aside>}
    </div>
  </Modal>
}
