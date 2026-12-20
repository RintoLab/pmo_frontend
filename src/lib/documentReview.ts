import { diffWords } from '@/lib/lineDiff'
import { parseMarkdownSegments } from '@/lib/markdownSegments'
import { headPrecondition } from '@/lib/documentPolicy'
import type { BlockPredecessor, ScopedBlockOperation, ScopedContentUpdate, WorkingCopiesProjection } from '@/types/documentPolicy'
import type {
  Annotation, BlockOperation, ContentUpdate, DocBlock, DocumentProposal, ReviewProposal, WorkingBlock, WorkingCopy,
} from '@/types/docs'

export function proposalsAtBlocks(blocks: DocBlock[], proposals: ReviewProposal[]) {
  const ids = new Set(blocks.map((block) => block.id))
  const at = new Map<string | null, ReviewProposal[]>()
  for (const proposal of proposals) {
    if (proposal.operation === 'title') continue
    const anchor = proposal.operation === 'insert'
      ? (proposal.anchors ?? [proposal.after_block_id ?? null])
          .find((id) => id === null || ids.has(id)) ?? null
      : proposal.block_id
    if (anchor !== null && !ids.has(anchor)) continue
    const group = at.get(anchor) ?? []
    group.push(proposal)
    at.set(anchor, group)
  }
  return at
}

export function conflictsInSelection(proposals: ReviewProposal[], selected: ReadonlySet<string>) {
  return proposals.filter((p) => selected.has(p.id) &&
    p.conflicting_proposal_ids.some((id) => selected.has(id)))
}

export function discussionIsHistorical(ann: Annotation, revisionId: string, activeProposals: ReadonlySet<string>) {
  if (ann.proposal_id) return !activeProposals.has(ann.proposal_id)
  return ann.revision_id !== revisionId
}

export function selectionForQuote(source: string, quote: string) {
  const start = source.indexOf(quote)
  if (!quote || start < 0 || source.indexOf(quote, start + 1) >= 0) return undefined
  return utf8Selection(source, start, start + quote.length)
}

export function utf8Selection(source: string, start: number, end: number) {
  const encoder = new TextEncoder()
  return { start: encoder.encode(source.slice(0, start)).length, end: encoder.encode(source.slice(0, end)).length }
}

export type ExactQuote = { start: number; end: number; quote: string }

function isCharacterBoundary(source: string, offset: number) {
  const left = source.charCodeAt(offset - 1), right = source.charCodeAt(offset)
  return !(left >= 0xd800 && left <= 0xdbff && right >= 0xdc00 && right <= 0xdfff)
}

export function exactSourceSelection(source: string, start: number, end: number): ExactQuote | undefined {
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start >= end || end > source.length ||
      !isCharacterBoundary(source, start) || !isCharacterBoundary(source, end)) return undefined
  return { ...utf8Selection(source, start, end), quote: source.slice(start, end) }
}

export function textareaSelection(source: string, start: number, end: number): ExactQuote | undefined {
  // HTML textareas normalize CRLF/CR to LF. Preserve the original source bytes and quote.
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start >= end) return undefined
  if (!source.includes('\r')) return exactSourceSelection(source, start, end)
  let rawStart = 0
  let rawEnd = 0
  for (let i = 0; i < end; i++) {
    if (rawEnd >= source.length) return undefined
    rawEnd += source[rawEnd] === '\r' && source[rawEnd + 1] === '\n' ? 2 : 1
    if (i + 1 === start) rawStart = rawEnd
  }
  return exactSourceSelection(source, rawStart, rawEnd)
}

/** Use rendered offsets only when the full text establishes their mapping. */
export function renderedSourceSelection(source: string, rendered: string, start: number, end: number): ExactQuote | undefined {
  const visible = exactSourceSelection(rendered, start, end)
  if (!visible) return undefined
  if (source === rendered) return visible
  if (source.replace(/\r\n?/g, '\n') === rendered) return textareaSelection(source, start, end)
  // Markdown parsing can change offsets. In that case retain the unique-quote
  // path, but do not translate an ambiguous occurrence or a partial match.
  if (!selectionForQuote(rendered, visible.quote)) return undefined
  const sourceOffset = source.indexOf(visible.quote)
  if (!selectionForQuote(source, visible.quote)) return undefined
  return exactSourceSelection(source, sourceOffset, sourceOffset + visible.quote.length)
}

export type BlockQuoteSegment = { block_id: string; selection: ExactQuote | undefined }

