import { useEffect, useRef, useState } from 'react'
import { useBeforeUnload, useBlocker, useLocation, useNavigate } from 'react-router-dom'
import { participants, readCase, saveCase, unavailable, type CaseCommand } from '@/api/cases'
import type { CaseDetail } from '@/api/caseContract'
import { ApiError } from '@/api/errors'
import { labelCatalogue, type Label } from '@/api/labels'
import { Button } from '@/components/ui/button'
import { useT } from '@/i18n/context'
import { useAsync } from '@/hooks/useAsync'
import { newCommandId } from '@/lib/commandId'
import { KnowledgeLoading } from '../KnowledgeUI'
import { CaseFields, Problem, TextField } from './CaseFields'
import { comparisonText, fieldLabel, problemText, shortId } from './caseDisplay'
import { draft, fieldId, fieldIssues, prepare, type Draft, type Issues } from './editor'
import { ReadFailure } from './CaseUI'
import { casePath, useClearOnUnauthorized } from './navigation'

type Props = { original?: CaseDetail; cancel: () => void }

export function CaseEditor(props: Props) {
  const inputs = useAsync(async (signal) => {
    const [people, labels] = await Promise.all([participants(signal), labelCatalogue(signal)])
    return { people, labels }
  }, [])
  if (inputs.status === 'error') return <ReadFailure error={inputs.error} retry={inputs.reload} />
  if (inputs.status !== 'success') return <KnowledgeLoading />
  return <Editor {...inputs.data} {...props} />
}

type State =
  | { kind: 'edit' | 'conflict' | 'keyConflict' }
  | { kind: 'sending' | 'unknown'; command: CaseCommand }
  | { kind: 'denied'; error: ApiError }

