import { Link, useLocation } from 'react-router-dom'
import { useHabitEvidence } from './useHabitEvidence'
import type { RevisionSnapshot } from '@/api/knowledge'
import { useT } from '@/i18n/context'
import { KnowledgeLoading } from '../KnowledgeUI'
import { Impact, ReadFailure } from './CaseUI'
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
    <section id={prefix} tabIndex={-1} className="py-2 [overflow-wrap:anywhere]">
      <h3 className="m-0 text-sm">
        {t('cases.basis')}
        {parent && (
          <span className="ml-2 text-xs">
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
        rows.data.map((row) => (
          <article key={row.case_id} className="mt-2 border-l-2 border-border pl-3">
            <Link
              id={prefix + '-' + row.case_id}
              to={casePath(row.case_id, row.case_revision_id)}
              state={{ caseNavigation: true }}
              onClick={(event) => remember(key, event.currentTarget, { side, returnRevision: evidence.rid })}
            >
              {row.case_subject} · v{row.case_version}
            </Link>
            {row.case_current_revision_id !== row.case_revision_id && <span> · {t('cases.corrected')}</span>}
            {changed && <span> · {t(changed.has(row.case_id) ? 'knowledge.reader.changed' : 'cases.same')}</span>}
            <p className="my-1 whitespace-pre-wrap">
              {row.conditions} → {row.selected_summary} · {row.decision}
            </p>
            <Impact row={row} />
          </article>
        ))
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
          <summary>
            {t('cases.compare')} · {evidence.parent}
          </summary>
          <EvidenceSection evidence={evidence} side="base" />
        </details>
      )}
    </>
  )
}
