import type { ReactNode } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { problemText } from './caseDisplay'
import type { CaseActor, Snapshot } from '@/api/caseContract'
import type { Label } from '@/api/labels'
import { Button } from '@/components/ui/button'
import { useT } from '@/i18n/context'
import { RequirementLabelFilter } from '@/pages/requirements/RequirementLabelFilter'
import { fieldId, locators, option, reason, source, type Draft, type Issues } from './editor'

const control = 'case-input mt-1'
const section = 'min-w-0 space-y-3'
const entry = 'min-w-0 space-y-3 rounded-lg border border-border p-3 sm:p-4'
const legend = 'font-semibold text-heading'
type FieldProps = { path: string; label: string; errors: Issues }
function Field({ path, label, errors, children }: FieldProps & { children: ReactNode }) {
  return (
    <div id={fieldId(path)} tabIndex={-1}>
      <label className="block font-medium">
        {label}
        {children}
      </label>
      <Problem path={path} errors={errors} />
    </div>
  )
}

export function Problem({ path, errors }: Pick<FieldProps, 'path' | 'errors'>) {
  const t = useT()
  return (
    errors[path] && (
      <span id={fieldId(path) + '-error'} className="text-sm text-destructive">
        {problemText(t, errors[path])}
      </span>
    )
  )
}

export function TextField(props: FieldProps & { value: string; onChange: (s: string) => void; long?: boolean }) {
  const { value, path, errors, long, onChange } = props
  const attrs = {
    value,
    name: path,
    className: control,
    'aria-invalid': !!errors[path],
    'aria-describedby': errors[path] ? fieldId(path) + '-error' : undefined,
  }
  return (
    <Field {...props}>
      {long ? (
        <textarea {...attrs} rows={path === 'subject' ? 1 : 3} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input {...attrs} onChange={(e) => onChange(e.target.value)} />
      )}
    </Field>
  )
}

type Entry<T extends string> = readonly [T, string]
function Choice<T extends string>(
  props: FieldProps & { value: string; items: readonly Entry<T>[]; onChange: (s: T) => void }
) {
  const t = useT()
  return (
    <Field {...props}>
      <select
        className={control}
        value={props.value}
        name={props.path}
        aria-invalid={!!props.errors[props.path]}
        aria-describedby={props.errors[props.path] ? fieldId(props.path) + '-error' : undefined}
        onChange={(e) => {
          const item = props.items.find(([key]) => key === e.target.value)
          if (item) props.onChange(item[0])
        }}
      >
        <option value="" disabled>
          {t('cases.choose')}
        </option>
        {props.items.map(([key, text]) => (
          <option key={key} value={key}>
            {text}
          </option>
        ))}
      </select>
    </Field>
  )
}

function replace<T>(rows: T[], i: number, item: T) {
  return rows.map((v, index) => (index === i ? item : v))
}