function Editor({
  original,
  cancel,
  people,
  labels,
}: Props & { people: Awaited<ReturnType<typeof participants>>; labels: Label[] }) {
  const t = useT()
  const navigate = useNavigate()
  const location = useLocation()
  const [base, setBase] = useState(original)
  const [value, set] = useState(() => draft(original?.snapshot))
  const [note, setNote] = useState('')
  const [errors, setErrors] = useState<Issues>({})
  const [participation, participate] = useState(false)
  const [sharing, share] = useState(false)
  const [state, transition] = useState<State>({ kind: 'edit' })
  const dirty = useRef(false)
  const running = useRef(false)
  const mounted = useRef(false)
  const feedback = useRef<HTMLDivElement>(null)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  useEffect(() => {
    if (state.kind !== 'edit' || Object.keys(errors).length) {
      feedback.current?.focus({ preventScroll: true })
      feedback.current?.scrollIntoView({ block: 'start' })
    }
  }, [state, errors])
  useClearOnUnauthorized(state.kind === 'denied' ? state.error : null)
  const block = () => running.current || (dirty.current && !window.confirm(t('cases.discard')))
  useBlocker(block)
  useBeforeUnload((e) => {
    if (dirty.current || running.current) {
      e.preventDefault()
      e.returnValue = true
    }
  })
  function changed() {
    dirty.current = true
    participate(false)
    share(false)
    setErrors({})
  }

  async function send(command: CaseCommand) {
    if (running.current) return
    running.current = true
    transition({ kind: 'sending', command })
    try {
      const receipt = await saveCase(command)
      if (!mounted.current) return
      dirty.current = false
      running.current = false
      void navigate(casePath(receipt.case_id, receipt.revision_id), {
        replace: true,
        state: { caseNavigation: location.state?.caseNavigation === true, unchanged: receipt.unchanged },
      })
    } catch (error) {
      if (!mounted.current) return
      if (error instanceof ApiError && unavailable(error)) {
        dirty.current = false
        transition({ kind: 'denied', error })
        set(draft())
        setBase(undefined)
        setNote('')
        setErrors({})
      } else if (error instanceof ApiError && error.code === 'case_revision_conflict' && base) {
        transition({ kind: 'conflict' })
      } else if (error instanceof ApiError && error.code === 'request_id_conflict') {
        transition({ kind: 'keyConflict' })
      } else if (error instanceof ApiError && (error.code === 'validation_error' || error.code === 'bad_request')) {
        transition({ kind: 'edit' })
        setErrors(fieldIssues(error.fieldErrors))
      } else transition({ kind: 'unknown', command })
    } finally {
      running.current = false
    }
  }

  function submit() {
    if (state.kind !== 'edit' || running.current) return
    const result = prepare(value, people.actors, labels, base ? note : undefined)
    if (!participation) result.errors.participation_confirmed = 'required'
    if (!sharing) result.errors.sharing_confirmed = 'required'
    setErrors(result.errors)
    if (!result.snapshot || Object.keys(result.errors).length) return
    const revision = base
      ? { target: { case_id: base.case_id, revision_id: base.revision_id, version: base.version }, note }
      : null
    void send({ request_id: newCommandId(), snapshot: result.snapshot, revision })
  }
  if (state.kind === 'denied') return <p role="alert">{t('cases.denied')}</p>
  const locked = state.kind !== 'edit'
  const selected = value.options.find((o) => o.key === value.selected_key)
  const decisionMakers = people.actors.filter((a) => value.decider_ids.includes(a.id))
  function cancelEdit() {
    if (!block()) {
      dirty.current = false
      cancel()
    }
  }
  return (
    <form
      className="space-y-4 [overflow-wrap:anywhere]"
      autoComplete="off"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1>
          {t(base ? 'cases.edit' : 'cases.create')}
          {base && ' · v' + base.version}
        </h1>
        <Button disabled={state.kind === 'sending'} onClick={cancelEdit}>
          {t('cases.cancel')}
        </Button>
      </div>
      <p className="case-note">{t(base ? 'cases.reviseHelp' : 'cases.intro')}</p>
      <p className="text-muted-foreground">
        {t(base ? 'cases.reviseBy' : 'cases.recordBy')} · {people.myself.name} · <code>{people.myself.id}</code>
      </p>
      <div tabIndex={-1} ref={feedback} aria-live="polite" className="scroll-mt-3 empty:hidden">
        {Object.keys(errors).length > 0 && (
          <div role="alert" className="border-l-3 border-destructive bg-destructive-soft px-3 py-2 text-destructive">
            <strong>{t('cases.invalid')}</strong>
            {Object.entries(errors).map(([path, code]) => (
              <button
                className="block cursor-pointer py-1 text-left text-primary underline underline-offset-3"
                key={path}
                data-case-error={path}
                type="button"
                onClick={() => {
                  let part = path
                  while (part) {
                    const field = document.getElementById(fieldId(part))
                    if (field) {
                      ;(
                        field.querySelector<HTMLElement>('input,textarea,select,button:not(:disabled)') ?? field
                      ).focus()
                      return
                    }
                    part = part.split('.').slice(0, -1).join('.')
                  }
                  feedback.current?.focus()
                }}
              >
                {fieldLabel(t, path)} · {problemText(t, code)}
              </button>
            ))}
          </div>
        )}
        {state.kind === 'sending' && t('cases.saving')}
        {state.kind === 'unknown' && (
          <div className="space-y-3 border-l-3 border-warning bg-warning-soft p-3 text-warning">
            <p>{t('cases.confirmUnknown')}</p>
            <Button onClick={() => void send(state.command)}>{t('cases.replay')}</Button>
          </div>
        )}
        {state.kind === 'keyConflict' && <p className="case-note">{t('cases.keyConflict')}</p>}
        {state.kind === 'conflict' && base && (
          <Resolve
            original={base}
            actors={people.actors}
            labels={labels}
            mine={value}
            denied={(error) => {
              dirty.current = false
              transition({ kind: 'denied', error })
              set(draft())
              setBase(undefined)
              setNote('')
            }}
            apply={(latest, merged) => {
              changed()
              setBase(latest)
              set(merged)
              setNote('')
              transition({ kind: 'edit' })
              requestAnimationFrame(() =>
                document.getElementById(fieldId('change_note'))?.querySelector('textarea')?.focus()
              )
            }}
          />
        )}
      </div>
      <fieldset className="min-w-0 space-y-4" disabled={locked}>
        <CaseFields
          value={value}
          update={(patch) => {
            changed()
            set({ ...value, ...patch })
          }}
          errors={errors}
          labels={labels}
          {...people}
          original={base?.snapshot}
        />
        {base && (
          <TextField
            path="change_note"
            label={t('cases.change_note')}
            errors={errors}
            long
            value={note}
            onChange={(v) => {
              changed()
              setNote(v)
            }}
          />
        )}
        <section className="space-y-2 border-t border-border pt-5" aria-labelledby="case-review">
          <h2 id="case-review">{t('cases.review')}</h2>
          <p className="text-muted-foreground">{t('cases.reviewNote')}</p>
          <div className="case-note space-y-1 whitespace-pre-wrap">
            <strong>{value.subject || t('cases.subject')}</strong>
            {selected && (
              <p>
                {t('cases.selected_key')}: {selected.summary}
              </p>
            )}
            {value.decision && (
              <p>
                {t('cases.decision')}: {value.decision}
              </p>
            )}
            {value.decision_kind && (
              <p>
                {t(`cases.${value.decision_kind}`)} ·{' '}
                {decisionMakers.map((a) => a.name + ' (' + shortId(a.id) + ')').join(', ')}
              </p>
            )}
            {value.reasons.map(
              (r, i) =>
                r.kind && (
                  <p key={r.key}>
                    {t('cases.reasonRow', { n: i + 1 })}: {t(`cases.${r.kind}`)}
                  </p>
                )
            )}
            {value.sources.map((s, i) => (
              <p key={s.key}>
                {t('cases.sourceRow', { n: i + 1 })}: {t(`cases.${s.kind}`)} · {s.summary}
              </p>
            ))}
          </div>
          <label id={fieldId('participation_confirmed')} className="case-check">
            <input
              type="checkbox"
              aria-invalid={!!errors.participation_confirmed}
              aria-describedby={
                errors.participation_confirmed ? fieldId('participation_confirmed') + '-error' : undefined
              }
              checked={participation}
              onChange={(e) => {
                dirty.current = true
                participate(e.target.checked)
              }}
            />{' '}
            <span>
              {t('cases.participation')}
              <Problem path="participation_confirmed" errors={errors} />
            </span>
          </label>
          <label id={fieldId('sharing_confirmed')} className="case-check">
            <input
              type="checkbox"
              aria-invalid={!!errors.sharing_confirmed}
              aria-describedby={errors.sharing_confirmed ? fieldId('sharing_confirmed') + '-error' : undefined}
              checked={sharing}
              onChange={(e) => {
                dirty.current = true
                share(e.target.checked)
              }}
            />{' '}
            <span>
              {t('cases.sharing')}
              <Problem path="sharing_confirmed" errors={errors} />
            </span>
          </label>
        </section>
      </fieldset>
      <div className="flex flex-wrap gap-3 border-t border-border pt-4">
        <Button disabled={locked} variant="primary" type="submit">
          {t('cases.save')}
        </Button>
        <Button disabled={state.kind === 'sending'} onClick={cancelEdit}>
          {t('cases.cancel')}
        </Button>
      </div>
    </form>
  )
}

