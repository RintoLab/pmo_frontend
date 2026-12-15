import { useHabitEvidence } from './cases/useHabitEvidence'
import { EvidenceSection } from './cases/HabitEvidence'
import { usePosition } from './cases/navigation'
import { useId, useState, type CSSProperties, type ReactNode } from 'react'
import { BookOpen, GitCompareArrows } from 'lucide-react'
import type { KnowledgeKind, RevisionSnapshot } from '@/api/knowledge'
import { useT } from '@/i18n/context'
import { cn } from '@/lib/utils'
import { AuditEvent, Disclosure, RecordBody, RecordText, RevisionId, SourceDetails } from './KnowledgeUI'
import { statusKeys } from './revisionStatus'

const supplemental = [
  ['subject', 'knowledge.review.subject'],
  ['applies_to', 'knowledge.reader.scope'],
  ['evidence', 'knowledge.fact.evidence'],
] as const

const compared = [['statement', 'knowledge.fact.statement'], ...supplemental] as const
const normalize = (text: string | null) => text === '' ? null : text

export function SnapshotVersion({ revision }: { revision: Pick<RevisionSnapshot, 'revision_id' | 'content_seq'> }) {
  const t = useT()
  const id = revision.revision_id
  return revision.content_seq === undefined ? <span title={id} aria-label={id}><RevisionId id={id.length > 12 ? `${id.slice(0, 8)}…` : id} /></span> :
    <span className="font-mono text-xs text-muted-foreground" title={revision.revision_id}>{t('knowledge.version', { version: revision.content_seq })}</span>
}

export function SnapshotBody({ kind, revision, other, evidenceBookmark, children }: {
  kind: KnowledgeKind; revision: RevisionSnapshot; other?: RevisionSnapshot; evidenceBookmark?: boolean; children?: ReactNode
}) {
  const t = useT()
  return (
    <div className="min-w-0 space-y-4 [overflow-wrap:anywhere]">
      {kind === 'fact' && <h2 className="m-0 text-2xl leading-snug">{revision.subject}</h2>}
      <div className="text-base leading-relaxed"><RecordBody text={revision.statement} /></div>
      <div className="divide-y divide-border border-y border-border empty:hidden">
        {supplemental.map(([field, key]) => {
          if (field === 'subject' && kind === 'fact') return null
          const value = normalize(revision[field])
          const changed = other !== undefined && value !== normalize(other[field])
          const bookmark = evidenceBookmark && field === 'evidence'
          if (!value && !changed && !bookmark) return null
          return (
            <details key={field} open={!other || changed || bookmark || undefined}>
              <summary className="cursor-pointer py-2 text-sm font-medium text-heading focus-visible:outline-ring">
                {t(key)}{changed && <span className="ml-2 text-xs text-warning">{t('knowledge.reader.changed')}</span>}
              </summary>
              <div className="pb-3 pl-4">
                {field === 'evidence' ? <RecordBody text={value} /> : <RecordText text={value} />}
              </div>
            </details>
          )
        })}
      </div>
      {children}
      {revision.snapshot_backfilled && <p className="m-0 border-l-2 border-warning/40 pl-3 text-sm text-muted-foreground">{t('knowledge.review.backfilled')}</p>}
      <Disclosure summary={<span className="min-w-0 flex-1">{t('knowledge.review.audit')}</span>}>
        <AuditEvent label={t('knowledge.fact.proposed')} timestamp={revision.proposed_at} actor={revision.proposed_by} />
        {revision.reviewed_at && <AuditEvent label={t(statusKeys[revision.classification])} timestamp={revision.reviewed_at} actor={revision.reviewed_by} />}
        <SourceDetails source={revision.proposed_via} />
      </Disclosure>
    </div>
  )
}

