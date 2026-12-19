import { useId, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import type { CaseDetail, CaseLinkTargetKind, CaseSourceKind } from '@/api/cases'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Modal } from '@/components/ui/modal'
import { Textarea } from '@/components/ui/textarea'
import { useT } from '@/i18n/context'
import { CASE_SOURCE_KINDS, removeSourceAt, reorderSources, utf8ByteLength } from '@/lib/cases/validation'
import { CaseBody, EditTrace, panel, selectClass } from './CaseViews'
import { LinkPicker } from './LinkPicker'
import { useCaseForm, type UseCaseFormResult } from './useCaseForm'

function errorLabel(code: string) {
  switch (code) {
    case 'required': return 'cases.required'
    case 'too_long': return 'cases.too_long'
    case 'joint_mode_requires_both': return 'cases.jointError'
    case 'human_mode_mismatch': case 'agent_mode_mismatch': return 'cases.mismatch'
    case 'duplicate_decider': return 'cases.duplicate'
    case 'case_payload_too_large': return 'error.code.case_payload_too_large'
    case 'no_changes': return 'cases.noChanges'
    default: return code.startsWith('version_') ? 'cases.versionError' : 'cases.invalid'
  }
}

function InitialLinks({ form }: { form: UseCaseFormResult }) {
  const t = useT()
  const [type, setType] = useState<CaseLinkTargetKind>()
  const [names, setNames] = useState<Record<string, string>>({})
  return <section className="space-y-2">
    <h3>{t('cases.links')}</h3>
    {form.pendingLinks.map((link, i) => <div className="flex flex-wrap items-center gap-2" key={link.targetId}>
      {t(`cases.${link.targetKind === 'case' ? link.kind : link.targetKind}`)} · {names[link.targetId]} · {link.targetId.slice(0, 8)}
      <Button onClick={() => form.setPendingLinks(form.pendingLinks.filter((_, j) => j !== i))}>{t('cases.remove')}</Button>
    </div>)}
    {type ? <LinkPicker type={type} sourceId="" existing={form.pendingLinks.filter(l => l.targetKind === type).map(l => l.targetId)}
      onCancel={() => setType(undefined)} onPick={(link, name) => {
        setNames({ ...names, [link.targetId]: name })
        form.setPendingLinks([...form.pendingLinks, link])
        setType(undefined)
      }} /> : <div className="flex flex-wrap gap-2">{(['fact', 'habit', 'case'] as const).map(kind =>
        <Button key={kind} onClick={() => setType(kind)}>{t('cases.link')} · {t(`cases.${kind}`)}</Button>)}</div>}
  </section>
}