/** Pass only the rendered content elements, in document order (not previews or controls). */
export function renderedQuoteSegments(range: Range, blocks: readonly { block_id: string; source: string; element: HTMLElement }[]): BlockQuoteSegment[] {
  if (range.collapsed) return []
  return blocks.flatMap(({ block_id, source, element }) => {
    if (!range.intersectsNode(element)) return []
    const full = element.ownerDocument.createRange()
    full.selectNodeContents(element)
    const rendered = full.toString()
    const prefix = (node: Node, offset: number) => {
      const edge = full.comparePoint(node, offset)
      if (edge < 0) return 0
      if (edge > 0) return rendered.length
      const part = full.cloneRange()
      part.setEnd(node, offset)
      return part.toString().length
    }
    const start = prefix(range.startContainer, range.startOffset)
    const end = prefix(range.endContainer, range.endOffset)
    return start < end ? [{ block_id, selection: renderedSourceSelection(source, rendered, start, end) }] : []
  })
}

/** Build separate single-block anchors only after every segment was confirmed in the UI. */
export function revisionQuoteTargets(revisionId: string, segments: readonly BlockQuoteSegment[]) {
  if (!revisionId || !segments.length || new Set(segments.map(s => s.block_id)).size !== segments.length) return null
  const targets: { revision_id: string; block_id: string; selection: ExactQuote }[] = []
  for (const { block_id, selection } of segments) {
    if (!block_id || !selection) return null
    targets.push({ revision_id: revisionId, block_id, selection })
  }
  return targets
}

export type ChangeHighlight = { start: number; end: number; change: 'add' | 'del' }

export const INLINE_DIFF_CLASSES = {
  add: 'bg-emerald-500/15 text-emerald-900 underline decoration-emerald-700 underline-offset-2 dark:text-emerald-200',
  del: 'bg-rose-500/15 text-rose-900 line-through dark:text-rose-200',
}

