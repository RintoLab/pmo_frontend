import {
  annotationMarkClass,
  normalizeSelectionText,
  pickMarkKind,
  type TextMarkSpec,
} from '@/lib/annotations'
import type { Annotation, AnnotationKind, DocBlock } from '@/types/docs'

export type RevisionReaderBlock = Pick<DocBlock, 'id' | 'content'> & {
  readonly role?: 'title' | 'body'
  readonly position?: number | string
  readonly kind?: DocBlock['kind']
  readonly heading_level?: DocBlock['heading_level']
}

export type RevisionReaderSelectionAnchor =
  | { readonly kind: 'revision' }
  | { readonly kind: 'block'; readonly blockId: string }
  | {
      readonly kind: 'selection'
      readonly blockId: string
      readonly selection: { start: number; end: number; quote: string }
    }

export type RevisionAccessState = 'active' | 'access_lost' | 'committed'

export type RevisionComposeDraft = {
  readonly block_id: string
  readonly selected_text: string
  readonly selection?: { start: number; end: number; quote: string }
}

/**
 * Split a block's raw text into [prefix, excerpt, suffix] using UTF-8 byte offsets.
 * Returns null if offsets are out of bounds, split a UTF-8 codepoint, or disagree with quote.
 */
export function exactUtf8Excerpt(
  text: string,
  selection: { start: number; end: number; quote?: string | null },
): [string, string, string] | null {
  const { start, end, quote } = selection
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start >= end) {
    return null
  }
  const bytes = new TextEncoder().encode(text)
  if (end > bytes.length) return null
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
  try {
    const excerpt = decoder.decode(bytes.subarray(start, end))
    if (quote != null && excerpt !== quote) return null
    return [
      decoder.decode(bytes.subarray(0, start)),
      excerpt,
      decoder.decode(bytes.subarray(end)),
    ]
  } catch {
    return null
  }
}

export function resolveTitleBlock<T extends RevisionReaderBlock>(
  blocks: readonly T[],
  fallbackTitle: string,
): { titleBlock: T | null; titleText: string; bodyBlocks: T[] } {
  const titleBlock = blocks.find((block) => block.role === 'title') ?? null
  const titleText = titleBlock?.content?.trim() || fallbackTitle
  const bodyBlocks = titleBlock
    ? blocks.filter((block) => block.id !== titleBlock.id)
    : [...blocks]
  return { titleBlock, titleText, bodyBlocks }
}

function normalizeReadOnlyToken(value: string): string {
  return value.trim().toLowerCase().replace(/[\s_-]+/g, '')
}

/**
 * Format the read-only banner without duplicating the base label when the reason
 * is already equivalent (e.g. "只读" + "只读" or "Read-only" + "Read only").
 */
export function formatReadOnlyBanner(
  readOnlyLabel: string,
  readOnlyReason: string | null | undefined,
): { label: string; detail: string | null } | null {
  const trimmedReason = readOnlyReason?.trim() ?? ''
  if (!trimmedReason) return null
  const trimmedLabel = readOnlyLabel.trim()
  if (normalizeReadOnlyToken(trimmedReason) === normalizeReadOnlyToken(trimmedLabel)) {
    return { label: trimmedLabel, detail: null }
  }
  return { label: trimmedLabel, detail: trimmedReason }
}

export function shouldShowSelectionComposer(options: {
  composerOpen: boolean
  readOnly: boolean
  hasDraft: boolean
}): boolean {
  return options.composerOpen && (!options.readOnly || options.hasDraft)
}

export function shouldShowQuoteReview(options: {
  hasRequest: boolean
  readOnly: boolean
  hasDraft: boolean
  isCommentAction: boolean
}): boolean {
  return (
    options.hasRequest &&
    (!options.readOnly || options.hasDraft || !options.isCommentAction)
  )
}