export function CaseForm({ initial, onClose, onSaved }: {
  initial: CaseDetail | null; onClose: () => void; onSaved: (id: string, changed?: boolean) => void
}) {
  const t = useT()
  const id = useId()
  const body = useRef<HTMLDivElement>(null)
  const form = useCaseForm(initial)
  const { draft, setDraft, fieldErrors, submitting, serverError, registerState, editStatus, latestForComparison } = form
  const { sources, options, decided_by: deciders } = draft
  const { people, basis } = deciders
  const partial = registerState.phase === 'partial_link_failed'
  const compare = editStatus === 'conflict_409' || editStatus === 'unknown'
  const immutable = submitting || !!registerState.createdCaseId || registerState.phase === 'unknown_case' || editStatus === 'not_found'
  const feedback = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (submitting) return
    const invalid = body.current?.querySelector<HTMLElement>('[aria-invalid="true"]')
    if (invalid) invalid.focus()
    else if (serverError || Object.keys(fieldErrors).length) feedback.current?.focus()
  }, [fieldErrors, serverError, submitting])

  function field(path: string, label: string, value: string, change: (value: string) => void, multiline = false) {
    const error = fieldErrors[path]?.[0]
    const props = {
      id: `${id}-${path}`, value, 'aria-invalid': Boolean(error),
      'aria-describedby': error ? `${id}-${path}-error` : undefined,
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => change(e.target.value),
    }
    return <div className="min-w-0 space-y-1">
      <label className="block font-medium" htmlFor={props.id}>{label}</label>
      {multiline ? <Textarea {...props} className="min-h-16" /> : <Input {...props} />}
      {error && <span className="text-destructive" id={props['aria-describedby']}>{t(errorLabel(error))}</span>}
    </div>
  }
  function choice<T extends CaseSourceKind | 'human' | 'agent' | 'joint'>(path: string, label: string, value: T, choices: readonly T[], change: (value: T) => void) {
    const error = fieldErrors[path]?.[0]
    return <label className="flex flex-wrap items-center gap-2">{label}
      <select className={selectClass} value={value} aria-invalid={!!error} onChange={e => change(e.target.value as T)}>
        {choices.map(key => <option key={key} value={key}>{t(`cases.${key}`)}</option>)}
      </select>
      {error && <span className="text-destructive">{t(errorLabel(error))}</span>}
    </label>
  }
  const setDeciders = (patch: Partial<typeof deciders>) => setDraft({ ...draft, decided_by: { ...deciders, ...patch } })
  const setSources = (next: ReturnType<typeof removeSourceAt>) => setDraft({ ...draft, sources: next.sources, decided_by: { ...deciders, basis: next.basis } })
  const submit = async () => {
    const result = partial ? { ...await form.retryFailedLinks(), changed: undefined } : await form.submit()
    if (body.current && result.ok && result.caseId) onSaved(result.caseId, result.changed)
  }
  return <Modal open wide title={t(initial ? 'cases.correct' : 'cases.register')} hideClose={submitting}
    className="[overflow-wrap:anywhere]" footerClassName="flex-wrap items-center" onClose={() => { if (!submitting) onClose() }}
    footer={<>
      <span className="mr-auto text-xs">{t('cases.bytes')} · {form.payloadBytes}/{form.payloadMaxBytes} B</span>
      <Button disabled={submitting} onClick={onClose}>{t('common.cancel')}</Button>
      {!compare && !partial && <Button variant="primary" loading={submitting} disabled={editStatus === 'not_found'} onClick={submit}>
        {t(registerState.phase === 'unknown_case' ? 'common.retry' : 'common.save')}
      </Button>}
    </>}>
    <div ref={body} className="space-y-4">
      <div ref={feedback} tabIndex={-1} className="space-y-2">
        {serverError && <p role="alert">{serverError.summary}</p>}
        {Object.keys(fieldErrors).length > 0 && <div role="alert" className="text-destructive">
          {Object.entries(fieldErrors).map(([key, messages]) => <div key={key}>{key} · {t(errorLabel(messages[0]))}</div>)}
        </div>}
        {partial && <div role="alert" className={panel}>
          <strong>{t('cases.partial')}</strong>
          {registerState.failedLinks.map(({ link, error }) => <div key={link.targetId}>{link.targetId} · {error.summary}</div>)}
          <Link to={`/cases/${registerState.createdCaseId}`}>{t('cases.view')}</Link>{' '}
          <Button onClick={submit}>{t('cases.retryLink')}</Button>
        </div>}
        {(editStatus === 'unknown' || registerState.phase === 'unknown_case') && <p role="alert">{t('cases.unknown')}</p>}
        {editStatus === 'conflict_409' && <p role="alert">{t('cases.conflict')}</p>}
        {compare && <Button onClick={form.readLatestForVerification}>{t('cases.verify')}</Button>}
        {latestForComparison && <section><h3>{t('cases.compare')} · #{latestForComparison.seq} · {latestForComparison.title}</h3>
          <CaseBody detail={latestForComparison} />
          {form.latestEditsForCheck?.map(edit => <EditTrace key={edit.seq} edit={edit} />)}
        </section>}
      </div>
      <fieldset className="min-w-0 space-y-4" disabled={immutable}>
        <legend>{t('cases.change')}</legend>
        {field('title', `${t('error.field.title')} · ${utf8ByteLength(draft.title.trim())}/240 B`, draft.title, title => setDraft({ ...draft, title }))}
        {field('conditions', t('error.field.conditions'), draft.conditions, conditions => setDraft({ ...draft, conditions }), true)}
        <fieldset className={panel}>
          <legend>{t('error.field.options')} · {options.length}/12</legend>
          {options.map((option, index) => <div key={index} className="flex items-end gap-2">
            <div className="min-w-0 flex-1">{field(`options.${index}`, `${t('error.field.options')} ${index + 1}`, option,
              value => setDraft({ ...draft, options: options.map((item, i) => i === index ? value : item) }), true)}</div>
            <Button disabled={options.length === 1} onClick={() => setDraft({ ...draft, options: options.filter((_, i) => i !== index) })}>{t('cases.remove')}</Button>
          </div>)}
          <Button disabled={options.length >= 12} onClick={() => setDraft({ ...draft, options: [...options, ''] })}>{t('cases.add')}</Button>
        </fieldset>
        {(['decision', 'rationale'] as const).map(key => <div key={key}>{field(key, t(`error.field.${key}`), draft[key], value => setDraft({ ...draft, [key]: value }), true)}</div>)}
        <fieldset className={panel}>
          <legend>{t('error.field.decided_by')}</legend>
          {choice('decided_by.mode', t('error.field.decided_by'), deciders.mode, ['human', 'agent', 'joint'] as const, mode => setDeciders({ mode }))}
          {people.map((person, index) => {
            const path = `decided_by.people.${index}`
            const update = (patch: Partial<typeof person>) => setDeciders({ people: people.map((item, i) => i === index ? { ...person, ...patch } : item) })
            return <fieldset key={index} className="min-w-0 space-y-2 border-t border-border py-2">
              <legend>{t('cases.person')} {index + 1}</legend>
              {choice(`${path}.kind`, t('cases.role'), person.kind, ['human', 'agent'] as const, kind => update({ kind }))}
              {field(`${path}.label`, t('cases.name'), person.label, label => update({ label }))}
              {field(`${path}.actor_id`, t('cases.actor'), person.actor_id ?? '', actor_id => update({ actor_id: actor_id || null }))}
              <Button disabled={people.length === 1} onClick={() => setDeciders({ people: people.filter((_, i) => i !== index) })}>{t('cases.remove')}</Button>
            </fieldset>
          })}
          <Button onClick={() => setDeciders({ people: [...people, { kind: deciders.mode === 'human' ? 'human' : 'agent', label: '', actor_id: null }] })}>{t('cases.add')}</Button>
          <label className="block">{t('cases.basis')}{' '}
            <select className={selectClass} value={basis.source_index} aria-invalid={!!fieldErrors['decided_by.basis.source_index']}
              onChange={e => setDeciders({ basis: { ...basis, source_index: Number(e.target.value) } })}>
              <option value={0} disabled>{t('cases.select')}</option>
              {sources.map((s, i) => <option key={i} value={i + 1}>#{i + 1} · {t(`cases.${s.kind}`)} {s.locator.slice(0, 40)}</option>)}
            </select>
          </label>
          {field('decided_by.basis.note', t('cases.note'), basis.note, note => setDeciders({ basis: { ...basis, note } }), true)}
        </fieldset>
        <fieldset className={panel}>
          <legend>{t('error.field.sources')} · {sources.length}/12</legend>
          <p>{t('cases.sourceHelp')}</p>
          {sources.map((source, index) => {
            const update = (patch: Partial<typeof source>) => setDraft({ ...draft, sources: sources.map((item, i) => i === index ? { ...source, ...patch } : item) })
            const path = `sources.${index}`
            return <fieldset key={index} className="min-w-0 space-y-2 border-t border-border py-2">
              <legend>#{index + 1}</legend>
              {choice(`${path}.kind`, t('cases.kind'), source.kind, CASE_SOURCE_KINDS, kind => update({ kind }))}
              {field(`${path}.locator`, t('cases.locator'), source.locator, locator => update({ locator }))}
              {field(`${path}.version`, t('cases.version'), source.version, version => update({ version }))}
              <div className="flex flex-wrap gap-2">
                <Button disabled={!index} onClick={() => setSources(reorderSources(sources, basis, index, index - 1))}>{t('cases.up')}</Button>
                <Button disabled={sources.length === 1} onClick={() => setSources(removeSourceAt(sources, basis, index))}>{t('cases.remove')}</Button>
              </div>
            </fieldset>
          })}
          <Button disabled={sources.length >= 12} onClick={() => setDraft({ ...draft, sources: [...sources, { kind: 'chat', locator: '', version: '' }] })}>{t('cases.add')}</Button>
        </fieldset>
        {initial ? field('correction_note', `${t('error.field.correction_note')} · ${utf8ByteLength(form.correctionNote.trim())}/300 B`,
          form.correctionNote, form.setCorrectionNote, true) : <InitialLinks form={form} />}
      </fieldset>
    </div>
  </Modal>
}
