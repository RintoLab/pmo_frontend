import { useEffect, useMemo, useRef } from 'react'
import { BlockView } from '@/components/docs/BlockView'
import type { InlineHighlight } from '@/components/docs/InlineMarkdown'
import { ReferenceResolutionProvider } from '@/components/docs/ReferenceResolution'
import { useT } from '@/i18n/context'
import { cn } from '@/lib/utils'
import { diffWords, type WordSegment } from '@/lib/lineDiff'
import type { BlockChange, DocDiff } from '@/types/docs'

type DiffSide = 'before' | 'after'

function hasTextChanges(change: BlockChange) {
  return change.change === 'modified' || change.change === 'added' || change.change === 'removed'
}

function wordHighlights(words: WordSegment[]): InlineHighlight[] {
  let offset = 0
  return words.flatMap((word) => {
    const start = offset
    offset += word.text.length
    return word.changed ? [{ start, end: offset }] : []
  })
}

function normalizeContent(content: string | null) {
  return (content ?? '').replace(/\r\n?/g, '\n')
}

function versionChanges(changes: BlockChange[], side: DiffSide) {
  const index = side === 'before' ? 'from_index' : 'to_index'
  return changes
    .filter((change) => change.change !== (side === 'before' ? 'added' : 'removed'))
    .sort((left, right) => (left[index] ?? 0) - (right[index] ?? 0))
}

type DiffViewProps = {
  diff: DocDiff
  focusBlockId?: string | null
  focusRequest?: number
  onActiveBlockChange?: (blockId: string) => void
  showUnchangedWhenNoChanges?: boolean
  latestOnly?: boolean
}

/** Two complete documents, with word-level marks in their original reading order. */
export function DiffView({
  diff,
  focusBlockId = null,
  focusRequest = 0,
  onActiveBlockChange,
  showUnchangedWhenNoChanges = false,
  latestOnly = false,
}: DiffViewProps) {
  const t = useT()
  const changeElementsRef = useRef(new Map<string, HTMLDivElement>())
  const onActiveBlockChangeRef = useRef(onActiveBlockChange)
  const focusBlockIdRef = useRef(focusBlockId)
  const latestOnlyRef = useRef(latestOnly)
  onActiveBlockChangeRef.current = onActiveBlockChange
  focusBlockIdRef.current = focusBlockId
  latestOnlyRef.current = latestOnly

  const hasChanges = diff.changes.some((change) => change.change !== 'unchanged')
  const versions = useMemo(() => ({
    before: versionChanges(diff.changes, 'before'),
    after: versionChanges(diff.changes, 'after'),
  }), [diff.changes])
  const highlights = useMemo(() => {
    const result = new Map<string, { before: InlineHighlight[]; after: InlineHighlight[] }>()
    for (const change of diff.changes) {
      if (!hasTextChanges(change)) continue
      const words = diffWords(normalizeContent(change.before), normalizeContent(change.after))
      result.set(change.block_id, {
        before: wordHighlights(words.before),
        after: wordHighlights(words.after),
      })
    }
    return result
  }, [diff.changes])

  // Scroll only on an explicit selection, not on updates from the scroll observer.
  useEffect(() => {
    const blockId = focusBlockIdRef.current
    if (!blockId) return
    const element = changeElementsRef.current.get(`after:${blockId}`)
      ?? (!latestOnlyRef.current ? changeElementsRef.current.get(`before:${blockId}`) : undefined)
    element?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [focusRequest])

  useEffect(() => {
    if (!onActiveBlockChangeRef.current || typeof IntersectionObserver === 'undefined') return
    // Observe a single location per change; deleted blocks only exist on the left.
    const elements = diff.changes.filter((change) => change.change !== 'unchanged').flatMap((change) => {
      const side = change.change === 'removed' ? 'before' : 'after'
      const element = changeElementsRef.current.get(`${side}:${change.block_id}`)
      return element ? [element] : []
    })
    const observer = new IntersectionObserver((entries) => {
      const visible = entries.filter((entry) => entry.isIntersecting && (
        !latestOnlyRef.current || (entry.target as HTMLElement).dataset.diffChange !== 'removed'
      ))
        .sort((left, right) => right.intersectionRatio - left.intersectionRatio)
      const blockId = (visible[0]?.target as HTMLElement | undefined)?.dataset.diffBlockId
      if (blockId) onActiveBlockChangeRef.current?.(blockId)
    }, {
      rootMargin: '-18% 0px -52% 0px',
      threshold: [0, 0.25, 0.5, 0.75, 1],
    })
    elements.forEach((element) => observer.observe(element))
    return () => observer.disconnect()
  }, [diff.changes])

  if (!hasChanges && !showUnchangedWhenNoChanges) {
    return <p className="py-10 text-center text-[0.95rem] text-muted-foreground">{t('doc.diff.noChanges')}</p>
  }

  const renderVersion = (side: DiffSide) => {
    const changes = versions[side]
    const sources = changes.flatMap((change) =>
      hasTextChanges(change)
        ? []
        : [{ content: change[side] ?? '', kind: change.kind }],
    )
    return (
      <ReferenceResolutionProvider sources={sources}>
        <div className="min-w-0 space-y-2.5">
          {changes.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">{t('doc.diff.emptyDocument')}</p>
          ) : changes.map((change) => {
            const content = normalizeContent(change[side])
            const textChanged = hasTextChanges(change)
            return (
              <div
                key={change.block_id}
                data-diff-block-id={change.block_id}
                data-diff-change={change.change}
                ref={(element) => {
                  const key = `${side}:${change.block_id}`
                  if (element) changeElementsRef.current.set(key, element)
                  else changeElementsRef.current.delete(key)
                }}
                className="min-w-0 break-words"
              >
                {change.change === 'moved' ? (
                  <p
                    aria-hidden={latestOnly || undefined}
                    className={cn('flex items-center gap-1 text-xs text-primary', latestOnly && 'invisible')}
                  >
                    {t('doc.diff.movedNote', { from: (change.from_index ?? 0) + 1, to: (change.to_index ?? 0) + 1 })}
                  </p>
                ) : null}
                <BlockView
                  block={{ content, kind: change.kind, heading_level: change.heading_level }}
                  highlights={textChanged ? highlights.get(change.block_id)?.[side] : undefined}
                  highlightClassName={latestOnly ? 'bg-transparent text-inherit' : side === 'before' ? 'bg-destructive-soft text-destructive' : 'bg-success-soft text-success'}
                  renderLinks={textChanged ? 'source' : true}
                />
              </div>
            )
          })}
        </div>
      </ReferenceResolutionProvider>
    )
  }

  return (
    <div
      className="@container min-w-0 [&_blockquote]:border-0 [&_blockquote]:bg-transparent [&_blockquote]:p-0"
      data-diff-display={latestOnly ? 'latest' : 'diff'}
    >
      <div className={cn(
        'grid grid-cols-1 gap-8',
        !latestOnly && '@min-[48rem]:grid-cols-2 @min-[48rem]:gap-10',
      )}>
        {(['before', 'after'] as const).map((side) => (
          // Keep the document nodes mounted; the old version leaves the layout
          // in reading mode and the new version takes the full available width.
          <section
            key={side}
            data-diff-version={side}
            aria-label={t(`doc.diff.${side}`)}
            hidden={side === 'before' && latestOnly}
            aria-hidden={side === 'before' && latestOnly || undefined}
            inert={side === 'before' && latestOnly || undefined}
            className="min-w-0"
          >
            {renderVersion(side)}
          </section>
        ))}
      </div>
    </div>
  )
}
