import { Link, useLocation } from 'react-router-dom'
import { useHabitEvidence } from './useHabitEvidence'
import type { RevisionSnapshot } from '@/api/knowledge'
import { useT } from '@/i18n/context'
import { KnowledgeLoading } from '../KnowledgeUI'
import { Badge } from '@/components/ui/badge'
import { Decision, Impact, ReadFailure } from './CaseUI'
import { shortId } from './caseDisplay'
import { casePath, remember, usePosition, useRestoreFocus } from './navigation'

type Evidence = ReturnType<typeof useHabitEvidence>

export function EvidenceSection({ evidence, side }: { evidence: Evidence; side: 'candidate' | 'base' }) {
  const t = useT()
  const { key } = useLocation()
  const { changed, parent } = evidence
  const rows = side === 'candidate' ? evidence.current : evidence.previous
  const prefix = 'evidence-' + side
  useRestoreFocus(rows.status === 'success' && !evidence.forbidden, prefix)
  if (evidence.forbidden && rows.error?.status !== 401) return <p role="alert">{t('cases.denied')}</p>
  return (
    <section
      id={prefix}
      tabIndex={-1}
      aria-label={t('cases.basis')}
      className="py-1 text-sm [overflow-wrap:anywhere] focus-visible:outline-ring"
    >
      <h3 className="m-0 flex flex-wrap items-center gap-2 font-sans text-sm tracking-normal">
        {t('cases.basis')}
        {parent && (
          <span className="text-xs font-normal text-warning" role="status">
            {changed ? t(changed.size ? 'knowledge.reader.changed' : 'cases.same') : t('cases.checking')}
          </span>
        )}
      </h3>
      {rows.status === 'error' ? (
        <ReadFailure error={rows.error} retry={rows.reload} />
      ) : rows.status !== 'success' ? (
        <KnowledgeLoading />
      ) : !rows.data.length ? (
        <p>{t('cases.none')}</p>
      ) : (
        <div className="divide-y divide-border pl-3">
          {rows.data.map((row) => (
            <article key={row.case_id} className="space-y-1.5 py-3 leading-relaxed">
              <Link
                className="font-semibold text-primary underline underline-offset-3 focus-visible:outline-ring"
                id={prefix + '-' + row.case_id}
                to={casePath(row.case_id, row.case_revision_id)}
                state={{ caseNavigation: true }}
                onClick={(event) => remember(key, event.currentTarget, { side, returnRevision: evidence.rid })}
              >
                {t('cases.caseVersion', { id: shortId(row.case_id), version: row.case_version })}　{row.case_subject}
              </Link>
              {changed && (
                <Badge className="ml-1 whitespace-normal" variant={changed.has(row.case_id) ? 'warning' : 'muted'}>
                  {t(changed.has(row.case_id) ? 'knowledge.reader.changed' : 'cases.same')}
                </Badge>
              )}
              {row.case_current_revision_id !== row.case_revision_id && (
                <p className="text-xs text-warning">{t('cases.corrected')}</p>
              )}
              <p className="whitespace-pre-wrap text-muted-foreground">{row.conditions}</p>
              <p>
                <Decision summary={row.selected_summary} decision={row.decision} />
              </p>
              <Impact row={row} />
            </article>
          ))}
        </div>
      )}
    </section>
  )
}

export function SingleEvidence({ id, revision }: { id: string; revision: RevisionSnapshot }) {
  const t = useT()
  const evidence = useHabitEvidence(id, revision)
  const position = usePosition()
  return (
    <>
      <EvidenceSection evidence={evidence} side="candidate" />
      {evidence.parent && (
        <details open={position?.side === 'base' || evidence.changed?.size ? true : undefined}>
          <summary className="cursor-pointer py-2 text-sm font-medium focus-visible:outline-ring">
            {t('cases.compare')} · <code title={evidence.parent}>{shortId(evidence.parent)}</code>
          </summary>
          <EvidenceSection evidence={evidence} side="base" />
        </details>
      )}
    </>
  )
}
