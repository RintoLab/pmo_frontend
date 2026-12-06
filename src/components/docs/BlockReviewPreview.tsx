import { useRef, useState, type ReactNode } from 'react'
import { MessageSquare } from 'lucide-react'
import { ProposalDiff } from '@/components/docs/ProposalDiff'
import { useT } from '@/i18n/context'
import { cn } from '@/lib/utils'
import type { Actor } from '@/types/api'
import type { DocBlock, ReviewProposal } from '@/types/docs'

export function BlockReviewPreview({ proposals, actors, blocks, version, headingIds, discussionCount,
  children, onDiscuss }: {
  proposals: ReviewProposal[]
  actors: ReadonlyMap<string, Actor>
  blocks: DocBlock[]
  version: string
  headingIds?: readonly string[]
  discussionCount?: number
  children?: ReactNode
  onDiscuss: (proposal?: ReviewProposal) => void
}) {
  const t = useT()
  const [choice, setChoice] = useState<{ actor: string; ids: string } | null>(null)
  const buttons = useRef(new Map<string, HTMLButtonElement>())
  const groups = new Map<string, ReviewProposal[]>()
  for (const proposal of proposals) {
    const group = groups.get(proposal.actor_id) ?? []
    group.push(proposal)
    groups.set(proposal.actor_id, group)
  }
  const signature = (rows: ReviewProposal[]) => rows.map((p) => p.id).sort().join(':')
  const candidate = choice ? groups.get(choice.actor) : undefined
  const active = candidate && choice?.ids === signature(candidate) ? candidate : undefined
  const activeId = active?.[0]?.actor_id
  const name = (id: string) => actors.get(id)?.name ?? id.slice(0, 8)

  if (groups.size === 0 && !discussionCount) return children
  return (
    <div className={cn('flow-root min-w-0', active && 'rounded-lg border-s-2 border-muted-foreground/40 bg-muted/55 px-3 pb-2')}>
      <div className="group/actors float-end ms-2 flex max-w-full flex-wrap items-center justify-end gap-y-1 pt-1" data-review-controls>
        {discussionCount ? <button type="button"
          className="me-2 inline-flex min-h-8 items-center gap-1 rounded-full px-2 text-xs text-muted-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
          aria-label={t('docReview.discussions', { n: discussionCount })} onClick={() => onDiscuss()}>
          <MessageSquare className="size-3.5" aria-hidden />{discussionCount}
        </button> : null}
        {[...groups].map(([id, rows], index) => {
          const actor = actors.get(id)
          const selected = id === activeId
          return <button type="button" key={id} ref={(node) => {
            if (node) buttons.current.set(id, node)
            else buttons.current.delete(id)
          }}
            aria-label={t('docReview.previewActor', { name: name(id) })}
            aria-pressed={selected}
            title={t('docReview.previewActor', { name: name(id) })}
            onClick={() => setChoice(selected ? null : { actor: id, ids: signature(rows) })}
            onKeyDown={(event) => {
              if (event.key !== 'Escape' || !activeId) return
              event.stopPropagation()
              setChoice(null)
            }}
            className={cn(
              'relative isolate grid size-7 shrink-0 place-items-center rounded-full border-2 border-background bg-primary-soft text-[0.7rem] font-bold text-primary shadow-sm transition-[margin,transform,box-shadow] duration-150 motion-reduce:translate-y-0 motion-reduce:transition-none motion-reduce:duration-0',
              index > 0 && '-ms-1.5 group-hover/actors:ms-0.5 group-focus-within/actors:ms-0.5',
              'hover:z-10 hover:-translate-y-0.5 focus-visible:z-20 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring',
              selected && 'z-10 -translate-y-0.5 ring-1 ring-primary ring-offset-1 ring-offset-background',
            )}
          >{actor?.avatar_url ? <img src={actor.avatar_url} alt="" className="size-full rounded-full object-cover" />
              : <span aria-hidden>{[...name(id)][0]}</span>}</button>
        })}
      </div>
      {active && activeId ? <>
        <div data-review-controls className="min-h-8 pt-2 text-xs text-muted-foreground">
          <span role="status">{t('docReview.previewMeta', { name: name(activeId), version })}</span>
          <button type="button" className="ms-3 min-h-6 underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-ring"
            onClick={() => { setChoice(null); buttons.current.get(activeId)?.focus() }}>{t('docReview.original')}</button>
        </div>
        {!active.some((p) => p.operation === 'update' || p.operation === 'delete' || p.operation === 'move') && children}
        <div data-review-preview className="clear-both">
          {active.map((proposal) => <div key={proposal.id}>
            {proposal.operation === 'move' && active.some((p) => p.operation === 'update')
              ? <p className="text-xs text-muted-foreground">{t('docReview.moveAlso')}</p>
              : <ProposalDiff proposal={proposal} blocks={blocks} headingIds={proposal.operation === 'insert' ? undefined : headingIds} />}
            <button type="button" className="min-h-8 text-xs text-primary underline underline-offset-2"
              onClick={() => onDiscuss(proposal)}>{t('docReview.discussChange')}</button>
          </div>)}
        </div>
      </> : children}
    </div>
  )
}
