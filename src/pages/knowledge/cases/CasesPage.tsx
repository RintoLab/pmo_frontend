import { useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import {
  caseHabits,
  caseHistory,
  listCases,
  readCase,
  readOriginal,
  validFilter,
  type CaseFilter,
  type Original,
} from '@/api/cases'
import type { CaseActor, CaseDetail, CaseSource, Snapshot } from '@/api/caseContract'
import { labelCatalogue, type Label } from '@/api/labels'
import { WorkbenchLocation } from '@/components/layout/WorkbenchNavigation'
import { Button } from '@/components/ui/button'
import { useAsync } from '@/hooks/useAsync'
import { useT } from '@/i18n/context'
import { RequirementLabelFilter } from '@/pages/requirements/RequirementLabelFilter'
import { KnowledgeLoading } from '../KnowledgeUI'
import { LibraryPanel } from '../LibraryPanel'
import { statusKeys } from '../revisionStatus'
import { CaseEditor } from './CaseEditor'
import { CaseBack, Impact, Pages, ReadFailure, SessionBoundary } from './CaseUI'
import { casePath, habitPath, remember, useClearOnUnauthorized, usePosition, useRestoreFocus } from './navigation'

export function CasesPage({ create = false }: { create?: boolean }) {
  const { caseId, revisionId } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const t = useT()
  return (
    <SessionBoundary key={location.key}>
      <WorkbenchLocation
        ancestors={caseId || create ? [{ label: t('cases.title'), to: '/cases' }] : []}
        current={create ? t('cases.create') : (caseId ?? t('cases.title'))}
      />
      {caseId || create ? (
        <>
          <LibraryPanel />
          <article data-case-scroll className="min-h-0 flex-1 overflow-auto bg-card">
            <div className="mx-auto max-w-3xl space-y-4 px-4 py-6 [overflow-wrap:anywhere] sm:px-8">
              {caseId ? (
                <Reader id={caseId} rid={revisionId} />
              ) : (
                <CaseEditor
                  cancel={() => (location.state?.caseNavigation ? navigate(-1) : navigate('/cases', { replace: true }))}
                />
              )}
            </div>
          </article>
        </>
      ) : (
        <Catalogue />
      )}
    </SessionBoundary>
  )
}

function Catalogue() {
  const labels = useAsync(labelCatalogue, [])
  if (labels.status === 'error')
    return (
      <>
        <LibraryPanel />
        <ReadFailure error={labels.error} retry={labels.reload} />
      </>
    )
  return labels.status === 'success' ? <List labels={labels.data} /> : <KnowledgeLoading />
}

const initial: CaseFilter = { label_ids: [], label_match: 'all', q: '', workspace_id: '', issue_id: '' }

function List({ labels }: { labels: Label[] }) {
  const t = useT()
  const { key } = useLocation()
  const saved = usePosition()
  useRestoreFocus(true, 'new-case')
  const [filter, setFilter] = useState(saved?.filter ?? initial)
  const [query, search] = useState<CaseFilter | null>(saved?.filter ?? null)
  const [epoch, refresh] = useState(0)
  const scoped = filter.label_ids.length > 0
  const valid = validFilter(filter) && filter.label_ids.every((id) => labels.some((l) => l.id === id))
  function scope(patch: Partial<CaseFilter>) {
    const next = { ...filter, ...patch }
    setFilter(next)
    search(next)
    refresh((v) => v + 1)
  }
  return (
    <div className="space-y-4">
      <LibraryPanel>
        <div className="p-2">
          <RequirementLabelFilter
            candidates={labels}
            ids={filter.label_ids}
            emptyText={t(labels.length ? 'cases.scope' : 'cases.configure')}
            limit={32}
            mode={filter.label_match}
            onIds={(ids) => scope({ label_ids: ids, label_match: ids.length ? filter.label_match : 'all' })}
            onMode={(label_match) => scope({ label_match })}
          />
        </div>
      </LibraryPanel>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1>{t('cases.title')}</h1>
        <Button asChild variant="primary">
          <Link
            to="/cases/new"
            id="new-case"
            state={{ caseNavigation: true }}
            onClick={(e) => remember(key, e.currentTarget, { filter })}
          >
            {t('cases.create')}
          </Link>
        </Button>
      </header>
      <div className="flex flex-wrap items-center gap-2">
        {scoped && <strong>{filter.label_match.toUpperCase()}</strong>}
        {filter.label_ids.map((id) => {
          const l = labels.find((x) => x.id === id)
          return (
            <Button key={id} size="sm" onClick={() => scope({ label_ids: filter.label_ids.filter((v) => v !== id) })}>
              {l ? l.name + ': ' + l.value : t('requirements.labels.unavailable')} ×
            </Button>
          )
        })}
      </div>
      <form
        autoComplete="off"
        className="grid items-end gap-2 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault()
          scope({})
        }}
      >
        {(['q', 'workspace_id', 'issue_id'] as const).map((k) => (
          <label key={k} className="text-sm">
            {t(k === 'q' ? 'cases.keywords' : `cases.${k}`)}
            <input
              className="block w-full rounded border bg-background px-3 py-2"
              name={k}
              value={filter[k]}
              onChange={(e) => {
                setFilter({ ...filter, [k]: e.target.value })
                search(null)
              }}
            />
          </label>
        ))}
        <Button type="submit" disabled={!valid}>
          {t('cases.search')}
        </Button>
      </form>
      {!labels.length ? (
        <p>{t('cases.configure')}</p>
      ) : !scoped ? (
        <p>{t('cases.scope')}</p>
      ) : !valid ? (
        <p role="alert">{t('cases.invalidFilter')}</p>
      ) : (
        query && (
          <Pages
            key={epoch}
            prefix="cases-results"
            load={(cursor, signal) => listCases(query, cursor, signal)}
            empty={t('cases.empty')}
          >
            {(row, cursors) => (
              <li key={row.case_id}>
                <Link
                  className="block space-y-1 p-3 hover:bg-muted"
                  id={'cases-results-' + row.case_id}
                  to={casePath(row.case_id, row.revision_id)}
                  state={{ caseNavigation: true }}
                  onClick={(e) => remember(key, e.currentTarget, { filter: query, cursors })}
                >
                  <strong>
                    {row.subject} · v{row.version}
                  </strong>
                  <p>
                    {row.selected_summary} · {row.decision}
                  </p>
                  <span>
                    {t(`cases.${row.decision_kind}`)} · {row.decided_at ?? t('cases.unknown')}
                  </span>
                </Link>
              </li>
            )}
          </Pages>
        )
      )}
    </div>
  )
}

