import { useId, useLayoutEffect, useRef, useState } from 'react'
import type { Label, LabelTarget } from '@/api/labels'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Modal } from '@/components/ui/modal'
import { useI18n } from '@/i18n/context'
import { orderedLabels } from '@/lib/labelFilterPresentation'
import { useLabelBindings, type Change, type RecheckLabelHost } from './useLabelBindings'

function groups(rows: Label[], locale: string) {
  const result = new Map<string, Label[]>()
  for (const row of orderedLabels(rows, locale)) {
    const values = result.get(row.property_id)
    if (values) values.push(row)
    else result.set(row.property_id, [row])
  }
  return [...result.values()]
}

type Props = LabelTarget & { title: string; editable: boolean; heading?: 'body' | 'resource'; history?: boolean; recheckHost?: RecheckLabelHost }

type BodyProps = Omit<Props, keyof LabelTarget | 'heading'> & { documentId: string }

export function DocumentLabels({ documentId, ...props }: BodyProps) {
  return <ResourceLabels {...props} kind="documents" id={documentId} heading="body" />
}

export function ResourceLabels(props: Props) {
  return <Editor key={props.kind + ':' + props.id} {...props} />
}

type Actions = Pick<ReturnType<typeof useLabelBindings>, 'save' | 'check' | 'pendingCheck' | 'staleGroups' | 'inFlight'>

function actionable(change: Change) {
  return change.phase === 'failed' || change.phase === 'unknown'
}

function Recovery({ change, actions, beforeRetry }: {
  change: Change; actions: Actions; beforeRetry?: () => void
}) {
  const { t } = useI18n()
  if (!actionable(change)) return null
  const recheck = change.phase === 'unknown'
  const blocked = actions.pendingCheck || actions.staleGroups.has(change.label.property_id)
  return <Button size="sm" disabled={actions.inFlight.has(change.label.id) || !recheck && blocked} onClick={() => {
    beforeRetry?.()
    if (recheck) void actions.check(change)
    else void actions.save(change.label, change.selected)
  }}>{t(recheck ? 'labels.recheck' : 'common.retry')}</Button>
}

function LabelChoice({ row, selected, change, actions }: {
  row: Label; selected: boolean; change?: Change; actions: Actions
}) {
  const { t } = useI18n()
  const input = useRef<HTMLInputElement>(null)
  const container = useRef<HTMLDivElement>(null)
  const description = useId()
  const saving = change?.phase === 'saving'
  const blocked = actions.pendingCheck || actions.inFlight.has(row.id) || saving || change?.phase === 'checking' ||
    change?.phase === 'unknown' || change?.phase === 'unavailable'
  const error = change && actionable(change) ? change : null

  useLayoutEffect(() => {
    // A late failure must not pull the user away from another choice or search.
    if (error && document.activeElement === input.current) container.current?.scrollIntoView({ block: 'nearest' })
  }, [error])

  return <div ref={container} className="min-w-0">
    <label className="flex items-center gap-1">
      {/* Native disabled drops keyboard focus during the request. Keep the input
          focusable; the change handler and save guard both reject repeats. */}
      <input ref={input} type="checkbox" checked={saving ? change.selected : selected}
        aria-disabled={blocked} aria-describedby={error ? description : undefined}
        onChange={event => { if (!blocked) void actions.save(row, event.target.checked) }} />
      <span className="uppercase">{row.value}</span>
    </label>
    {error && <div className="flex flex-wrap items-center gap-1 text-xs">
      <span id={description} role="alert" className="text-destructive">{t(`labels.${error.phase}`)}</span>
      <Recovery change={{ ...error, label: row }} actions={actions} beforeRetry={() => input.current?.focus()} />
    </div>}
  </div>
}