function Resolve({
  original,
  actors,
  labels,
  mine,
  apply,
  denied,
}: {
  original: CaseDetail
  actors: CaseDetail['snapshot']['deciders']
  labels: Label[]
  mine: Draft
  apply: (latest: CaseDetail, value: Draft) => void
  denied: (e: ApiError) => void
}) {
  const t = useT()
  const [answers, select] = useState<Partial<Record<keyof Draft, 'latest' | 'mine'>>>({})
  const latest = useAsync((signal) => readCase(original.case_id, undefined, signal), [original.case_id])
  useEffect(() => {
    if (latest.error && unavailable(latest.error)) denied(latest.error)
  }, [latest.error, denied])
  if (latest.status === 'error') return <ReadFailure error={latest.error} retry={latest.reload} />
  if (latest.status !== 'success') return <KnowledgeLoading />
  const before = draft(original.snapshot)
  const current = draft(latest.data.snapshot)
  const keys = (Object.keys(current) as (keyof Draft)[]).filter(
    (key) => JSON.stringify(mine[key]) !== JSON.stringify(current[key])
  )
  return (
    <section className="space-y-3 border-l-3 border-warning bg-warning-soft p-3">
      <h2>
        {t('cases.conflictTitle')} · v{latest.data.version}
      </h2>
      <p>{t('cases.conflict')}</p>
      {keys.map((k) => (
        <fieldset key={k} className="min-w-0 space-y-2 border-t border-input py-2">
          <legend className="pr-2 font-semibold">{fieldLabel(t, k)}</legend>
          <p className="whitespace-pre-wrap">
            {t('cases.original')} · v{original.version}: {comparisonText(t, before, k, actors, labels)}
          </p>
          {(['latest', 'mine'] as const).map((side) => (
            <label
              key={side}
              className="case-check rounded border border-border bg-card px-3 has-checked:border-primary"
            >
              <input
                type="radio"
                name={'resolve-' + k}
                checked={answers[k] === side}
                onChange={() => select({ ...answers, [k]: side })}
              />{' '}
              <span className="whitespace-pre-wrap">
                <strong>{t(`cases.${side}`)}</strong>:{' '}
                {comparisonText(t, side === 'mine' ? mine : current, k, actors, labels)}
              </span>
            </label>
          ))}
        </fieldset>
      ))}
      <Button
        disabled={keys.some((k) => !answers[k])}
        onClick={() => {
          const merged = { ...current }
          for (const k of keys) if (answers[k] === 'mine') Object.assign(merged, { [k]: mine[k] })
          apply(latest.data, merged)
        }}
      >
        {t('cases.merge')}
      </Button>
    </section>
  )
}