export function RevisionComparison({ kind, candidate, base, id }: {
  id: string; kind: KnowledgeKind; candidate: RevisionSnapshot; base: RevisionSnapshot | null
}) {
  const t = useT()
  const candidateId = useId()
  const baseId = useId()
  const radioName = useId()
  const saved = usePosition()
  const [pane, setPane] = useState<'candidate' | 'base'>(saved?.side ?? 'candidate')
  const evidence = useHabitEvidence(kind === 'habit' ? id : undefined, candidate, base)
  const [split, setSplit] = useState(50)
  const changes = base ? compared.filter(([field]) => normalize(candidate[field]) !== normalize(base[field])) : []
  const bodyChanged = changes.some(([field]) => field === 'statement' || (kind === 'fact' && field === 'subject'))
  const changedLabels = changes.map(([field, key]) => t(field === 'statement' && kind === 'habit' ? 'knowledge.habit.body' : key))
  if (kind === 'habit' && base) {
    if (!evidence.changed) changedLabels.push(t('cases.checking'))
    else if (evidence.changed.size) changedLabels.push(t('cases.basis'))
  }
  const candidateLabel = t('knowledge.reader.candidate')
  const baseLabel = t('knowledge.reader.previous')
  const clamp = (value: number) => Math.max(30, Math.min(70, Math.round(value)))

  function sheet(revision: RevisionSnapshot, side: 'candidate' | 'base', label: string, id: string, other?: RevisionSnapshot) {
    const Icon = side === 'candidate' ? GitCompareArrows : BookOpen
    return (
      <section aria-label={label} className={cn('min-h-0 min-w-0 flex-col bg-card min-[900px]:flex', pane === side || !base ? 'flex' : 'hidden')}>
        <header className="flex flex-wrap items-center gap-2 border-b border-border bg-muted/60 px-4 py-2 text-sm">
          <Icon aria-hidden className="size-4" /><span className="mr-auto font-medium">{label}</span><SnapshotVersion revision={revision} />
        </header>
        <div id={id} data-case-scroll tabIndex={0} role="region" aria-label={label} className="min-h-0 flex-1 overflow-auto px-4 py-6 outline-offset-[-2px] focus-visible:outline-ring sm:px-8 sm:py-10">
          <SnapshotBody kind={kind} revision={revision} other={other}>
            {kind === 'habit' && <EvidenceSection evidence={evidence} side={side} />}
          </SnapshotBody>
        </div>
      </section>
    )
  }

  return (
    <section className="flex min-h-0 flex-1 flex-col bg-card">
      <h1 className="sr-only">{t('knowledge.reader.pending')}</h1>
      <p className="m-0 flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-warning/25 bg-warning-soft px-4 py-2 text-sm text-warning">
        {base ? <><strong>{t('knowledge.reader.changes')}</strong>
          <span>{changedLabels.length ? changedLabels.join(t('knowledge.reader.separator')) : t('knowledge.reader.noChanges')}</span>
          {!bodyChanged && (changes.length > 0 || Boolean(evidence.changed?.size)) && <span>{t('knowledge.reader.bodyUnchanged')}</span>}</> : t('knowledge.reader.firstPending')}
      </p>
      {base && <fieldset className="m-0 flex gap-1 border-0 border-b border-border bg-muted/40 px-3 py-2 min-[900px]:hidden">
        <legend className="sr-only">{t('knowledge.reader.selectPane')}</legend>
        {([['candidate', candidateLabel], ['base', baseLabel]] as const).map(([side, label]) => (
          <label key={side} className="flex min-h-9 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded border border-border bg-card px-2 has-checked:border-primary has-checked:bg-primary-soft">
            <input type="radio" name={radioName} value={side} checked={pane === side} onChange={() => setPane(side)} />{label}
          </label>
        ))}
      </fieldset>}
      <div className={cn('min-h-0 flex-1 min-[900px]:grid', base ? 'min-[900px]:grid-cols-[minmax(0,var(--left))_7px_minmax(0,1fr)]' : 'min-[900px]:grid-cols-1')}
        style={{ '--left': `calc(${split}% - 3.5px)` } as CSSProperties}>
        {sheet(candidate, 'candidate', candidateLabel, candidateId, base ?? undefined)}
        {base && <>
          <div role="separator" tabIndex={0} aria-label={t('knowledge.reader.resize')} aria-controls={`${candidateId} ${baseId}`}
            aria-orientation="vertical" aria-valuemin={30} aria-valuemax={70} aria-valuenow={split}
            className="hidden touch-none cursor-col-resize items-center justify-center border-x border-border bg-muted hover:bg-primary-soft focus-visible:bg-primary-soft focus-visible:outline-ring min-[900px]:flex"
            onDoubleClick={() => setSplit(50)}
            onKeyDown={event => {
              const values: Record<string, number> = { ArrowLeft: split - 2, ArrowRight: split + 2, Home: 30, End: 70, Enter: 50 }
              const value = values[event.key]
              if (typeof value !== 'number') return
              event.preventDefault()
              setSplit(clamp(value))
            }}
            onPointerDown={event => {
              if (event.button !== 0) return
              event.currentTarget.setPointerCapture(event.pointerId)
            }}
            onPointerMove={event => {
              if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
              const rect = event.currentTarget.parentElement?.getBoundingClientRect()
              if (rect?.width) setSplit(clamp((event.clientX - rect.left) * 100 / rect.width))
            }}><span aria-hidden className="h-6 w-0.5 rounded bg-muted-foreground/50" /></div>
          {sheet(base, 'base', baseLabel, baseId, candidate)}
        </>}
      </div>
    </section>
  )
}
