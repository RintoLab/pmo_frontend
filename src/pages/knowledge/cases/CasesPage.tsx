import { useContext, useLayoutEffect, useRef, useState } from 'react'
import { Filter, PencilLine, Plus, Search, X } from 'lucide-react'
import { WorkbenchContext } from '@/components/layout/WorkbenchContext'
import { Badge } from '@/components/ui/badge'
import './cases.css'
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
import { KnowledgeLoading, TimeStamp } from '../KnowledgeUI'
import { LibraryPanel } from '../LibraryPanel'
import { statusKeys } from '../revisionStatus'
import { CaseEditor } from './CaseEditor'
import { CaseBack, Decision, Impact, Pages, ReadFailure, SessionBoundary } from './CaseUI'
import { shortId } from './caseDisplay'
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
        current={create ? t('cases.create') : caseId ? shortId(caseId) : t('cases.title')}
      />
      {caseId || create ? (
        <>
          <LibraryPanel />
          <article data-case-scroll className="min-h-0 flex-1 overflow-auto bg-card">
            <div className="case-page mx-auto max-w-3xl space-y-4 px-4 py-5 text-sm leading-relaxed [overflow-wrap:anywhere] sm:px-8 sm:py-8">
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
  const workbench = useContext(WorkbenchContext)
  const scopePanel = useRef<HTMLDivElement>(null)
  const filters = useRef<HTMLButtonElement>(null)
  const choose = useRef<HTMLButtonElement>(null)
  const opener = useRef<'filters' | 'choose' | null>(null)
  // The drawer also opens from the page. Its original CTA can disappear
  // after the first selection; in that case return to the filter control.
  useLayoutEffect(() => {
    if (!opener.current || workbench?.mobilePanelOpen) return
    if (!workbench?.panelOpen) {
      const trigger = opener.current === 'choose' ? (choose.current ?? filters.current) : filters.current
      trigger?.focus()
    }
    opener.current = null
  }, [workbench?.mobilePanelOpen, workbench?.panelOpen])
  useRestoreFocus(true, 'new-case')
  const [filter, setFilter] = useState(saved?.filter ?? initial)
  const [query, search] = useState<CaseFilter | null>(saved?.filter ?? null)
  const [epoch, refresh] = useState(0)
  const scoped = filter.label_ids.length > 0
  const valid = validFilter(filter) && filter.label_ids.every((id) => labels.some((l) => l.id === id))
  function removeLabel(id: string) {
    const remaining = filter.label_ids.filter((v) => v !== id)
    scope({ label_ids: remaining, label_match: remaining.length ? filter.label_match : 'all' })
    workbench?.focusPanelToggle()
  }
  function scope(patch: Partial<CaseFilter>) {
    const next = { ...filter, ...patch }
    setFilter(next)
    search(next)
    refresh((v) => v + 1)
  }
  return (
    <div className="case-page mx-auto max-w-[1030px] space-y-4 text-sm [overflow-wrap:anywhere] lg:px-4 lg:py-3">
      <LibraryPanel>
        <div ref={scopePanel} className="case-page border-t border-border p-3">
          <RequirementLabelFilter
            candidates={labels}
            ids={filter.label_ids}
            emptyText={t(labels.length ? 'cases.scope' : 'cases.configure')}
            limit={32}
            mode={filter.label_match}
            onIds={(ids) => scope({ label_ids: ids, label_match: ids.length ? filter.label_match : 'all' })}
            onMode={(label_match) => scope({ label_match })}
          />
          {filter.label_ids.length === 1 && (
            <strong className="mt-2 block text-xs">{filter.label_match.toUpperCase()}</strong>
          )}
          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">{t('cases.scopeHint')}</p>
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
            <Plus aria-hidden />
            {t('cases.create')}
          </Link>
        </Button>
      </header>
      <p className="text-muted-foreground">{t('cases.listHint')}</p>
      {!workbench?.panelOpen && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            ref={filters}
            onClick={() => {
              opener.current = 'filters'
              workbench?.showPanel()
            }}
            aria-controls="workbench-context"
            aria-expanded={false}
          >
            <Filter aria-hidden />
            {t('cases.filter')}
          </Button>
          {scoped && <strong className="text-xs">{filter.label_match.toUpperCase()}</strong>}
          {filter.label_ids.map((id) => {
            const label = labels.find((x) => x.id === id)
            const caption = label ? label.name + ': ' + label.value : t('requirements.labels.unavailable')
            return (
              <Button
                key={id}
                size="sm"
                variant="ghost"
                className="max-w-full rounded-full bg-primary-soft text-primary"
                aria-label={t('requirements.labels.remove', { label: caption })}
                onClick={() => removeLabel(id)}
              >
                {caption}
                <X aria-hidden />
              </Button>
            )
          })}
        </div>
      )}
      <form
        autoComplete="off"
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault()
          scope({})
        }}
      >
        <div className="flex gap-2">
          <input
            type="search"
            className="case-input flex-1"
            name="q"
            value={filter.q}
            aria-label={t('cases.keywords')}
            placeholder={t('cases.searchPlaceholder')}
            onChange={(e) => {
              setFilter({ ...filter, q: e.target.value })
              search(null)
            }}
          />
          <Button type="submit" disabled={!valid}>
            <Search aria-hidden />
            <span className="max-[480px]:sr-only">{t('cases.search')}</span>
          </Button>
        </div>
        <details open={!!(saved?.filter?.workspace_id || saved?.filter?.issue_id) || undefined}>
          <summary className="cursor-pointer py-1 text-sm text-primary">
            {t('cases.byIssue')}
            {(filter.workspace_id || filter.issue_id) && (
              <span>
                {' '}
                · {filter.workspace_id} / {filter.issue_id}
              </span>
            )}
          </summary>
          <div className="grid gap-2 sm:grid-cols-2">
            {(['workspace_id', 'issue_id'] as const).map((k) => (
              <label key={k} className="text-sm">
                {t(`cases.${k}`)}
                <input
                  className="case-input mt-1"
                  name={k}
                  value={filter[k]}
                  onChange={(e) => {
                    setFilter({ ...filter, [k]: e.target.value })
                    search(null)
                  }}
                />
              </label>
            ))}
          </div>
        </details>
      </form>
      {!labels.length ? (
        <p>{t('cases.configure')}</p>
      ) : !scoped ? (
        <div className="space-y-3 rounded-lg border border-border bg-card px-3 py-9 text-center">
          <h2>{t('cases.scope')}</h2>
          <Button
            ref={choose}
            aria-controls="workbench-context"
            aria-expanded={workbench?.panelOpen}
            onClick={() => {
              if (!workbench?.panelOpen) opener.current = 'choose'
              workbench?.showPanel()
              requestAnimationFrame(() =>
                scopePanel.current?.querySelector<HTMLButtonElement>('button[aria-expanded]')?.focus()
              )
            }}
          >
            {t('cases.scopeAction')}
          </Button>
        </div>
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
                  className="group block space-y-1.5 p-3 text-inherit outline-offset-[-3px] hover:bg-muted focus-visible:outline-ring sm:px-4"
                  id={'cases-results-' + row.case_id}
                  to={casePath(row.case_id, row.revision_id)}
                  state={{ caseNavigation: true }}
                  onClick={(e) => remember(key, e.currentTarget, { filter: query, cursors })}
                >
                  <span className="flex flex-wrap items-center gap-2">
                    <code title={row.case_id} className="text-muted-foreground">
                      {shortId(row.case_id)} · v{row.version}
                    </code>
                    <Badge variant="muted">{t(`cases.${row.decision_kind}`)}</Badge>
                    {row.decided_at ? (
                      <TimeStamp className="ml-auto whitespace-normal" value={row.decided_at} />
                    ) : (
                      <span className="ml-auto text-xs text-muted-foreground">{t('cases.decisionTimeUnknown')}</span>
                    )}
                  </span>
                  <strong className="block text-base text-heading group-hover:text-primary">{row.subject}</strong>
                  <Decision summary={row.selected_summary} decision={row.decision} />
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
      <div className="flex flex-wrap items-center justify-between gap-2">
        <CaseBack />
        <Button
          variant="ghost"
          onClick={() => {
            const history = document.getElementById('history')
            history?.focus()
            history?.scrollIntoView({ block: 'nearest' })
          }}
        >
          {t('cases.history')}
        </Button>
        {current ? (
          <Button onClick={() => edit(true)}>
            <PencilLine aria-hidden />
            {t('cases.edit')}
          </Button>
        ) : (
          <Link className="text-primary underline" to={'/cases/' + id}>
            {t('cases.latest')}
          </Link>
        )}
      </div>
      {state?.unchanged !== undefined && (
        <p role="status" className="text-success">
          {t(state.unchanged ? 'cases.unchanged' : 'cases.saved')}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <code title={id} className="text-muted-foreground">
          {t('cases.caseVersion', { id: shortId(id), version: row.version })}
        </code>
        <Badge variant={current ? 'muted' : 'warning'}>{t(current ? 'cases.latest' : 'cases.historical')}</Badge>
        {row.snapshot.decided_at ? (
          <TimeStamp value={row.snapshot.decided_at} className="whitespace-normal" />
        ) : (
          <span className="text-xs text-muted-foreground">{t('cases.decisionTimeUnknown')}</span>
        )}
      </div>
      {!current && <p className="text-sm text-warning">{t('cases.corrected')}</p>}
      <SnapshotView value={row.snapshot} />
      <dl className="case-facts border-t border-border pt-4">
        <dt>{t('cases.registered')}</dt>
        <dd>
          <Audit actor={row.registered_by} time={row.registered_at} channel={row.registered_via} />
        </dd>
        <dt>{t('cases.authored')}</dt>
        <dd>
          <Audit actor={row.authored_by} time={row.authored_at} channel={row.authored_via} />
        </dd>
        {row.change_note && (
          <>
            <dt>{t('cases.change_note')}</dt>
            <dd className="whitespace-pre-wrap">{row.change_note}</dd>
          </>
        )}
        <dt>{t('cases.identity')}</dt>
        <dd className="font-mono text-xs">{id}</dd>
      </dl>
      <References row={row} />
    </>
  )
}

function Identity({ actor }: { actor: CaseActor }) {
  const t = useT()
  return (
    <span>
      <bdi>{actor.name}</bdi> · {t(actor.kind === 'human' ? 'cases.whoHuman' : 'cases.whoAgent')}{' '}
      <code className="text-muted-foreground" title={actor.id} aria-label={actor.id}>
        {shortId(actor.id)}
      </code>
    </span>
  )
}

function Audit({ actor, time, channel }: { actor: CaseActor; time: string; channel: string }) {
  const t = useT()
  return (
    <div>
      <Identity actor={actor} />
      <p className="text-xs text-muted-foreground">
        <TimeStamp value={time} className="whitespace-normal" /> · {channel === 'mcp' ? 'MCP' : t('cases.channelWeb')}
      </p>
    </div>
  )
}

function SnapshotView({ value: s }: { value: Snapshot }) {
  const t = useT()
  return (
    <section className="space-y-4">
      <h1>{s.subject}</h1>
      <div className="case-note space-y-1.5">
        <p className="text-base font-semibold">
          <Decision
            summary={s.options.find((o) => o.key === s.selected_key)?.summary ?? s.decision}
            decision={s.decision}
          />
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Badge>{t(`cases.${s.decision_kind}`)}</Badge>
          {s.deciders.map((actor) => (
            <Identity key={actor.id} actor={actor} />
          ))}
        </div>
        <p className="whitespace-pre-wrap">{s.attribution_basis}</p>
      </div>
      <dl className="case-facts">
        <dt>{t('cases.background')}</dt>
        <dd className="whitespace-pre-wrap">{s.background}</dd>
        <dt>{t('cases.conditions')}</dt>
        <dd className="whitespace-pre-wrap">{s.conditions}</dd>
        <dt>{t('cases.options')}</dt>
        <dd className="space-y-2">
          {s.options.map((o) => (
            <p key={o.key} className="whitespace-pre-wrap">
              {o.key === s.selected_key && (
                <Badge variant="accent" className="mr-1">
                  {t('cases.selected_key')}
                </Badge>
              )}
              {o.summary} — {o.tradeoff}
            </p>
          ))}
        </dd>
        <dt>{t('cases.reasons')}</dt>
        <dd className="space-y-2">
          {s.reasons.map((r) => (
            <p key={r.key} className="whitespace-pre-wrap">
              <Badge variant={r.kind === 'inferred' ? 'warning' : 'muted'} className="mr-1">
                {t(`cases.${r.kind}`)}
              </Badge>
              {r.kind === 'stated' && (
                <>
                  <Identity actor={r.actor} /> · {t('cases.source')} #
                  {1 + s.sources.findIndex((x) => x.key === r.source_key)}
                </>
              )}
              {r.kind === 'inferred' && <Identity actor={r.inferred_by} />}
              {r.kind !== 'unknown' && ' — ' + r.text}
            </p>
          ))}
        </dd>
        <dt>{t('cases.sources')}</dt>
        <dd className="space-y-3">
          {s.sources.map((source, i) => (
            <Source key={source.key} source={source} index={i + 1} />
          ))}
        </dd>
        <dt>{t('cases.labels')}</dt>
        <dd className="flex flex-wrap gap-1">
          {s.labels.map((l) => (
            <Badge key={l.id} variant="accent" className="rounded-full px-2 text-xs whitespace-normal">
              {l.name}: {l.value}
            </Badge>
          ))}
        </dd>
      </dl>
    </section>
  )
}

function Source({ source: s, index }: { source: CaseSource; index: number }) {
  const t = useT()
  const [open, toggle] = useState(false)
  return (
    <div className="space-y-1 whitespace-pre-wrap">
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
          <div className="text-xs text-muted-foreground">
            {s.kind === 'draft_book' && (
              <p>
                {t('cases.draft_book_id')}: {s.draft_book_id} · v{s.version}
              </p>
            )}
            <p>
              {t('cases.document_id')}: {s.document_id}
            </p>
            <p>
              {t('cases.revision_id')}: {s.revision_id}
            </p>
          </div>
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
  return result.status === 'success' ? (
    <div className="case-note whitespace-pre-wrap">{result.data}</div>
  ) : (
    <KnowledgeLoading />
  )
}

function References({ row }: { row: CaseDetail }) {
  const t = useT()
  const { key } = useLocation()
  return (
    <>
      <h2 className="border-t border-border pt-4">{t('cases.reverse')}</h2>
      <Pages
        prefix="reverse"
        load={(cursor, signal) => caseHabits(row.case_id, row.revision_id, cursor, signal)}
        empty={t('cases.none')}
      >
        {(ref, cursors) => (
          <li key={ref.habit_revision_id} className="py-3">
            <Link
              className="font-medium text-primary underline underline-offset-3"
              id={'reverse-' + ref.habit_revision_id}
              to={habitPath(ref.habit_id, ref.habit_revision_id)}
              state={{ caseNavigation: true }}
              onClick={(e) => remember(key, e.currentTarget, { cursors, returnRevision: row.revision_id })}
            >
              {ref.habit_subject ?? ref.habit_id} · v{ref.content_seq}
            </Link>{' '}
            <Badge
              variant={
                ref.archived_at
                  ? 'muted'
                  : ref.classification === 'current_pending'
                    ? 'warning'
                    : ref.classification === 'current_confirmed'
                      ? 'success'
                      : 'muted'
              }
            >
              {t(ref.archived_at ? 'knowledge.archived' : statusKeys[ref.classification])}
            </Badge>
            <Impact row={ref} />
          </li>
        )}
      </Pages>
      <h2 className="border-t border-border pt-4">{t('cases.history')}</h2>
      <Pages
        prefix="history"
        load={(cursor, signal) => caseHistory(row.case_id, cursor, signal)}
        empty={t('cases.denied')}
      >
        {(item, cursors) => (
          <li key={item.revision_id} className="py-3">
            <Link
              className="flex flex-wrap items-center gap-2 rounded px-2 py-1 text-foreground hover:bg-muted aria-current:bg-primary-soft"
              id={'history-' + item.revision_id}
              to={casePath(item.case_id, item.revision_id)}
              state={{ caseNavigation: true }}
              onClick={(e) => remember(key, e.currentTarget, { cursors, returnRevision: row.revision_id })}
              aria-current={item.revision_id === row.revision_id ? 'page' : undefined}
            >
              <strong className="text-primary underline">v{item.version}</strong>
              <Identity actor={item.authored_by} />
              <TimeStamp className="whitespace-normal" value={item.authored_at} />
            </Link>
            {item.change_note && <p>{item.change_note}</p>}
          </li>
        )}
      </Pages>
    </>
  )
}
