import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronUp, Minimize2, MoveVertical } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { BlockView } from '@/components/docs/BlockView'
import { InlineMarkdown, type InlineHighlight } from '@/components/docs/InlineMarkdown'
import { ReferenceResolutionProvider } from '@/components/docs/ReferenceResolution'
import { useT } from '@/i18n/context'
import { getDiffContextWindow } from '@/lib/diffContext'
import { cn } from '@/lib/utils'
import { diffLines, pairDiffLines, type WordSegment } from '@/lib/lineDiff'
import type { BlockChange, DocDiff } from '@/types/docs'

/** 折叠阈值：连续未变更 block 数超过该值时收起 */
const COLLAPSE_THRESHOLD = 3
const CONTEXT_LINE_STEP = 3
const CONTEXT_BLOCK_STEP = 1

type ContextExpansion = {
  beforeBlocks: number
  afterBlocks: number
  beforeLines: number
  afterLines: number
}

const INITIAL_CONTEXT_EXPANSION: ContextExpansion = {
  beforeBlocks: 0,
  afterBlocks: 0,
  beforeLines: 0,
  afterLines: 0,
}

type Row =
  | { kind: 'change'; change: BlockChange }
  | { kind: 'collapsed'; count: number; key: string }

/** 把连续 unchanged 折叠成一行占位 */
function foldRows(
  changes: BlockChange[],
  collapsed: boolean,
  preserveEdgeRuns = false,
): Row[] {
  const rows: Row[] = []
  let run: BlockChange[] = []
  const flush = (atEnd = false) => {
    if (run.length === 0) return
    const preserveRun = preserveEdgeRuns && (rows.length === 0 || atEnd)
    if (collapsed && run.length >= COLLAPSE_THRESHOLD && !preserveRun) {
      rows.push({ kind: 'collapsed', count: run.length, key: run[0].block_id })
    } else {
      for (const c of run) rows.push({ kind: 'change', change: c })
    }
    run = []
  }
  for (const change of changes) {
    if (change.change === 'unchanged') {
      run.push(change)
    } else {
      flush()
      rows.push({ kind: 'change', change })
    }
  }
  flush(true)
  return rows
}

function WordText({
  words,
  changedClass,
  literal,
}: {
  words: WordSegment[]
  changedClass: string
  literal: boolean
}) {
  if (!literal) {
    let offset = 0
    const highlights: InlineHighlight[] = []
    for (const word of words) {
      if (word.changed) highlights.push({ start: offset, end: offset + word.text.length })
      offset += word.text.length
    }
    return (
      <InlineMarkdown
        text={words.map((word) => word.text).join('')}
        renderLinks="source"
        highlights={highlights}
        highlightClassName={changedClass}
      />
    )
  }
  return (
    <>
      {words.map((seg, i) =>
        seg.changed ? (
          <mark key={i} className={cn('rounded-[3px] px-0.5', changedClass)}>
            {seg.text}
          </mark>
        ) : (
          <span key={i}>{seg.text}</span>
        ),
      )}
    </>
  )
}

/** Real API blocks have no kind; keep Markdown examples inside fences literal too. */
function fencedCodeLines(source: string): boolean[] {
  let fence: { marker: string; length: number } | null = null
  return source.split('\n').map((line) => {
    const delimiter = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/)
    if (fence) {
      if (delimiter && delimiter[1][0] === fence.marker &&
        delimiter[1].length >= fence.length && !delimiter[2].trim()) fence = null
      return true
    }
    if (delimiter && (delimiter[1][0] !== '`' || !delimiter[2].includes('`'))) {
      fence = { marker: delimiter[1][0], length: delimiter[1].length }
      return true
    }
    return false
  })
}

