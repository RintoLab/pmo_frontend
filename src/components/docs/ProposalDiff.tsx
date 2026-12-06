import { useMemo } from 'react'
import { BlockView } from '@/components/docs/BlockView'
import { useT } from '@/i18n/context'
import { blockDiffPresentation, proposalBlockLabel } from '@/lib/documentReview'
import type { DocBlock, DocumentProposal } from '@/types/docs'

export function ProposalDiff({ proposal, blocks = [], headingIds }: {
  proposal: DocumentProposal
  blocks?: DocBlock[]
  headingIds?: readonly string[]
}) {
  const t = useT()
  const before = (proposal.before ?? '').replace(/\r\n?/g, '\n')
  const after = (proposal.after ?? '').replace(/\r\n?/g, '\n')
  const diff = useMemo(() => blockDiffPresentation(before, after), [before, after])
  const position = proposalBlockLabel(proposal, blocks)
  return <>
    {proposal.operation === 'move' && <p className="text-xs text-muted-foreground">
      {position ? t('docReview.afterBlock', { n: position })
        : proposal.after_block_id ? t('docReview.afterProposal') : t('docReview.atStart')}
    </p>}
    {diff.inline ? (
      <BlockView block={{ content: diff.inline.text, kind: proposal.operation === 'title' ? 'paragraph' : undefined }}
        headingIds={headingIds} highlights={diff.inline.highlights} renderLinks="source" />
    ) : (
      <div className="grid min-w-0 gap-1">
        {(['before', 'after'] as const).map((side) => <div key={side} className="min-w-0 border-s-2 border-border ps-3">
          <p className="text-xs text-muted-foreground">{t(`docReview.${side}`)}</p>
          <BlockView block={{ content: diff[side].text }} headingIds={side === 'after' ? headingIds : undefined}
            highlights={diff[side].highlights} renderLinks="source" />
        </div>)}
      </div>
    )}
  </>
}