export function CaseFields({
  value: d,
  update,
  labels,
  actors,
  errors,
  original,
  myself,
}: {
  value: Draft
  update: (patch: Partial<Draft>) => void
  labels: Label[]
  actors: CaseActor[]
  errors: Issues
  original?: Snapshot
  myself: CaseActor
}) {
  const t = useT()
  const modes = ['human', 'agent', 'joint'] as const
  const kinds = ['discussion', 'issue', 'comment', 'draft_book', 'document', 'external'] as const
  const purposes = ['conditions', 'options', 'decision'] as const
  const types = ['stated', 'inferred', 'unknown'] as const
  const eligible = actors.filter((a) => d.decision_kind === 'joint' || d.decision_kind === a.kind)
  function setPeople(ids: string[]) {
    update({ decider_ids: ids, reasons: d.reasons.map((r) => (ids.includes(r.actor_id) ? r : { ...r, actor_id: '' })) })
  }
  function focusEntry(path: 'options' | 'sources' | 'reasons', index: number) {
    requestAnimationFrame(() => {
      const row = document.getElementById(fieldId(path + '.' + index))
      row?.querySelector<HTMLElement>('textarea,select')?.focus()
    })
  }
  function count(path: 'options' | 'sources' | 'reasons', add: () => void) {
    return (
      <>
        <Problem path={path} errors={errors} />
        <Button
          variant="ghost"
          size="sm"
          className="text-primary"
          disabled={d[path].length >= 12}
          onClick={() => {
            add()
            focusEntry(path, d[path].length)
          }}
        >
          <Plus aria-hidden />
          {t('cases.add')} · {t(`cases.${path}`)}
        </Button>
      </>
    )
  }
  return (
    <>
      <div tabIndex={-1} id={fieldId('label_ids')}>
        <RequirementLabelFilter
          candidates={labels}
          ids={d.label_ids}
          mode="all"
          limit={32}
          hideMode
          emptyText={t(labels.length ? 'cases.scope' : 'cases.configure')}
          onMode={() => {}}
          onIds={(label_ids) => update({ label_ids })}
        />
        <Problem path="label_ids" errors={errors} />
      </div>
      {(['subject', 'background', 'conditions'] as const).map((key) => (
        <TextField
          key={key}
          path={key}
          label={t(`cases.${key}`)}
          errors={errors}
          long
          value={d[key]}
          onChange={(value) => update({ [key]: value })}
        />
      ))}
      <fieldset className={section} tabIndex={-1} id={fieldId('options')}>
        <legend className={legend}>{t('cases.options')}</legend>
        {d.options.map((o, i) => (
          <div className={entry} key={o.key} id={fieldId('options.' + i)} tabIndex={-1}>
            <Problem path={'options.' + i + '.key'} errors={errors} />
            {(['summary', 'tradeoff'] as const).map((k) => (
              <TextField
                key={k}
                path={'options.' + i + '.' + k}
                label={t(`cases.${k}`) + ' ' + (i + 1)}
                errors={errors}
                long
                value={o[k]}
                onChange={(v) => update({ options: replace(d.options, i, { ...o, [k]: v }) })}
              />
            ))}
            <Button
              size="sm"
              variant="ghost"
              aria-label={t('cases.removeRow', { row: t('cases.optionRow', { n: i + 1 }) })}
              disabled={d.options.length === 1}
              onClick={() => {
                focusEntry('options', Math.min(i, d.options.length - 2))
                update({
                  options: d.options.filter((x) => x.key !== o.key),
                  selected_key: d.selected_key === o.key ? '' : d.selected_key,
                })
              }}
            >
              <Trash2 aria-hidden />
              {t('cases.remove')}
            </Button>
          </div>
        ))}
        {count('options', () => update({ options: [...d.options, option()] }))}
      </fieldset>
      <Choice
        path="selected_key"
        label={t('cases.selected_key')}
        errors={errors}
        value={d.selected_key}
        items={d.options.map((o, i) => [o.key, i + 1 + ' · ' + o.summary])}
        onChange={(selected_key) => update({ selected_key })}
      />
      <TextField
        path="decision"
        label={t('cases.decision')}
        errors={errors}
        long
        value={d.decision}
        onChange={(decision) => update({ decision })}
      />
      <TextField
        path="decided_at"
        label={t('cases.decided_at') + ' · ' + t('cases.timeHelp')}
        errors={errors}
        value={d.decided_at}
        onChange={(decided_at) => update({ decided_at })}
      />
      <h2 className="border-t border-border pt-5">{t('cases.decisionGroup')}</h2>
      <p className="text-muted-foreground">{t('cases.attributionHint')}</p>
      <Choice
        path="decision_kind"
        label={t('cases.decisionType')}
        errors={errors}
        value={d.decision_kind}
        items={modes.map((k) => [k, t(`cases.${k}`)] as const)}
        onChange={(decision_kind) =>
          update({
            decision_kind,
            decider_ids: [],
            attribution_basis: '',
            reasons: d.reasons.map((r) => ({ ...r, actor_id: '' })),
          })
        }
      />
      <fieldset
        className="min-w-0"
        id={fieldId('decider_ids')}
        tabIndex={-1}
        aria-describedby={errors.decider_ids ? fieldId('decider_ids') + '-error' : undefined}
      >
        <legend className={legend}>{t('cases.deciders')}</legend>
        {!eligible.length && (
          <p className="text-muted-foreground">{t(d.decision_kind ? 'cases.noActor' : 'cases.choose')}</p>
        )}
        <div className="mt-1 max-h-60 divide-y divide-border overflow-y-auto rounded-lg border border-border empty:hidden">
          {eligible.map((a) => (
            <label className="case-check px-3 hover:bg-muted has-checked:bg-primary-soft" key={a.id}>
              <input
                type="checkbox"
                checked={d.decider_ids.includes(a.id)}
                onChange={(e) =>
                  setPeople(e.target.checked ? [...d.decider_ids, a.id] : d.decider_ids.filter((id) => id !== a.id))
                }
              />{' '}
              <span>
                <bdi>{a.name}</bdi> · {t(a.kind === 'human' ? 'cases.whoHuman' : 'cases.whoAgent')}
                <code className="block text-xs text-muted-foreground">{a.id}</code>
              </span>
            </label>
          ))}
        </div>
        <Problem path="decider_ids" errors={errors} />
      </fieldset>
      <TextField
        path="attribution_basis"
        label={t('cases.attribution_basis')}
        errors={errors}
        long
        value={d.attribution_basis}
        onChange={(attribution_basis) => update({ attribution_basis })}
      />
      <fieldset className={section} id={fieldId('reasons')} tabIndex={-1}>
        <legend className="case-legend">{t('cases.reasonGroup')}</legend>
        {d.reasons.map((r, i) => {
          const set = (patch: Partial<typeof r>) => update({ reasons: replace(d.reasons, i, { ...r, ...patch }) })
          const path = 'reasons.' + i + '.'
          const prior = original?.reasons.find((x) => x.key === r.key)
          return (
            <div className={entry} key={r.key} id={fieldId('reasons.' + i)} tabIndex={-1}>
              <Problem path={path + 'key'} errors={errors} />
              <Choice
                path={path + 'kind'}
                label={t('cases.reasonRow', { n: i + 1 }) + ' · ' + t('cases.reviewKind')}
                errors={errors}
                items={types.map((k) => [k, t(`cases.${k}`)] as const)}
                value={r.kind}
                onChange={(kind) => set({ ...reason(r.key), kind })}
              />
              {r.kind === 'unknown' && <p className="text-muted-foreground">{t('cases.reasonUnknown')}</p>}
              {r.kind === 'stated' && (
                <>
                  <Choice
                    path={path + 'actor_id'}
                    label={t('cases.speaker')}
                    errors={errors}
                    value={r.actor_id}
                    items={actors.filter((a) => d.decider_ids.includes(a.id)).map((a) => [a.id, a.name + ' · ' + a.id])}
                    onChange={(actor_id) => set({ actor_id })}
                  />
                  <Choice
                    path={path + 'source_key'}
                    label={t('cases.source')}
                    errors={errors}
                    value={r.source_key}
                    items={d.sources.map((s, index) => [s.key, index + 1 + ' · ' + s.summary])}
                    onChange={(source_key) => set({ source_key })}
                  />
                </>
              )}
              {r.kind === 'inferred' && (
                <p>
                  {t('cases.inferred')} ·{' '}
                  {prior?.kind === 'inferred' && prior.text === r.text.trim() ? prior.inferred_by.name : myself.name}
                </p>
              )}
              {(r.kind === 'stated' || r.kind === 'inferred') && (
                <TextField
                  path={path + 'text'}
                  label={t('cases.text')}
                  errors={errors}
                  long
                  value={r.text}
                  onChange={(text) => set({ text })}
                />
              )}
              <Button
                size="sm"
                variant="ghost"
                aria-label={t('cases.removeRow', { row: t('cases.reasonRow', { n: i + 1 }) })}
                disabled={d.reasons.length === 1}
                onClick={() => {
                  focusEntry('reasons', Math.min(i, d.reasons.length - 2))
                  update({ reasons: d.reasons.filter((x) => x.key !== r.key) })
                }}
              >
                <Trash2 aria-hidden />
                {t('cases.remove')}
              </Button>
            </div>
          )
        })}
        {count('reasons', () => update({ reasons: [...d.reasons, reason()] }))}
      </fieldset>
      <fieldset className={section} id={fieldId('sources')} tabIndex={-1}>
        <legend className="case-legend">{t('cases.sources')}</legend>
        <p className="text-muted-foreground">{t('cases.privacy')}</p>
        {d.sources.map((s, i) => {
          const set = (patch: Partial<typeof s>) => update({ sources: replace(d.sources, i, { ...s, ...patch }) })
          const path = 'sources.' + i + '.'
          return (
            <div className={entry} key={s.key} id={fieldId('sources.' + i)} tabIndex={-1}>
              <Problem path={path + 'key'} errors={errors} />
              <Choice
                path={path + 'kind'}
                label={t('cases.sourceRow', { n: i + 1 }) + ' · ' + t('cases.sourceKind')}
                errors={errors}
                value={s.kind}
                items={kinds.map((k) => [k, t(`cases.${k}`)] as const)}
                onChange={(kind) =>
                  update({
                    sources: replace(d.sources, i, { ...source(s.key), kind, summary: s.summary, purpose: s.purpose }),
                  })
                }
              />
              <Choice
                path={path + 'purpose'}
                label={t('cases.purpose')}
                errors={errors}
                value={s.purpose}
                items={purposes.map((k) => [k, t(`cases.${k}`)] as const)}
                onChange={(purpose) => set({ purpose })}
              />
              <TextField
                path={path + 'summary'}
                label={t('cases.summary')}
                errors={errors}
                long
                value={s.summary}
                onChange={(summary) => set({ summary })}
              />
              {locators[s.kind].map((k) => (
                <TextField
                  key={k}
                  path={path + k}
                  label={t(`cases.${k}`)}
                  errors={errors}
                  long={k === 'record_key' || k === 'record_version'}
                  value={s[k] ?? ''}
                  onChange={(v) => set({ [k]: v })}
                />
              ))}
              {s.kind !== 'discussion' && (
                <TextField
                  path={path + 'anchor'}
                  label={t('cases.anchor')}
                  long
                  errors={errors}
                  value={s.anchor}
                  onChange={(anchor) => set({ anchor })}
                />
              )}
              <Button
                size="sm"
                variant="ghost"
                aria-label={t('cases.removeRow', { row: t('cases.sourceRow', { n: i + 1 }) })}
                disabled={d.sources.length === 1}
                onClick={() => {
                  focusEntry('sources', Math.min(i, d.sources.length - 2))
                  update({
                    sources: d.sources.filter((x) => x.key !== s.key),
                    reasons: d.reasons.map((r) => (r.source_key === s.key ? { ...r, source_key: '' } : r)),
                  })
                }}
              >
                <Trash2 aria-hidden />
                {t('cases.remove')}
              </Button>
            </div>
          )
        })}
        {count('sources', () => update({ sources: [...d.sources, source()] }))}
      </fieldset>
    </>
  )
}
