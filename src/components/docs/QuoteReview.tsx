import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import { Textarea } from '@/components/ui/textarea'
import { useT } from '@/i18n/context'
import { revisionQuoteTargets, textareaSelection, type BlockQuoteSegment, type ExactQuote } from '@/lib/documentReview'
import type { Annotation } from '@/types/docs'
import type { SelectionAction } from './SelectionActionMenu'

/** Preserve a readable source anchor even when Markdown does not map to a unique DOM range. */
export function SourceQuote({ annotation }: { annotation: Annotation }) {
  const t = useT()
  const { selection, block_text: source, selected_text: quote } = annotation
  if (!selection || !source || !quote) return null
  const { start, end } = selection
  const bytes = new TextEncoder().encode(source)
  if (start < 0 || start >= end || end > bytes.length) return null
  const decode = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
  let prefix, suffix
  try {
    if (decode.decode(bytes.subarray(start, end)) !== quote) return null
    prefix = decode.decode(bytes.subarray(0, start))
    suffix = decode.decode(bytes.subarray(end))
  } catch { return null }
  return <details className="min-w-0 text-xs">
    <summary className="cursor-pointer text-primary">{t('docReview.originalRange')} · UTF-8 [{start},{end})</summary>
    <pre className="max-h-32 overflow-y-auto whitespace-pre-wrap break-all">{prefix.slice(-60)}<mark>{quote}</mark>{suffix.slice(0, 60)}</pre>
  </details>
}

export type QuoteReviewRequest = {
  revision: string
  action: SelectionAction
  parts: (BlockQuoteSegment & { source: string })[]
}

// Chromium does not move the caret with arrow keys in a read-only textarea.
// Keep the source immutable while supporting keyboard-only range selection.
function moveSourceCaret(event: KeyboardEvent<HTMLTextAreaElement>) {
  const { key, ctrlKey, metaKey, altKey, shiftKey, currentTarget: field } = event
  if (altKey) return
  const { selectionStart: start, selectionEnd: end, value } = field
  const backward = field.selectionDirection === 'backward'
  const anchor = backward ? end : start
  const focus = backward ? start : end
  let next: number
  if ((ctrlKey || metaKey) && (key === 'Home' || key === 'End')) {
    next = key === 'Home' ? 0 : value.length
  } else if (!ctrlKey && !metaKey && (key === 'ArrowLeft' || key === 'ArrowRight')) {
    if (typeof Intl.Segmenter !== 'function') return
    const left = key === 'ArrowLeft'
    if (!shiftKey && start !== end) next = left ? start : end
    else {
      const segment = new Intl.Segmenter().segment(value).containing(left ? focus - 1 : focus)
      if (!segment) return
      next = left ? segment.index : segment.index + segment.segment.length
    }
  } else return
  event.preventDefault()
  if (!shiftKey) field.setSelectionRange(next, next)
  else field.setSelectionRange(Math.min(anchor, next), Math.max(anchor, next), next < anchor ? 'backward' : 'forward')
}

// Each confirmation writes one independent thread. Never fan out a single click,
// replay a successful segment, or downgrade a missing range to a whole-block post.
export function QuoteReview({
  request,
  readOnly = false,
  onDirtyChange,
  onClose,
  onCreate,
  onComplete,
}: {
  request: QuoteReviewRequest
  readOnly?: boolean
  onDirtyChange?: (dirty: boolean) => void
  onClose: () => void
  onCreate: (body: string, target: { revision_id: string; block_id: string; selection: ExactQuote }) => Promise<string>
  onComplete: (ids: string[]) => void
}) {
  const t = useT()
  const { revision, action, parts } = request
  const intro = useRef<HTMLParagraphElement>(null)
  const [items, setItems] = useState(() => parts.map(part => ({
    ...part, id: '', body: action === 'chat' ? '' : t(`ann.kind.${action}.defaultBody`),
  })))
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const dirty = items.some((item) => !item.id && (action === 'comment' ? item.body.trim().length > 0 : Boolean(item.selection)))
  useEffect(() => {
    onDirtyChange?.(dirty)
    return () => {
      if (dirty) onDirtyChange?.(false)
    }
  }, [dirty, onDirtyChange])
  function update(index: number, change: Partial<typeof items[number]>) {
    setItems(old => old.map((item, i) => index === i ? { ...item, ...change } : item))
  }
  async function submit(index: number) {
    const item = items[index]
    const target = revisionQuoteTargets(revision, [item])?.[0]
    if (readOnly || busy || failed || item.id || !target || (action !== 'chat' && !item.body.trim())) return
    setBusy(true)
    try {
      const id = await onCreate(item.body.trim(), target)
      update(index, { id })
      const ids = items.map((row, i) => i === index ? id : row.id)
      if (ids.every(Boolean)) onComplete(ids)
    } catch {
      // The write may have reached the server. Require checking the thread list first.
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  const lockedForEdit = readOnly || failed
  return <Modal open wide title={t('ann.compose.onSelection')}
    onOpenAutoFocus={event => { event.preventDefault(); intro.current?.focus() }}
    onClose={() => { if (!busy) onClose() }}>
    <div data-ann-composer className="min-w-0 space-y-4">
      <p ref={intro} tabIndex={-1} className="text-sm">{t('docReview.reviewSource')}</p>
      <p className="break-all text-xs text-muted-foreground">{revision}</p>
      {items.map(({ block_id, source, selection, body, id }, i) => <fieldset key={block_id}
        disabled={busy || !!id} className="min-w-0 space-y-2 rounded-md border border-border p-3">
        <legend className="px-1 text-sm font-semibold">{t('docReview.sourcePart', { n: i + 1, total: items.length })}</legend>
        <Textarea readOnly value={source} rows={3} aria-label={t('docReview.sourceText')}
          className="font-mono text-sm" onKeyDown={moveSourceCaret} onSelect={e => {
            if (lockedForEdit) return
            const { selectionStart, selectionEnd } = e.currentTarget
            update(i, { selection: textareaSelection(source, selectionStart, selectionEnd) })
          }} />
        <p role="status" className="max-h-28 overflow-y-auto whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">
          {selection ? <><span className="text-xs">UTF-8 [{selection.start},{selection.end}) </span><mark>{selection.quote}</mark></> : t('docReview.reselectSource')}
        </p>
        {action === 'comment' && <Textarea rows={2} aria-label={t('ann.compose.placeholder')} value={body}
          readOnly={lockedForEdit}
          onChange={e => update(i, { body: e.target.value })} />}
        <Button type="button" size="sm" onClick={() => void submit(i)} disabled={lockedForEdit || !selection || (action !== 'chat' && !body.trim())}>
          {id ? t('docReview.partSaved') : t('docReview.confirmPart', { action: action === 'chat' ? t('ann.menu.chat') : t(`ann.kind.${action}`) })}
        </Button>
      </fieldset>)}
      {failed && <p role="alert">{t('docReview.checkThreads')}</p>}
    </div>
  </Modal>
}