function Reader({ id, rid }: { id: string; rid?: string }) {
  const t = useT()
  const { state } = useLocation()
  const position = usePosition()
  const [target] = useState(rid ?? position?.returnRevision)
  const result = useAsync((signal) => readCase(id, target, signal), [id, target])
  const [editing, edit] = useState(false)
  if (result.status === 'error')
    return (
      <>
        <CaseBack />
        <ReadFailure error={result.error} retry={result.reload} />
      </>
    )
  if (result.status !== 'success') return <KnowledgeLoading />
  const row = result.data
  const current = row.revision_id === row.current_revision_id
  if (editing && current)
    return (
      <CaseEditor
        original={row}
        cancel={() => {
          edit(false)
          void result.reload()
        }}
      />
    )
  return (
    <>
      <CaseBack />
      {state?.unchanged === false && <p role="status">{t('cases.saved')}</p>}
      {state?.unchanged === true && <p role="status">{t('cases.unchanged')}</p>}
      <p>
        {id} · v{row.version} · {t(current ? 'cases.latest' : 'cases.historical')}
      </p>
      {current ? (
        <Button onClick={() => edit(true)}>{t('cases.edit')}</Button>
      ) : (
        <p>
          {t('cases.corrected')} · <Link to={'/cases/' + id}>{t('cases.latest')}</Link>
        </p>
      )}
      <SnapshotView value={row.snapshot} />
      <section>
        <p>
          {t('cases.registered')} · {actorName(row.registered_by)} · {row.registered_at} · {row.registered_via}
        </p>
        <p>
          {t('cases.authored')} · {actorName(row.authored_by)} · {row.authored_at} · {row.authored_via}
        </p>
        {row.change_note && (
          <p>
            {t('cases.change_note')} · {row.change_note}
          </p>
        )}
      </section>
      <References row={row} />
    </>
  )
}

function actorName(actor: CaseActor) {
  return actor.name + ' (' + actor.kind + ' · ' + actor.id + ')'
}

