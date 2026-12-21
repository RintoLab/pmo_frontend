import { useT } from '@/i18n/context'
import { pendingUuid } from '@/lib/pendingResolutions'
import type { PendingImpact, PendingCounts, PendingResolutionReceipt, PendingResolutionSource, PendingSourceIdentity } from '@/types/pendingResolutions'

export function ResolutionCounts({ counts }: { counts: PendingCounts }) {
  const t = useT()
  return <>{t('proposal.bar.changes', { n: counts.proposal_count })} · {t('pub.pending', { n: counts.pending_count })}</>
}

// Projected new conflicts are estimates without durable IDs. Only display
// a count for those; never manufacture a link or offer to resolve one.
export function RemainingCopies({ impact }: { impact: PendingImpact }) {
  const t = useT()
  return <ul className="space-y-1 text-xs [overflow-wrap:anywhere]">
    {impact.blockers.map((row, index) => {
      const { actor_id, working_copy_id, working_copy_version, proposal_count, pending_count, pending_ids } = row
      const estimated = Array.isArray(row.estimated_pending) ? row.estimated_pending.length : 0
      if (!pendingUuid(actor_id) || !pendingUuid(working_copy_id) ||
        typeof working_copy_version !== 'number' || !Number.isSafeInteger(working_copy_version) || working_copy_version < 1 ||
        typeof proposal_count !== 'number' || !Number.isSafeInteger(proposal_count) || proposal_count < 0 ||
        !Array.isArray(pending_ids) || !pending_ids.every(pendingUuid) || pending_ids.length + estimated !== pending_count) {
        return <li key={index}>{t('resolve.refresh')}</li>
      }
      return <li key={working_copy_id} className="rounded bg-muted p-2">
        <p>{actor_id} · {working_copy_id} v{working_copy_version}</p>
        <ResolutionCounts counts={{ proposal_count, pending_count }} />
        {pending_ids.map(id => <p key={id}>{t('resolve.conflict')} · {id}</p>)}
        {estimated > 0 && <p>{t('resolve.impact')}: {t('pub.pending', { n: estimated })}</p>}
      </li>
    })}
  </ul>
}

// Audit text is inert. Never render Markdown, resolve resource links or sign attachments here.
export function ChangeText({ before, after }: { before: string | null; after: string | null }) {
  const t = useT()
  const diff = <div className="grid min-w-0 gap-2 sm:grid-cols-2">
    {(['before', 'after'] as const).map(side => <div key={side} className="min-w-0 rounded bg-muted p-2">
      <p className="mb-1 text-xs text-muted-foreground">{t(`docReview.${side}`)}</p>
      <pre className="whitespace-pre-wrap [overflow-wrap:anywhere]">{(side === 'before' ? before : after) ?? '—'}</pre>
    </div>)}
  </div>
  return Math.max(before?.length ?? 0, after?.length ?? 0) > 300
    ? <details><summary className="cursor-pointer text-primary">{t('resolve.more')}</summary>{diff}</details>
    : diff
}

export function OriginalChange({ source }: { source: PendingResolutionSource }) {
  const t = useT()
  return <div className="space-y-1 [overflow-wrap:anywhere]">
    <p>{t('resolve.original')} · {source.operation} · {source.reason} · {source.block_id}</p>
    {'before_after_block_id' in source && <p>{t('docReview.before')} · {t('resolve.after')}: {source.before_after_block_id ?? t('resolve.start')}</p>}
    {'after_block_id' in source && <p>{t('docReview.after')} · {t('resolve.after')}: {source.after_block_id ?? t('resolve.start')}</p>}
    <ChangeText before={source.before} after={source.after} />
  </div>
}

export function SourceIdentity({ source }: { source: PendingSourceIdentity }) {
  const t = useT()
  return <div className="text-xs [overflow-wrap:anywhere]">
    <p>{t('resolve.source')}: {source.actor_id}</p>
    <p>{t('resolve.sourceCopy')}: {source.source_copy_id} v{source.source_copy_version} · {source.base_revision_id}</p>
  </div>
}

export function ResolutionRecord({ row }: { row: PendingResolutionReceipt }) {
  const t = useT()
  const copy = row.result_working_copy
  return <article className="min-w-0 space-y-1 rounded border p-3 text-sm [overflow-wrap:anywhere]">
    <h3 className="font-semibold">{t(`resolve.${row.outcome}`)} · {row.pending_id}</h3>
    <p>{t('resolve.actor')}: {row.resolved_by_actor_id} · {row.resolved_at}</p>
    <SourceIdentity source={row.source} />
    <p>{t('resolve.carrier')}: {row.carrier.working_copy_id} v{row.carrier.working_copy_version}</p>
    <p>{t('resolve.version')}: {row.before_revision_id} → {row.after_revision_id}</p>
    {row.outcome === 'merged_published' && <p>
      {t(`resolve.${row.result.operation}`)} {'block_id' in row.result && row.result.block_id}
      {'after_block_id' in row.result && <> · {t('resolve.after')}: {row.result.after_block_id ?? t('resolve.start')}</>}
    </p>}
    {row.outcome === 'saved_by_author' && <p>{t('resolve.ownChanges')}: {[
      row.result.title_changed && t('resolve.title'), row.result.body_changed && t('resolve.body'),
    ].filter(Boolean).join(' / ') || t('resolve.noEdit')}</p>}
    <p>{copy ? <>{t('resolve.resultCopy')}: {copy.id} v{copy.version}</> : t('resolve.retired')}</p>
    <p>{t('resolve.remaining')}: <ResolutionCounts counts={row.remaining_at_resolution} /></p>
  </article>
}
