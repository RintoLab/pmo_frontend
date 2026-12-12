import { ArrowDown, ArrowUp, Plus } from 'lucide-react'
import { useRef, useState, type FormEvent } from 'react'
import { useBeforeUnload, useBlocker } from 'react-router-dom'
import { ApiError } from '@/api/errors'
import { changedOptions, isProperty, saveProperty, type PropertyKey } from '@/api/properties'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DialogDescription } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Modal } from '@/components/ui/modal'
import { useT } from '@/i18n/context'

type Row = { key: string; id?: string; value: string }

// The fixed footer can submit while the feedback is outside the scrolling body.
function revealFeedback(node: HTMLElement | null) {
  node?.scrollIntoView({ block: 'start' })
}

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
  const valid = dirty && name.length > 0 && options.every(row => row.value.length > 0)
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
    className={conflict ? 'sm:max-w-[760px]' : undefined}
    headerExtra={<DialogDescription>{t('properties.warning')}</DialogDescription>}
    onClose={() => { if (mayLeave()) finish() }}
    onCloseAutoFocus={event => { event.preventDefault(); restore() }}
    footer={<>
      <Button variant="secondary" disabled={busy} onClick={() => { if (mayLeave()) finish() }}>{t('common.cancel')}</Button>
      <Button variant="primary" form="property-form" type="submit" loading={busy} disabled={!valid || !!conflict || denied}>{t('common.save')}</Button>
    </>}>
    <div className={conflict ? 'grid items-start gap-4 sm:grid-cols-2' : ''}>
      <form id="property-form" onSubmit={submit} className="min-w-0 space-y-3.5">
        {error && (
          <div ref={revealFeedback}>
            <Alert variant="error" className="normal-case [overflow-wrap:anywhere]">{error}</Alert>
          </div>
        )}
        <fieldset disabled={busy || denied} className="min-w-0 space-y-3.5">
          <Field label={t('properties.name')}>
            <Input ref={nameInput} required value={name} onChange={e => setName(e.target.value)} />
          </Field>
          <Badge variant="muted">{t('properties.type')}</Badge>
          <div className="space-y-2 border-t border-border pt-3">
            <h3 className="flex items-center gap-2 font-sans text-sm font-semibold">
              {t('properties.options')} <Badge variant="muted">{options.length}</Badge>
            </h3>
            {options.map((row, i) => (
              <div key={row.key} className={conflict ? 'space-y-1' : 'space-y-1 sm:flex sm:items-center sm:gap-2 sm:space-y-0'}>
                <Input className="min-w-0 flex-1" aria-label={t('properties.row', { n: i + 1 })} required value={row.value}
                  onChange={e => setOptions(options.map(item => item === row ? { ...row, value: e.target.value } : item))} />
                <div className="flex flex-wrap items-center gap-1">
                  <Button variant="ghost" size="sm" disabled={!i} onClick={() => move(i, i - 1)}>
                    <ArrowUp aria-hidden="true" />{t('properties.up')}
                  </Button>
                  <Button variant="ghost" size="sm" disabled={i === options.length - 1} onClick={() => move(i, i + 1)}>
                    <ArrowDown aria-hidden="true" />{t('properties.down')}
                  </Button>
                  {!row.id && (
                    <Button variant="ghost" size="sm" className="text-destructive"
                      onClick={() => setOptions(options.filter(item => item !== row))}>
                      {t('properties.removeDraft')}
                    </Button>
                  )}
                </div>
              </div>
            ))}
            <Button size="sm" onClick={() => setOptions([...options, { key: 'draft-' + nextRow.current++, value: '' }])}>
              <Plus aria-hidden="true" />{t('properties.add')}
            </Button>
          </div>
        </fieldset>
      </form>
      {conflict && <aside ref={revealFeedback} className="min-w-0 space-y-3 rounded-md border border-border bg-muted p-3 [overflow-wrap:anywhere]">
        <Alert variant="warning" className="normal-case">{t('properties.conflict')}</Alert>
        <strong className="block text-sm uppercase">{conflict.name}</strong>
        <ol className="list-decimal space-y-1 pl-5 text-[13px]">
          {conflict.options.map(row => <li key={row.id} className="uppercase">{row.value}</li>)}
        </ol>
        <Button size="sm" onClick={() => {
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