function SnapshotView({ value: s }: { value: Snapshot }) {
  const t = useT()
  return (
    <section className="space-y-3 whitespace-pre-wrap">
      <h1>{s.subject}</h1>
      <h2>
        {s.options.find((o) => o.key === s.selected_key)?.summary} · {s.decision}
      </h2>
      <p>
        {t(`cases.${s.decision_kind}`)} · {s.deciders.map(actorName).join(', ')} · {s.decided_at ?? t('cases.unknown')}
      </p>
      <p>{s.attribution_basis}</p>
      <p>{s.labels.map((l) => l.name + ': ' + l.value).join(' · ')}</p>
      <h3>{t('cases.background')}</h3>
      <p>{s.background}</p>
      <h3>{t('cases.conditions')}</h3>
      <p>{s.conditions}</p>
      <h3>{t('cases.options')}</h3>
      {s.options.map((o) => (
        <p key={o.key}>
          {o.key === s.selected_key && t('cases.selected_key') + ' · '}
          {o.summary} — {o.tradeoff}
        </p>
      ))}
      <h3>{t('cases.reasons')}</h3>
      {s.reasons.map((r) => (
        <p key={r.key}>
          {t(`cases.${r.kind}`)}
          {r.kind === 'stated' &&
            ' · ' +
              actorName(r.actor) +
              ' · ' +
              t('cases.source') +
              ' #' +
              (1 + s.sources.findIndex((x) => x.key === r.source_key))}
          {r.kind === 'inferred' && ' · ' + actorName(r.inferred_by)}
          {r.kind !== 'unknown' && ' — ' + r.text}
        </p>
      ))}
      <h3>{t('cases.sources')}</h3>
      {s.sources.map((source, i) => (
        <Source key={source.key} source={source} index={i + 1} />
      ))}
    </section>
  )
}

function Source({ source: s, index }: { source: CaseSource; index: number }) {
  const t = useT()
  const [open, toggle] = useState(false)
  return (
    <div className="space-y-1">
      <p>
        #{index} · {t(`cases.${s.kind}`)} · {t(`cases.${s.purpose}`)} — {s.summary}
      </p>
      {s.kind === 'discussion' && <p>{t('cases.noOriginal')}</p>}
      {s.kind === 'external' && (
        <p>
          {t('cases.reported')} · {s.record_key} · {s.record_version}
        </p>
      )}
      {s.kind === 'issue' && (
        <p>
          {t('cases.reported')} · {s.workspace_id} · {s.issue_id} ·
          {'comment_id' in s
            ? ' ' + t('cases.comment') + ' ' + s.comment_id + ' v' + s.comment_revision
            : ' v' + s.description_revision}
        </p>
      )}
      {'anchor' in s && <p>{s.anchor}</p>}
      {(s.kind === 'draft_book' || s.kind === 'document') && (
        <>
          <p>
            {s.kind === 'draft_book' && s.draft_book_id + ' v' + s.version + ' · '}
            {s.document_id} · {s.revision_id}
          </p>
          <Button size="sm" aria-expanded={open} onClick={() => toggle(!open)}>
            {t(open ? 'cases.close' : 'cases.openSource')}
          </Button>
          {open && <OriginalText source={s} />}
        </>
      )}
    </div>
  )
}

function OriginalText({ source }: { source: Original }) {
  const t = useT()
  const result = useAsync((signal) => readOriginal(source, signal), [source])
  useClearOnUnauthorized(result.error)
  if (result.status === 'error')
    return (
      <p role="alert">
        {t('cases.unavailable')} <Button onClick={result.reload}>{t('common.retry')}</Button>
      </p>
    )
  return result.status === 'success' ? <div className="whitespace-pre-wrap">{result.data}</div> : <KnowledgeLoading />
}

function References({ row }: { row: CaseDetail }) {
  const t = useT()
  const { key } = useLocation()
  return (
    <>
      <h2>{t('cases.reverse')}</h2>
      <Pages
        prefix="reverse"
        load={(cursor, signal) => caseHabits(row.case_id, row.revision_id, cursor, signal)}
        empty={t('cases.none')}
      >
        {(ref, cursors) => (
          <li key={ref.habit_revision_id} className="py-3">
            <Link
              id={'reverse-' + ref.habit_revision_id}
              to={habitPath(ref.habit_id, ref.habit_revision_id)}
              state={{ caseNavigation: true }}
              onClick={(e) => remember(key, e.currentTarget, { cursors, returnRevision: row.revision_id })}
            >
              {ref.habit_subject ?? ref.habit_id} · v{ref.content_seq}
            </Link>
            {' · '}
            {t(ref.archived_at ? 'knowledge.archived' : statusKeys[ref.classification])}
            <Impact row={ref} />
          </li>
        )}
      </Pages>
      <h2>{t('cases.history')}</h2>
      <Pages
        prefix="history"
        load={(cursor, signal) => caseHistory(row.case_id, cursor, signal)}
        empty={t('cases.denied')}
      >
        {(item, cursors) => (
          <li key={item.revision_id} className="py-3">
            <Link
              id={'history-' + item.revision_id}
              to={casePath(item.case_id, item.revision_id)}
              state={{ caseNavigation: true }}
              onClick={(e) => remember(key, e.currentTarget, { cursors, returnRevision: row.revision_id })}
              aria-current={item.revision_id === row.revision_id ? 'page' : undefined}
            >
              v{item.version} · {actorName(item.authored_by)} · {item.authored_at}
            </Link>
            {item.change_note && <p>{item.change_note}</p>}
          </li>
        )}
      </Pages>
    </>
  )
}