/** modified block 内部：before/after 行级 diff + 配对行词级高亮 */
function ModifiedBody({
  change,
  flat = false,
  contextBefore,
  contextAfter,
}: {
  change: BlockChange
  flat?: boolean
  contextBefore?: number
  contextAfter?: number
}) {
  const allRows = useMemo(() => {
    const before = change.before ?? ''
    const after = change.after ?? ''
    const beforeCode = fencedCodeLines(before)
    const afterCode = fencedCodeLines(after)
    let beforeIndex = 0
    let afterIndex = 0
    return pairDiffLines(diffLines(before, after)).map((row) => {
      const beforeLiteral = row.type !== 'add' && beforeCode[beforeIndex++]
      const afterLiteral = row.type !== 'del' && afterCode[afterIndex++]
      return { ...row, literal: Boolean(beforeLiteral || afterLiteral) }
    })
  }, [change.before, change.after])
  const rows = useMemo(() => {
    if (contextBefore === undefined && contextAfter === undefined) return allRows
    const window = getDiffContextWindow(
      allRows,
      (row) => row.type !== 'same',
      contextBefore ?? allRows.length,
      contextAfter ?? allRows.length,
    )
    return allRows.slice(window.start, window.end)
  }, [allRows, contextAfter, contextBefore])
  const mono = change.kind === 'code' || change.kind === 'table'
  return (
    <div
      className={cn(
        'w-full overflow-x-auto text-[0.94em] leading-relaxed',
        !flat && 'rounded-md border border-border bg-card',
        mono && 'font-mono text-[0.87em]',
      )}
    >
      {rows.map((row, i) => (
        <div
          key={i}
          className={cn(
            'flex gap-2.5 px-3 py-[3px] whitespace-pre-wrap',
            row.type === 'del' && 'bg-destructive-soft/70',
            row.type === 'add' && 'bg-success-soft/70',
            row.type === 'same' && 'text-muted-foreground',
          )}
        >
          <span
            className={cn(
              'w-3 shrink-0 text-center font-mono select-none',
              row.type === 'del' && 'text-destructive',
              row.type === 'add' && 'text-success',
            )}
          >
            {row.type === 'del' ? '−' : row.type === 'add' ? '+' : ' '}
          </span>
          <span className="min-w-0 flex-1">
            {row.words ? (
              <WordText
                words={row.words}
                literal={mono || row.literal}
                changedClass={
                  row.type === 'del'
                    ? 'bg-destructive-soft text-destructive'
                    : 'bg-success-soft text-success'
                }
              />
            ) : mono || row.literal ? (
              row.text
            ) : (
              <InlineMarkdown text={row.text} renderLinks="source" />
            )}
          </span>
        </div>
      ))}
    </div>
  )
}

function ChangeShell({
  tone,
  badge,
  children,
}: {
  tone: 'added' | 'removed' | 'modified' | 'moved'
  badge: ReactNode | null
  children: ReactNode
}) {
  return (
    <div
      className={cn(
        'rounded-lg border-l-[3px] py-1.5 pr-3 pl-4',
        tone === 'added' && 'border-success bg-success-soft/40',
        tone === 'removed' && 'border-destructive bg-destructive-soft/40',
        tone === 'modified' && 'border-warning bg-warning-soft/40',
        tone === 'moved' && 'border-primary bg-primary-soft/40',
      )}
    >
      {badge ? <div className="mb-1 flex items-center gap-2">{badge}</div> : null}
      {children}
    </div>
  )
}

