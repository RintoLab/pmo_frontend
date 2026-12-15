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
import { draft, fieldId, fieldIssues, issueKey, prepare, type Draft, type Issues } from './editor'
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
    if (state.kind !== 'edit' || Object.keys(errors).length) feedback.current?.focus()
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
  return (
    <form
      className="space-y-4 [overflow-wrap:anywhere]"
      autoComplete="off"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      <h1>
        {t(base ? 'cases.edit' : 'cases.create')}
        {base && ' · v' + base.version}
      </h1>
      <p>{t('cases.intro')}</p>
      {base && <p>{t('cases.reviseHelp')}</p>}
      <p>
        {t('cases.authored')} · {people.myself.name} · {people.myself.id}
      </p>
      <div tabIndex={-1} ref={feedback} aria-live="polite">
        {Object.keys(errors).length > 0 && (
          <div role="alert" className="rounded border p-3">
            <strong>{t('cases.invalid')}</strong>
            {Object.entries(errors).map(([path, code]) => (
              <button
                className="block text-left underline"
                key={path}
                type="button"
                onClick={() => {
                  let part = path
                  while (part) {
                    const field = document.getElementById(fieldId(part))
                    if (field) {
                      ;(field.querySelector<HTMLElement>('input,textarea,select') ?? field).focus()
                      return
                    }
                    part = part.split('.').slice(0, -1).join('.')
                  }
                  feedback.current?.focus()
                }}
              >
                {path} · {t(issueKey(code))}
              </button>
            ))}
          </div>
        )}
        {state.kind === 'sending' && t('cases.saving')}
        {state.kind === 'unknown' && (
          <>
            <p>{t('cases.confirmUnknown')}</p>
            <Button onClick={() => void send(state.command)}>{t('cases.replay')}</Button>
          </>
        )}
        {state.kind === 'keyConflict' && <p>{t('cases.keyConflict')}</p>}
        {state.kind === 'conflict' && base && (
          <Resolve
            original={base}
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
        <strong>{t('cases.review')}</strong>
        <label id={fieldId('participation_confirmed')} className="block">
          <input
            type="checkbox"
            checked={participation}
            onChange={(e) => {
              dirty.current = true
              participate(e.target.checked)
            }}
          />{' '}
          {t('cases.participation')}
          <Problem path="participation_confirmed" errors={errors} />
        </label>
        <label id={fieldId('sharing_confirmed')} className="block">
          <input
            type="checkbox"
            checked={sharing}
            onChange={(e) => {
              dirty.current = true
              share(e.target.checked)
            }}
          />{' '}
          {t('cases.sharing')}
          <Problem path="sharing_confirmed" errors={errors} />
        </label>
        <Button variant="primary" type="submit">
          {t('cases.save')}
        </Button>
      </fieldset>
      <Button
        disabled={state.kind === 'sending'}
        onClick={() => {
          if (!block()) {
            dirty.current = false
            cancel()
          }
        }}
      >
        {t('cases.cancel')}
      </Button>
    </form>
  )
}

function Resolve({
  original,
  mine,
  apply,
  denied,
}: {
  original: CaseDetail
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
    <section className="space-y-3 rounded border p-3">
      <h2>
        {t('cases.conflict')} · v{latest.data.version}
      </h2>
      {keys.map((k) => (
        <fieldset key={k} className="min-w-0 border-t py-2">
          <legend>{k}</legend>
          <p className="whitespace-pre-wrap">
            {t('cases.original')}: {JSON.stringify(before[k])}
          </p>
          {(['latest', 'mine'] as const).map((side) => (
            <label key={side} className="block whitespace-pre-wrap">
              <input
                type="radio"
                name={'resolve-' + k}
                checked={answers[k] === side}
                onChange={() => select({ ...answers, [k]: side })}
              />{' '}
              {t(`cases.${side}`)}: {JSON.stringify(side === 'mine' ? mine[k] : current[k])}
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
