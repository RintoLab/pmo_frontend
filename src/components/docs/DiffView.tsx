import { useMemo, useState, type ReactNode } from 'react'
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
function ModifiedBody({ change }: { change: BlockChange }) {
  const rows = useMemo(
    () => pairDiffLines(diffLines(change.before ?? '', change.after ?? '')),
    [change.before, change.after],
  )
  const mono = change.kind === 'code' || change.kind === 'table'
  return (
    <div
      className={cn(
        'overflow-x-auto rounded-md border border-border bg-card text-[0.94em] leading-relaxed',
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
  badge: ReactNode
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
      <div className="mb-1 flex items-center gap-2">{badge}</div>
      {children}
    </div>
  )
}

function ChangeRow({ change }: { change: BlockChange }) {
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

  switch (change.change) {
    case 'added':
      return (
        <ChangeShell
          tone="added"
          badge={
            <Badge variant="success">{t('doc.diff.added')}</Badge>
          }
        >
          <BlockView block={after} />
        </ChangeShell>
      )
    case 'removed':
      return (
        <ChangeShell
          tone="removed"
          badge={<Badge variant="danger">{t('doc.diff.removed')}</Badge>}
        >
          <div className="opacity-70 [&_p]:my-1 [&_blockquote]:my-1 [&_figure]:my-1 [&_ul]:my-1 [&_ol]:my-1">
            <BlockView block={before} />
          </div>
        </ChangeShell>
      )
    case 'modified':
      return (
        <ChangeShell
          tone="modified"
          badge={<Badge variant="warning">{t('doc.diff.modified')}</Badge>}
        >
          <ModifiedBody change={change} />
        </ChangeShell>
      )
    case 'moved':
      return (
        <ChangeShell
          tone="moved"
          badge={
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
          }
        >
          <BlockView block={after} />
        </ChangeShell>
      )
    case 'unchanged':
    default:
      return <BlockView block={after} />
  }
}

export function DiffView({ diff }: { diff: DocDiff }) {
  const t = useT()
  const [collapsed, setCollapsed] = useState(true)
  const rows = useMemo(() => foldRows(diff.changes, collapsed), [diff.changes, collapsed])
  const hasChanges = diff.changes.some((c) => c.change !== 'unchanged')
  const referenceSources = diff.changes.flatMap((change) => {
    // Modified rows are deliberately excluded for the same atomic-token reason as above.
    if (change.change === 'modified') return []
    const content = change.change === 'removed' ? change.before : change.after
    return content ? [{ content, kind: change.kind }] : []
  })

  if (!hasChanges) {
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
            <ChangeRow key={row.change.block_id} change={row.change} />
          ),
        )}
        {!collapsed ? (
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