function ChangeRow({
  change,
  showBadge,
  showShell,
  latestOnly,
  contextBeforeLines,
  contextAfterLines,
}: {
  change: BlockChange
  showBadge: boolean
  showShell: boolean
  latestOnly: boolean
  contextBeforeLines?: number
  contextAfterLines?: number
}) {
  const t = useT()
  const after = {
    kind: change.kind ?? null,
    content: change.after ?? '',
    heading_level: change.heading_level ?? null,
  }
  const before = {
    kind: change.kind ?? null,
    content: change.before ?? '',
    heading_level: change.heading_level ?? null,
  }
  if (latestOnly) {
    return change.change === 'removed' ? null : <BlockView block={after} />
  }
  const renderChange = (
    tone: 'added' | 'removed' | 'modified' | 'moved',
    badge: ReactNode | null,
    body: ReactNode,
  ) =>
    showShell ? (
      <ChangeShell tone={tone} badge={badge}>
        {body}
      </ChangeShell>
    ) : (
      body
    )

  switch (change.change) {
    case 'added':
      return renderChange(
        'added',
        showBadge ? <Badge variant="success">{t('doc.diff.added')}</Badge> : null,
        showShell ? <BlockView block={after} /> : <ModifiedBody change={change} flat />,
      )
    case 'removed':
      return renderChange(
        'removed',
        showBadge ? <Badge variant="danger">{t('doc.diff.removed')}</Badge> : null,
        showShell ? (
          <div className="opacity-70 [&_p]:my-1 [&_blockquote]:my-1 [&_figure]:my-1 [&_ul]:my-1 [&_ol]:my-1">
            <BlockView block={before} />
          </div>
        ) : (
          <ModifiedBody change={change} flat />
        ),
      )
    case 'modified':
      return renderChange(
        'modified',
        showBadge ? <Badge variant="warning">{t('doc.diff.modified')}</Badge> : null,
        <ModifiedBody
          change={change}
          flat={!showShell}
          contextBefore={contextBeforeLines}
          contextAfter={contextAfterLines}
        />,
      )
    case 'moved':
      return renderChange(
        'moved',
        showBadge ? (
            <>
              <Badge variant="accent">
                <MoveVertical className="mr-0.5 size-3" />
                {t('doc.diff.moved')}
              </Badge>
              <span className="text-[0.8rem] text-muted-foreground">
                {t('doc.diff.movedNote', {
                  from: (change.from_index ?? 0) + 1,
                  to: (change.to_index ?? 0) + 1,
                })}
              </span>
            </>
          ) : null,
        <BlockView block={after} />,
      )
    case 'unchanged':
    default:
      return <BlockView block={after} />
  }
}

type DiffViewProps = {
  diff: DocDiff
  collapseUnchanged?: boolean
  focusBlockId?: string | null
  focusRequest?: number
  onActiveBlockChange?: (blockId: string) => void
  showUnchangedWhenNoChanges?: boolean
  showChangeBadges?: boolean
  showChangeShells?: boolean
  latestOnly?: boolean
  expandableContext?: boolean
}