export function buildRevisionMarksByBlock(
  blocks: readonly RevisionReaderBlock[],
  annotations: readonly Annotation[],
  options: {
    focusedId?: string | null
    hoveredId?: string | null
    composeDrafts?: readonly RevisionComposeDraft[]
  } = {},
): Map<string, TextMarkSpec[]> {
  const { focusedId = null, hoveredId = null, composeDrafts = [] } = options
  const blockContentById = new Map(blocks.map((block) => [block.id, block.content]))
  const map = new Map<string, TextMarkSpec[]>()

  type SpanBucket = {
    needle: string
    sourceRange?: { source: string; start: number; end: number }
    ids: string[]
    kinds: AnnotationKind[]
    focused: boolean
    hovered: boolean
  }
  const bucketsByBlock = new Map<string, Map<string, SpanBucket>>()

  for (const ann of annotations) {
    for (const anchor of ann.anchors) {
      if (anchor.stale) continue
      const rawNeedle = anchor.selected_text?.trim()
      if (!rawNeedle) continue
      const needle = normalizeSelectionText(rawNeedle)
      if (!needle) continue

      const blockSource = blockContentById.get(anchor.block_id)
      const sourceRange =
        ann.selection && blockSource
          ? { source: blockSource, start: ann.selection.start, end: ann.selection.end }
          : undefined
      const spanKey = sourceRange
        ? `${sourceRange.start}:${sourceRange.end}:${needle}`
        : `text:${needle}`

      let blockMap = bucketsByBlock.get(anchor.block_id)
      if (!blockMap) {
        blockMap = new Map()
        bucketsByBlock.set(anchor.block_id, blockMap)
      }
      let bucket = blockMap.get(spanKey)
      if (!bucket) {
        bucket = {
          needle,
          sourceRange,
          ids: [],
          kinds: [],
          focused: false,
          hovered: false,
        }
        blockMap.set(spanKey, bucket)
      }
      if (!bucket.ids.includes(ann.id)) {
        bucket.ids.push(ann.id)
        bucket.kinds.push(ann.kind)
      }
      if (focusedId === ann.id) bucket.focused = true
      if (hoveredId === ann.id) bucket.hovered = true
    }
  }

  for (const [blockId, spanMap] of bucketsByBlock) {
    const marks: TextMarkSpec[] = []
    for (const bucket of spanMap.values()) {
      const tone = bucket.focused ? 'focus' : bucket.hovered ? 'preview' : 'idle'
      const kind = pickMarkKind(bucket.kinds)
      marks.push({
        needle: bucket.needle,
        sourceRange: bucket.sourceRange,
        className: annotationMarkClass(kind, tone),
        annotationId: bucket.ids[0],
        annotationIds: bucket.ids.length > 1 ? bucket.ids : undefined,
      })
    }
    map.set(blockId, marks)
  }

  for (const draft of composeDrafts) {
    const needle = normalizeSelectionText(draft.selected_text)
    if (!needle) continue
    const blockSource = blockContentById.get(draft.block_id)
    const sourceRange =
      draft.selection && blockSource
        ? { source: blockSource, start: draft.selection.start, end: draft.selection.end }
        : undefined
    const list = map.get(draft.block_id) ?? []
    list.push({
      needle,
      sourceRange,
      className: annotationMarkClass('comment', 'focus'),
      annotationId: 'compose',
    })
    map.set(draft.block_id, list)
  }

  return map
}

export function buildBlockToneByBlock(
  annotations: readonly Annotation[],
  focusedId: string | null,
  hoveredId: string | null,
): Map<string, 'focus' | 'preview' | 'idle'> {
  const rank = { idle: 1, preview: 2, focus: 3 } as const
  const result = new Map<string, 'focus' | 'preview' | 'idle'>()
  for (const ann of annotations) {
    const tone: 'focus' | 'preview' | 'idle' =
      ann.id === focusedId ? 'focus' : ann.id === hoveredId ? 'preview' : 'idle'
    for (const anchor of ann.anchors) {
      if (anchor.stale) continue
      const current = result.get(anchor.block_id)
      if (!current || rank[tone] > rank[current]) {
        result.set(anchor.block_id, tone)
      }
    }
  }
  return result
}