export function blockDiffPresentation(before: string, after: string) {
  const leftSegments = parseMarkdownSegments(before)
  const rightSegments = parseMarkdownSegments(after)
  const extra = leftSegments.length && leftSegments.every((s, i) => s.kind === rightSegments[i]?.kind)
    ? rightSegments[leftSegments.length] : undefined
  const rightPrefix = extra ? after.slice(0, extra.sourceStart).trimEnd() : after
  const wordDiff = diffWords(before, rightPrefix)
  if (extra) wordDiff.after.push({ changed: true, text: after.slice(rightPrefix.length) })
  function separate(text: string, side: 'before' | 'after') {
    let start = 0
    const highlights = wordDiff[side].flatMap((word): ChangeHighlight[] => {
      const offset = start
      start += word.text.length
      return word.changed ? [{ start: offset, end: start, change: side === 'before' ? 'del' : 'add' }] : []
    })
    return { text, highlights }
  }
  const parts = { before: separate(before, 'before'), after: separate(after, 'after') }
  let text = ''
  const highlights: ChangeHighlight[] = []
  const push = (value: string, change: ChangeHighlight['change']) => {
    if (!value) return
    highlights.push({ start: text.length, end: text.length + value.length, change })
    text += value
  }
  const left = wordDiff.before.map((word) => ({ ...word }))
  const right = wordDiff.after.map((word) => ({ ...word }))
  let i = 0
  let j = 0
  while (i < left.length || j < right.length) {
    const old = left[i]
    const next = right[j]
    const removed = old?.changed ? old.text : ''
    const inserted = next?.changed ? next.text : ''
    // Don't synthesize malformed Markdown when replacing syntax or block structure.
    if (removed && /[\n\r`*_\\[\]<>|#~!]/u.test(removed) && (inserted || after)) {
      return { ...parts, inline: null }
    }
    push(removed, 'del')
    push(inserted, 'add')
    if (removed) i++
    if (inserted) j++
    if (removed || inserted) continue
    const count = Math.min(old?.text.length ?? 0, next?.text.length ?? 0)
    if (!count || old.text.slice(0, count) !== next.text.slice(0, count)) return { ...parts, inline: null }
    text += old.text.slice(0, count)
    old.text = old.text.slice(count)
    next.text = next.text.slice(count)
    if (!old.text) i++
    if (!next.text) j++
  }
  return { ...parts, inline: { text, highlights } }
}

export function documentContentUpdate(
  copy: WorkingCopy, title: string, blocks: WorkingBlock[], resolve: string[],
): ContentUpdate {
  const ops = blockOperations(copy.blocks, blocks)
  return {
    base_revision_id: copy.base_revision_id,
    working_copy_version: copy.version,
    ...(title === copy.title ? {} : { title }),
    ...(ops.length || resolve.length ? { block_ops: ops } : {}),
    ...(resolve.length ? { resolve_pending_ids: resolve } : {}),
  }
}

function blockOperations(before: WorkingBlock[], blocks: WorkingBlock[]): BlockOperation[] {
  const original = new Map(before.map((block) => [block.block_id, block.content]))
  const kept = new Set(blocks.map((block) => block.block_id))
  const order = before.map((block) => block.block_id).filter((id) => kept.has(id))
  const ops: BlockOperation[] = before.filter((block) => !kept.has(block.block_id))
    .map(({ block_id }) => ({ op: 'delete', block_id }))
  blocks.forEach(({ block_id, content }, index) => {
    const after_block_id = blocks[index - 1]?.block_id ?? null
    const oldIndex = order.indexOf(block_id, index)
    if (oldIndex < 0) {
      ops.push({ op: 'insert_after', block_id, content, after_block_id })
    } else {
      if (original.get(block_id) !== content) ops.push({ op: 'update', block_id, content })
      if (oldIndex !== index) {
        ops.push({ op: 'move_after', block_id, after_block_id })
        order.splice(oldIndex, 1)
      }
    }
    if (oldIndex !== index) order.splice(index, 0, block_id)
  })
  return ops
}

export function scopedBlockOperations(before: WorkingBlock[], blocks: WorkingBlock[]): ScopedBlockOperation[] {
  return withClientRefs(blockOperations(before, blocks))
}

function withClientRefs(ops: BlockOperation[]): ScopedBlockOperation[] {
  const inserted = new Set<string>()
  function predecessor(id: string | null): BlockPredecessor {
    return id !== null && inserted.has(id) ? { after_client_ref: id } : { after_block_id: id }
  }
  return ops.map(op => {
    if (op.op === 'insert_after') {
      const anchor = predecessor(op.after_block_id)
      inserted.add(op.block_id)
      return { op: 'insert_after', client_ref: op.block_id, content: op.content, ...anchor }
    }
    if (op.op === 'move_after') return { op: 'move_after', block_id: op.block_id, ...predecessor(op.after_block_id) }
    return op
  })
}

/** Build only against the captured response to this editor's actor_id=me read. */
export function scopedContentUpdate(
  read: WorkingCopiesProjection,
  title: string,
  blocks: WorkingBlock[],
  resolve: string[],
  format: 'blocks_v2' | 'legacy',
): ScopedContentUpdate | null {
  const head = headPrecondition(read)
  const [copy] = read.working_copies
  if (!head || read.working_copies.length !== 1 || !copy || copy.base_revision_id !== head.base_revision_id ||
      read.publish_mode === 'read_only' || (head.scope === 'native' && format !== 'blocks_v2')) return null
  if (read.scope === 'requirement' && (
    read.status === 'applied' || (read.status === 'draft') !== (read.publish_mode === 'direct')
  )) return null

  const before = copy.blocks.filter(block => block.role !== 'title')
  const legacy = format === 'legacy'
  const ops = blockOperations(before, blocks)
  const changedTitle = title !== copy.title
  if (!changedTitle && !ops.length && !resolve.length) return null
  const content = changedTitle ? { title } : {}
  if (read.publish_mode === 'direct') {
    if (resolve.length || copy.id !== null || copy.persisted) return null
    if (legacy && head.scope === 'requirement') {
      return { ...head, intent: 'publish_now', expected_mode: 'direct', ...content, block_ops: ops }
    }
    return { ...head, intent: 'publish_now', expected_mode: 'direct', ...content, block_ops: withClientRefs(ops) }
  }
  const version = copy.version
  if (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 0 ||
      (!legacy && ((copy.id === null) !== (version === 0) || copy.persisted !== (version > 0)))) return null
  const draft = { intent: 'proposal_only', expected_mode: 'manual', working_copy_version: version,
    ...(resolve.length ? { resolve_pending_ids: [...resolve] } : {}) } as const
  if (legacy && head.scope === 'requirement') {
    return { ...head, ...draft, ...content, block_ops: ops }
  }
  return { ...head, ...draft, ...content, working_copy_id: copy.id, block_ops: withClientRefs(ops) }
}

export function proposalBlockLabel(proposal: DocumentProposal, blocks: DocBlock[]) {
  const id = proposal.operation === 'move' || proposal.operation === 'insert'
    ? proposal.after_block_id : proposal.block_id
  return id ? blocks.findIndex((b) => b.id === id) + 1 : 0
}