export function DiffView({
  diff,
  collapseUnchanged = true,
  focusBlockId = null,
  focusRequest = 0,
  onActiveBlockChange,
  showUnchangedWhenNoChanges = false,
  showChangeBadges = true,
  showChangeShells = true,
  latestOnly = false,
  expandableContext = false,
}: DiffViewProps) {
  const t = useT()
  const [collapsed, setCollapsed] = useState(collapseUnchanged)
  const [contextExpansion, setContextExpansion] = useState<ContextExpansion>(
    INITIAL_CONTEXT_EXPANSION,
  )
  const changeElementsRef = useRef(new Map<string, HTMLDivElement>())
  const onActiveBlockChangeRef = useRef(onActiveBlockChange)
  const focusBlockIdRef = useRef(focusBlockId)
  onActiveBlockChangeRef.current = onActiveBlockChange
  focusBlockIdRef.current = focusBlockId
  const hasChanges = diff.changes.some((c) => c.change !== 'unchanged')
  const contextEnabled = expandableContext && !latestOnly && hasChanges
  const firstChangedIndex = diff.changes.findIndex((change) => change.change !== 'unchanged')
  let lastChangedIndex = diff.changes.length - 1
  while (lastChangedIndex >= 0 && diff.changes[lastChangedIndex].change === 'unchanged') {
    lastChangedIndex--
  }
  const firstChanged = diff.changes[firstChangedIndex]
  const lastChanged = diff.changes[lastChangedIndex]
  const beforeLineAvailability = useMemo(() => {
    if (!contextEnabled || firstChanged?.change !== 'modified') return 0
    return getDiffContextWindow(
      diffLines(firstChanged.before ?? '', firstChanged.after ?? ''),
      (row) => row.type !== 'same',
    ).hiddenBefore
  }, [contextEnabled, firstChanged])
  const afterLineAvailability = useMemo(() => {
    if (!contextEnabled || lastChanged?.change !== 'modified') return 0
    return getDiffContextWindow(
      diffLines(lastChanged.before ?? '', lastChanged.after ?? ''),
      (row) => row.type !== 'same',
    ).hiddenAfter
  }, [contextEnabled, lastChanged])
  const blockWindow = useMemo(
    () =>
      contextEnabled
        ? getDiffContextWindow(
            diff.changes,
            (change) => change.change !== 'unchanged',
            contextExpansion.beforeBlocks,
            contextExpansion.afterBlocks,
          )
        : { start: 0, end: diff.changes.length, hiddenBefore: 0, hiddenAfter: 0 },
    [contextEnabled, contextExpansion.afterBlocks, contextExpansion.beforeBlocks, diff.changes],
  )
  const rows = useMemo(
    () =>
      foldRows(
        diff.changes.slice(blockWindow.start, blockWindow.end),
        collapseUnchanged && collapsed,
        contextEnabled,
      ),
    [blockWindow.end, blockWindow.start, collapseUnchanged, collapsed, contextEnabled, diff.changes],
  )
  const hasContextBefore =
    contextEnabled &&
    (contextExpansion.beforeLines < beforeLineAvailability || blockWindow.hiddenBefore > 0)
  const hasContextAfter =
    contextEnabled &&
    (contextExpansion.afterLines < afterLineAvailability || blockWindow.hiddenAfter > 0)
  const hasExpandedContextBefore =
    contextEnabled &&
    (contextExpansion.beforeBlocks > 0 || contextExpansion.beforeLines > 0)
  const hasExpandedContextAfter =
    contextEnabled &&
    (contextExpansion.afterBlocks > 0 || contextExpansion.afterLines > 0)
  const changedBlockKey = diff.changes
    .filter((change) => change.change !== 'unchanged')
    .map((change) => change.block_id)
    .join(',')
  const referenceSources = diff.changes.flatMap((change) => {
    if (latestOnly) return change.after ? [{ content: change.after, kind: change.kind }] : []
    // Modified rows show link source so destination edits remain visible to the reviewer.
    if (change.change === 'modified') return []
    const content = change.change === 'removed' ? change.before : change.after
    return content ? [{ content, kind: change.kind }] : []
  })

  useEffect(() => {
    setContextExpansion(INITIAL_CONTEXT_EXPANSION)
  }, [contextEnabled, diff.changes])

  // focusBlockId also follows the scroll observer. Only an explicit focus request
  // should move the document; otherwise observing a new block creates a scroll loop.
  useEffect(() => {
    const requestedBlockId = focusBlockIdRef.current
    if (!requestedBlockId) return
    changeElementsRef.current.get(requestedBlockId)?.scrollIntoView({
      behavior: 'smooth',
      block: 'center',
    })
  }, [focusRequest])

  useEffect(() => {
    if (!onActiveBlockChangeRef.current || typeof IntersectionObserver === 'undefined') {
      return
    }
    const elements = [...changeElementsRef.current.values()]
    if (elements.length === 0) return
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((left, right) => right.intersectionRatio - left.intersectionRatio)
        const blockId = (visible[0]?.target as HTMLElement | undefined)?.dataset.diffBlockId
        if (blockId) onActiveBlockChangeRef.current?.(blockId)
      },
      {
        rootMargin: '-18% 0px -52% 0px',
        threshold: [0, 0.25, 0.5, 0.75, 1],
      },
    )
    elements.forEach((element) => observer.observe(element))
    return () => observer.disconnect()
  }, [changedBlockKey])

  if (!hasChanges && !showUnchangedWhenNoChanges) {
    return (
      <p className="py-10 text-center text-[0.95rem] text-muted-foreground">
        {t('doc.diff.noChanges')}
      </p>
    )
  }

  const expandContextBefore = () => {
    setContextExpansion((current) =>
      current.beforeLines < beforeLineAvailability
        ? {
            ...current,
            beforeLines: Math.min(
              beforeLineAvailability,
              current.beforeLines + CONTEXT_LINE_STEP,
            ),
          }
        : { ...current, beforeBlocks: current.beforeBlocks + CONTEXT_BLOCK_STEP },
    )
  }

  const expandContextAfter = () => {
    setContextExpansion((current) =>
      current.afterLines < afterLineAvailability
        ? {
            ...current,
            afterLines: Math.min(afterLineAvailability, current.afterLines + CONTEXT_LINE_STEP),
          }
        : { ...current, afterBlocks: current.afterBlocks + CONTEXT_BLOCK_STEP },
    )
  }

  const tightenContextBefore = () => {
    setContextExpansion((current) => ({
      ...current,
      beforeBlocks: 0,
      beforeLines: 0,
    }))
  }

  const tightenContextAfter = () => {
    setContextExpansion((current) => ({
      ...current,
      afterBlocks: 0,
      afterLines: 0,
    }))
  }

  const contextButtonClassName =
    'mx-auto inline-flex cursor-pointer items-center gap-1 px-2 py-0.5 text-[0.75rem] text-muted-foreground/75 transition-colors hover:text-heading'
  const contextTightenButtonClassName =
    'inline-flex size-5 cursor-pointer items-center justify-center rounded-sm text-muted-foreground/55 transition-colors hover:bg-muted hover:text-heading'

  return (
    <ReferenceResolutionProvider sources={referenceSources}>
      <div className="flex flex-col gap-2.5">
        {hasContextBefore || hasExpandedContextBefore ? (
          <div className="mx-auto flex items-center gap-0.5">
            {hasContextBefore ? (
              <button
                type="button"
                onClick={expandContextBefore}
                className={contextButtonClassName}
              >
                <ChevronUp className="size-3.5" />
                {t('doc.diff.contextBefore')}
              </button>
            ) : null}
            {hasExpandedContextBefore ? (
              <button
                type="button"
                aria-label={t('doc.diff.contextBeforeTighten')}
                title={t('doc.diff.contextBeforeTighten')}
                onClick={tightenContextBefore}
                className={contextTightenButtonClassName}
              >
                <Minimize2 className="size-3" />
              </button>
            ) : null}
          </div>
        ) : null}
        {rows.map((row) =>
          row.kind === 'collapsed' ? (
            <button
              key={`collapsed-${row.key}`}
              type="button"
              onClick={() => setCollapsed(false)}
              className="flex cursor-pointer items-center justify-center gap-1.5 rounded-md border border-dashed border-border py-1.5 text-[0.82rem] text-muted-foreground transition-colors hover:bg-muted hover:text-heading"
            >
              <ChevronDown className="size-3.5" />
              {t('doc.diff.unchangedExpand', { n: row.count })}
            </button>
          ) : (
            <div
              key={row.change.block_id}
              data-diff-block-id={row.change.block_id}
              className={latestOnly && row.change.change === 'removed' ? 'hidden' : undefined}
              ref={(element) => {
                if (element) changeElementsRef.current.set(row.change.block_id, element)
                else changeElementsRef.current.delete(row.change.block_id)
              }}
            >
              <ChangeRow
                change={row.change}
                showBadge={showChangeBadges}
                showShell={showChangeShells}
                latestOnly={latestOnly}
                contextBeforeLines={
                  contextEnabled && row.change.block_id === firstChanged?.block_id
                    ? contextExpansion.beforeLines
                    : undefined
                }
                contextAfterLines={
                  contextEnabled && row.change.block_id === lastChanged?.block_id
                    ? contextExpansion.afterLines
                    : undefined
                }
              />
            </div>
          ),
        )}
        {hasContextAfter || hasExpandedContextAfter ? (
          <div className="mx-auto flex items-center gap-0.5">
            {hasContextAfter ? (
              <button type="button" onClick={expandContextAfter} className={contextButtonClassName}>
                <ChevronDown className="size-3.5" />
                {t('doc.diff.contextAfter')}
              </button>
            ) : null}
            {hasExpandedContextAfter ? (
              <button
                type="button"
                aria-label={t('doc.diff.contextAfterTighten')}
                title={t('doc.diff.contextAfterTighten')}
                onClick={tightenContextAfter}
                className={contextTightenButtonClassName}
              >
                <Minimize2 className="size-3" />
              </button>
            ) : null}
          </div>
        ) : null}
        {collapseUnchanged && !collapsed ? (
          <button
            type="button"
            onClick={() => setCollapsed(true)}
            className="flex cursor-pointer items-center justify-center gap-1.5 rounded-md border border-dashed border-border py-1.5 text-[0.82rem] text-muted-foreground transition-colors hover:bg-muted hover:text-heading"
          >
            <ChevronUp className="size-3.5" />
            {t('doc.diff.unchangedCollapse')}
          </button>
        ) : null}
      </div>
    </ReferenceResolutionProvider>
  )
}
