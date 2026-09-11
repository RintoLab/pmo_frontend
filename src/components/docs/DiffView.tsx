import { useEffect, useMemo, useRef, type RefObject } from 'react'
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
  blockLabels?: ReadonlyMap<string, string>
  scrollContainerRef?: RefObject<HTMLElement | null>
  onActiveBlockChange?: (blockId: string) => void
  showUnchangedWhenNoChanges?: boolean
  latestOnly?: boolean
}

/** Two complete documents, with word-level marks in their original reading order. */
export function DiffView({
  diff,
  focusBlockId = null,
  focusRequest = 0,
  blockLabels,
  scrollContainerRef,
  onActiveBlockChange,
  showUnchangedWhenNoChanges = false,
  latestOnly = false,
}: DiffViewProps) {
  const t = useT()
  const changeElementsRef = useRef(new Map<string, HTMLDivElement>())
  const onActiveBlockChangeRef = useRef(onActiveBlockChange)
  const focusBlockIdRef = useRef(focusBlockId)
  const navigatingRef = useRef(false)
  onActiveBlockChangeRef.current = onActiveBlockChange
  focusBlockIdRef.current = focusBlockId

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
      ?? (!latestOnly ? changeElementsRef.current.get(`before:${blockId}`) : undefined)
    if (!element) return
    // Keep the explicitly selected block active as other blocks pass through the
    // viewport. Manual scrolling resumes the observer's selection updates.
    navigatingRef.current = true
    element.scrollIntoView({ behavior: 'smooth', block: 'start', inline: 'nearest' })
  }, [focusRequest, diff.changes, latestOnly])

  useEffect(() => {
    if (!onActiveBlockChangeRef.current || typeof IntersectionObserver === 'undefined') return
    const root = scrollContainerRef?.current ?? null
    const resumeObservation = () => { navigatingRef.current = false }
    const onKeyDown = (event: KeyboardEvent) => {
      if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key)) {
        resumeObservation()
      }
    }
    const scrollSurface = root ?? document.documentElement
    scrollSurface.addEventListener('wheel', resumeObservation, { passive: true })
    scrollSurface.addEventListener('touchstart', resumeObservation, { passive: true })
    scrollSurface.addEventListener('pointerdown', resumeObservation, { passive: true })
    scrollSurface.addEventListener('keydown', onKeyDown)
    // Observe a single location per change; deleted blocks only exist on the left.
    const elements = diff.changes.filter((change) => change.change !== 'unchanged' && (
      !latestOnly || change.change !== 'removed'
    )).flatMap((change) => {
      const side = change.change === 'removed' ? 'before' : 'after'
      const element = changeElementsRef.current.get(`${side}:${change.block_id}`)
      return element ? [element] : []
    })
    const visibleElements = new Set<HTMLElement>()
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) visibleElements.add(entry.target as HTMLElement)
        else visibleElements.delete(entry.target as HTMLElement)
      }
      if (navigatingRef.current) return
      const top = (root?.getBoundingClientRect().top ?? 0) + 16
      const visible = [...visibleElements].sort((left, right) =>
        Math.abs(left.getBoundingClientRect().top - top) - Math.abs(right.getBoundingClientRect().top - top),
      )
      const blockId = visible[0]?.dataset.diffBlockId
      if (blockId && blockId !== focusBlockIdRef.current) onActiveBlockChangeRef.current?.(blockId)
    }, {
      root,
      threshold: [0, 0.25, 0.5, 0.75, 1],
    })
    elements.forEach((element) => observer.observe(element))
    return () => {
      observer.disconnect()
      scrollSurface.removeEventListener('wheel', resumeObservation)
      scrollSurface.removeEventListener('touchstart', resumeObservation)
      scrollSurface.removeEventListener('pointerdown', resumeObservation)
      scrollSurface.removeEventListener('keydown', onKeyDown)
    }
  }, [diff.changes, latestOnly, scrollContainerRef])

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
            const label = blockLabels?.get(change.block_id)
              ?? t('proposal.block', { n: (change.from_index ?? change.to_index ?? 0) + 1 })
            const identified = change.change !== 'unchanged' || blockLabels?.has(change.block_id)
            const focused = change.block_id === focusBlockId
            return (
              <div
                key={change.block_id}
                data-diff-block-id={change.block_id}
                data-diff-change={change.change}
                data-diff-active={focused || undefined}
                ref={(element) => {
                  const key = `${side}:${change.block_id}`
                  if (element) changeElementsRef.current.set(key, element)
                  else changeElementsRef.current.delete(key)
                }}
                className={cn(
                  'min-w-0 scroll-mt-4 break-words',
                  identified && !latestOnly && 'border-l-2 border-border pl-3',
                  focused && 'border-l-2 border-primary bg-primary-soft/20 pl-3',
                )}
              >
                {identified ? (
                  <div
                    data-diff-block-label
                    hidden={latestOnly}
                    className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-muted-foreground"
                  >
                    <span title={change.block_id} className={cn(focused && 'text-primary')}>{label}</span>
                    {change.change !== 'unchanged' ? (
                      <span className={cn(
                        change.change === 'added' ? 'text-success'
                          : change.change === 'removed' ? 'text-destructive' : 'text-primary',
                      )}>
                        {t(`doc.diff.${change.change}`)}
                      </span>
                    ) : null}
                  </div>
                ) : null}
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
