import { useRef, useState } from 'react'
import type { Label, LabelTarget } from '@/api/labels'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Modal } from '@/components/ui/modal'
import { useI18n } from '@/i18n/context'
import { orderedLabels } from '@/lib/labelFilterPresentation'
import { useLabelBindings } from './useLabelBindings'

function groups(rows: Label[], locale: string) {
  const result = new Map<string, Label[]>()
  for (const row of orderedLabels(rows, locale)) {
    const values = result.get(row.property_id)
    if (values) values.push(row)
    else result.set(row.property_id, [row])
  }
  return [...result.values()]
}

type Props = LabelTarget & { title: string; editable: boolean }

export function ResourceLabels(props: Props) {
  return <Editor key={props.kind + ':' + props.id} {...props} />
}

function Editor(props: Props) {
  const { t, locale } = useI18n()
  const { bindings, catalogue, changes, save, check, open, setOpen, denied, writable, pendingCheck } =
    useLabelBindings(props, props.editable)
  const [search, setSearch] = useState('')
  const trigger = useRef<HTMLButtonElement>(null)
  const term = search.trim().toLocaleLowerCase(locale)
  const matches = (catalogue.data ?? []).filter(row => (row.name + ' ' + row.value).toLocaleLowerCase(locale).includes(term))
  const selected = new Set(bindings.data?.map(row => row.id))
  const feedback = <div aria-live="polite" className="space-y-1 text-xs">
    {Object.values(changes).map(change => {
      const { label, phase } = change
      return <div key={label.id} className="flex flex-wrap items-center gap-1">
        <span><span className="uppercase">{label.name}: {label.value}</span> · {t(`labels.${phase}`)}</span>
        {phase === 'failed' && <Button size="sm" disabled={pendingCheck || !writable}
          onClick={() => void save(label, change.selected)}>{t('common.retry')}</Button>}
        {phase === 'unknown' && writable && <Button size="sm" onClick={() => void check(change)}>{t('labels.recheck')}</Button>}
      </div>
    })}
  </div>

  return <section aria-label={t('labels.title')} className="my-2 space-y-2 text-sm [overflow-wrap:anywhere]">
    <h3 className="font-semibold">{t('labels.title')}</h3>
    {denied ? <p role="alert">{t('labels.denied')}</p> : <>
      {bindings.error ? <p role="alert">{bindings.error.summary} <Button onClick={bindings.reload}>{t('common.retry')}</Button></p>
        : !bindings.data ? <p role="status">{t('common.loading')}</p>
        : bindings.data.length ? groups(bindings.data, locale).map(rows =>
          <p key={rows[0].property_id} className="uppercase">{rows[0].name}: {rows.map(row => row.value).join(', ')}</p>)
        : <p>{t('labels.empty')}</p>}
      {writable ? <Button ref={trigger} size="sm" onClick={() => { setSearch(''); setOpen(true) }}>{t('labels.edit')}</Button>
        : bindings.data && !bindings.error && <p className="text-muted-foreground">{t(props.kind === 'documents' ? 'labels.history' : 'labels.closed')}</p>}
      {!open && writable && feedback}
    </>}
    <Modal open={open} className="[overflow-wrap:anywhere]" title={t('labels.target', { title: props.title })} onClose={() => setOpen(false)}
      onCloseAutoFocus={event => { event.preventDefault(); trigger.current?.focus() }}
      footer={<Button onClick={() => setOpen(false)}>{t('common.close')}</Button>}>
      {denied ? <p role="alert">{t('labels.denied')}</p>
        : bindings.error ? <p role="alert">{bindings.error.summary} <Button onClick={bindings.reload}>{t('common.retry')}</Button></p>
        : !writable ? <p>{t(props.kind === 'documents' ? 'labels.history' : 'labels.closed')}</p>
        : <div className="space-y-3">
          <p>{t('labels.instant')}</p>
          <Input type="search" aria-label={t('labels.search')} placeholder={t('labels.search')} value={search}
            onChange={event => setSearch(event.target.value)} />
          {catalogue.error ? <p role="alert">{catalogue.error.summary} <Button onClick={catalogue.reload}>{t('common.retry')}</Button></p>
            : !catalogue.data ? <p role="status">{t('common.loading')}</p>
            : !catalogue.data.length ? <p>{t('labels.noOptions')}</p>
            : !matches.length ? <p>{t('requirements.labels.noValues')}</p>
            : groups(matches, locale).map(rows => <fieldset key={rows[0].property_id} className="flex flex-wrap gap-3">
              <legend className="font-semibold uppercase">{rows[0].name}</legend>
              {rows.map(row => {
                const change = changes[row.id]
                const saving = change?.phase === 'saving'
                return <label key={row.id} className="flex items-center gap-1">
                  <input type="checkbox" checked={saving ? change.selected : selected.has(row.id)}
                    disabled={pendingCheck || saving || change?.phase === 'checking' || change?.phase === 'unknown' || change?.phase === 'unavailable'}
                    onChange={event => void save(row, event.target.checked)} />
                  <span className="uppercase">{row.value}</span>
                </label>
              })}
            </fieldset>)}
          {feedback}
        </div>}
    </Modal>
  </section>
}
