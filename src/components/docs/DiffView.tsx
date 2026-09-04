import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronUp, MoveVertical } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { BlockView } from '@/components/docs/BlockView'
import { InlineMarkdown } from '@/components/docs/InlineMarkdown'
import { ReferenceResolutionProvider } from '@/components/docs/ReferenceResolution'
import { useT } from '@/i18n/context'
import { cn } from '@/lib/utils'
import { diffLines, pairDiffLines, type WordSegment } from '@/lib/lineDiff'
import type { BlockChange, DocDiff } from '@/types/docs'

/** 折叠阈值：连续未变更 block 数超过该值时收起 */
const COLLAPSE_THRESHOLD = 3

type Row =
  | { kind: 'change'; change: BlockChange }
  | { kind: 'collapsed'; count: number; key: string }

/** 把连续 unchanged 折叠成一行占位 */
function foldRows(changes: BlockChange[], collapsed: boolean): Row[] {
  const rows: Row[] = []
  let run: BlockChange[] = []
  const flush = () => {
    if (run.length === 0) return
    if (collapsed && run.length >= COLLAPSE_THRESHOLD) {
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
  flush()
  return rows
}

function WordText({ words, changedClass }: { words: WordSegment[]; changedClass: string }) {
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

/** modified block 内部：before/after 行级 diff + 配对行词级高亮 */
function ModifiedBody({ change, flat = false }: { change: BlockChange; flat?: boolean }) {
  const rows = useMemo(
    () => pairDiffLines(diffLines(change.before ?? '', change.after ?? '')),
    [change.before, change.after],
  )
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
                changedClass={
                  row.type === 'del'
                    ? 'bg-destructive-soft text-destructive'
                    : 'bg-success-soft text-success'
                }
              />
            ) : mono ? (
              row.text
            ) : (
              // Word-level diff can split a Markdown link into partial tokens. Until
              // links are atomic diff tokens, references must stay plain in modified rows.
              <InlineMarkdown text={row.text} renderRintoReferences={false} />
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
}: {
  change: BlockChange
  showBadge: boolean
  showShell: boolean
  latestOnly: boolean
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
        <ModifiedBody change={change} flat={!showShell} />,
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
}: DiffViewProps) {
  const t = useT()
  const [collapsed, setCollapsed] = useState(collapseUnchanged)
  const changeElementsRef = useRef(new Map<string, HTMLDivElement>())
  const onActiveBlockChangeRef = useRef(onActiveBlockChange)
  const focusBlockIdRef = useRef(focusBlockId)
  onActiveBlockChangeRef.current = onActiveBlockChange
  focusBlockIdRef.current = focusBlockId
  const rows = useMemo(
    () => foldRows(diff.changes, collapseUnchanged && collapsed),
    [collapseUnchanged, collapsed, diff.changes],
  )
  const hasChanges = diff.changes.some((c) => c.change !== 'unchanged')
  const changedBlockKey = diff.changes
    .filter((change) => change.change !== 'unchanged')
    .map((change) => change.block_id)
    .join(',')
  const referenceSources = diff.changes.flatMap((change) => {
    if (latestOnly) return change.after ? [{ content: change.after, kind: change.kind }] : []
    // Modified rows are deliberately excluded for the same atomic-token reason as above.
    if (change.change === 'modified') return []
    const content = change.change === 'removed' ? change.before : change.after
    return content ? [{ content, kind: change.kind }] : []
  })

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

  return (
    <ReferenceResolutionProvider sources={referenceSources}>
      <div className="flex flex-col gap-2.5">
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
              />
            </div>
          ),
        )}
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
