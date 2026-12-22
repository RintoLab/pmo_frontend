import { useMemo } from 'react'
import { useT } from '@/i18n/context'
import type { BusinessComparisonView } from '@/lib/businessRevisionView'
import { diffWords, type WordSegment } from '@/lib/lineDiff'

// Keep the original Markdown, including link targets. Never resolve references in a comparison.
function Changes({ segments, side }: { segments: WordSegment[]; side: 'before' | 'after' }) {
  const Mark = side === 'before' ? 'del' : 'ins'
  return segments.map(({ text, changed }, i) => changed
    ? <Mark key={i} className={side === 'before' ? 'bg-destructive-soft text-destructive' : 'bg-success-soft text-success'}>{text}</Mark>
    : text)
}

export function BusinessComparison({ view }: { view: BusinessComparisonView }) {
  const t = useT()
  const ready = view.kind === 'ready' ? view : null
  // diffWords bounds the LCS work on long manuscripts; diffLines assumes short blocks.
  const body = useMemo(() => ready && ready.before.source !== ready.after.source
    ? diffWords(ready.before.source, ready.after.source) : null, [ready])
  if (!ready) return <p role="status">{t(view.kind === 'loading' ? 'common.loading'
    : view.kind === 'failed' ? 'businessReader.compareFailed' : 'businessReader.compareUnavailable')}</p>
  const titleChanged = ready.before.title !== ready.after.title
  return <div className="@container min-w-0">
    <div className="grid grid-cols-1 gap-3 @min-[48rem]:grid-cols-2">
      {(['before', 'after'] as const).map(side => {
        const { title, revision } = ready[side]
        const old = side === 'before'
        const label = `${t(old ? 'doc.diff.before' : 'doc.diff.after')} · ${revision.source === 'draft_book_item' ? `v${revision.version}` : revision.revisionId}`
        return <section key={side} aria-label={label} className="min-w-0 rounded-md border border-border p-3 wrap-anywhere">
          <h3 className="flex flex-wrap items-center gap-2 font-sans text-sm font-semibold">
            {label}
            {(titleChanged || body) && <span className={old ? 'text-destructive' : 'text-success'}>
              {old ? '− ' : '+ '}{t(old ? 'doc.diff.removed' : 'doc.diff.added')}
            </span>}
          </h3>
          <p className="mt-3 text-xs text-muted-foreground">{t(titleChanged ? 'worksets.documentTitle' : 'businessReader.sameTitle')}</p>
          <p className="mt-1 font-semibold whitespace-pre-wrap">{!titleChanged ? title : old ? <del>{title}</del> : <ins>{title}</ins>}</p>
          <p className="mt-3 border-t border-border pt-2 text-xs text-muted-foreground">{t(body ? 'businessReader.body' : 'businessReader.sameBody')}</p>
          {body && <div className="mt-2 font-mono text-sm whitespace-pre-wrap">{body[side].length
            ? <Changes segments={body[side]} side={side} /> : t('doc.diff.emptyDocument')}</div>}
        </section>
      })}
    </div>
    {!body && !titleChanged && <p role="status" className="mt-3 text-sm">{t('doc.diff.noChanges')}</p>}
  </div>
}