function Editor(props: Props) {
  const { t, locale } = useI18n()
  const state = useLabelBindings(props, props.editable && !props.history, props.recheckHost)
  const { bindings, catalogue, changes, open, setOpen, denied, writable, staleGroups } = state
  const heading = t(props.heading === 'body' ? 'labels.body' : props.heading === 'resource' ? 'labels.resource' : 'labels.title')
  const readOnly = props.kind === 'documents' ? t('labels.readOnly') : t('labels.closed')
  const [search, setSearch] = useState('')
  const trigger = useRef<HTMLButtonElement>(null)
  const term = search.trim().toLocaleLowerCase(locale)
  const matches = (catalogue.data ?? []).filter(row => !staleGroups.has(row.property_id) &&
    (row.name + ' ' + row.value).toLocaleLowerCase(locale).includes(term))
  const selected = new Map(bindings.data?.map(row => [row.id, row]))
  // Keep feedback for closed dialogs, filtered-out rows and missing IDs.
  const visible = new Set(matches.map(row => row.id))
  const feedbackRows = Object.values(changes).map(({ label }) => selected.get(label.id) ?? label)
  const feedback = <div aria-live="polite" className="space-y-1 text-xs">
    {orderedLabels(feedbackRows, locale).map(label => {
      const change = changes[label.id]
      if (open && writable && actionable(change) && visible.has(label.id) && !catalogue.error) return null
      const { phase } = change
      return <div key={label.id} className="flex flex-wrap items-center gap-1">
        <span><span className="uppercase">{label.name}: {label.value}</span> · {t(`labels.${phase}`)}</span>
        {(phase === 'unknown' || writable) && <Recovery change={{ ...change, label }} actions={state} />}
      </div>
    })}
  </div>

  return <section aria-label={heading} className="my-2 space-y-2 text-sm [overflow-wrap:anywhere]">
    <h3 className="font-semibold">{heading}</h3>
    {props.history && <p className="text-muted-foreground">{t('labels.currentManuscript')}</p>}
    {denied ? <p role="alert">{t('labels.denied')}</p> : <>
      {bindings.error ? <p role="alert">{bindings.error.summary} <Button onClick={bindings.reload}>{t('common.retry')}</Button></p>
        : !bindings.data ? <p role="status">{t('common.loading')}</p>
        : bindings.data.length ? groups(bindings.data, locale).map(rows =>
          <p key={rows[0].property_id} className="uppercase">{rows[0].name}: {rows.map(row => row.value).join(', ')}</p>)
        : <p>{t('labels.empty')}</p>}
      {writable ? <Button ref={trigger} size="sm" onClick={() => { setSearch(''); setOpen(true) }}>{t('labels.edit')}</Button>
        : bindings.data && !props.history && <p className="text-muted-foreground">{readOnly}</p>}
      {!open && feedback}
    </>}
    <Modal open={open} className="[overflow-wrap:anywhere]" title={t('labels.target', { title: props.title })} onClose={() => setOpen(false)}
      onCloseAutoFocus={event => { event.preventDefault(); trigger.current?.focus() }}
      footer={<Button onClick={() => setOpen(false)}>{t('common.close')}</Button>}>
      {denied ? <p role="alert">{t('labels.denied')}</p>
        : bindings.error ? <><p role="alert">{bindings.error.summary} <Button onClick={bindings.reload}>{t('common.retry')}</Button></p>{feedback}</>
        : !bindings.data ? <p role="status">{t('common.loading')}</p>
        : !writable ? <><p>{readOnly}</p>{feedback}</>
        : <div className="space-y-3">
          <p>{t('labels.instant')}</p>
          <Input type="search" aria-label={t('labels.search')} placeholder={t('labels.search')} value={search}
            onChange={event => setSearch(event.target.value)} />
          {catalogue.error ? <p role="alert">{catalogue.error.summary} <Button onClick={catalogue.reload}>{t('common.retry')}</Button></p>
            : !catalogue.data ? <p role="status">{t('common.loading')}</p>
            : !matches.length && staleGroups.size ? null
            : !catalogue.data.length ? <p>{t('labels.noOptions')}</p>
            : !matches.length ? <p>{t('requirements.labels.noValues')}</p>
            : groups(matches, locale).map(rows => <fieldset key={rows[0].property_id} className="flex flex-wrap gap-3">
              <legend className="font-semibold uppercase">{rows[0].name}</legend>
              {rows.map(row => <LabelChoice key={row.id} row={row} selected={selected.has(row.id)}
                change={changes[row.id]} actions={state} />)}
            </fieldset>)}
          {feedback}
        </div>}
    </Modal>
  </section>
}
