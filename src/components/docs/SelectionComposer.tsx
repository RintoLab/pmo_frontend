import { useEffect, useMemo, useRef, useState } from 'react'
import { X } from 'lucide-react'
import {
  appendAttachmentMarkdown,
  type AnnotationAttachmentPickerRenderer,
} from '@/components/docs/annotationAttachments'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useT } from '@/i18n/context'
import { cn } from '@/lib/utils'

function isApplePlatform(): boolean {
  if (typeof navigator === 'undefined') return false
  const nav = navigator as Navigator & {
    userAgentData?: { platform?: string }
  }
  const platform = nav.userAgentData?.platform ?? navigator.platform ?? ''
  if (/mac|iphone|ipad|ipod/i.test(platform)) return true
  return /Mac OS X|iPhone|iPad|iPod/.test(navigator.userAgent)
}

/**
 * 划选后就地弹出的批注输入框。
 * 划选焦点由正文 mark 高亮表达，弹层不再重复 quote。
 */
export function SelectionComposer({
  visible,
  readOnly = false,
  readOnlyReason = null,
  anchorRect,
  bottomInset = 0,
  renderAttachmentPicker,
  onDirtyChange,
  onSubmit,
  onClear,
}: {
  visible: boolean
  readOnly?: boolean
  readOnlyReason?: string | null
  /** 视口坐标 */
  anchorRect: DOMRect | null
  bottomInset?: number
  renderAttachmentPicker?: AnnotationAttachmentPickerRenderer
  onDirtyChange?: (dirty: boolean) => void
  onSubmit: (body: string) => Promise<void> | void
  onClear: () => void
}) {
  const t = useT()
  const apple = useMemo(() => isApplePlatform(), [])
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)
  const [body, setBody] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const areaRef = useRef<HTMLTextAreaElement>(null)

  const dirty = visible && body.trim().length > 0
  useEffect(() => {
    onDirtyChange?.(dirty)
    return () => {
      if (dirty) onDirtyChange?.(false)
    }
  }, [dirty, onDirtyChange])

  useEffect(() => {
    if (!visible) {
      setPos(null)
      setBody('')
      setSubmitting(false)
      return
    }
    const width = 320
    const approxHeight = 160
    const statusClearance =
      typeof window !== 'undefined' && window.matchMedia('(max-width: 640px)').matches
        ? 44
        : 24
    const bottomLimit = window.innerHeight - 12 - statusClearance - bottomInset
    if (!anchorRect) {
      setPos({
        top: Math.max(8, Math.min(96, bottomLimit - approxHeight)),
        left: Math.max(12, window.innerWidth / 2 - width / 2),
      })
      return
    }
    let top = anchorRect.bottom + 8
    if (top + approxHeight > bottomLimit) {
      top = Math.max(8, Math.min(anchorRect.top - approxHeight - 8, bottomLimit - approxHeight))
    }
    let left = anchorRect.left + anchorRect.width / 2 - width / 2
    left = Math.min(window.innerWidth - width - 12, Math.max(12, left))
    setPos({ top, left })
  }, [visible, anchorRect, bottomInset])

  useEffect(() => {
    if (!visible) return
    const id = window.requestAnimationFrame(() => {
      areaRef.current?.focus()
    })
    return () => window.cancelAnimationFrame(id)
  }, [visible])

  useEffect(() => {
    if (!visible) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        e.preventDefault()
        onClear()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [visible, submitting, onClear])

  if (!visible || !pos) return null

  async function submit() {
    const text = body.trim()
    if (readOnly || !text || submitting) return
    setSubmitting(true)
    try {
      await onSubmit(text)
      setBody('')
    } catch {
      // The caller reports the error. Preserve the unsent draft so the user can copy it.
    } finally {
      setSubmitting(false)
    }
  }

  function isSubmitMod(e: { metaKey: boolean; ctrlKey: boolean }): boolean {
    return apple ? e.metaKey : e.ctrlKey
  }

  return (
    <div
      role="dialog"
      aria-label={t('ann.compose.inlineLabel')}
      data-ann-composer="1"
      className={cn(
        'fixed z-50 w-[min(20rem,calc(100vw-1.5rem))] rounded-lg border border-border bg-card p-3 shadow-xl',
      )}
      style={{ top: pos.top, left: pos.left }}
      onMouseDown={(e) => e.stopPropagation()}
      onMouseUp={(e) => e.stopPropagation()}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="text-[0.82rem] font-medium text-heading">
          {t('ann.compose.inlineLabel')}
        </span>
        <button
          type="button"
          className="shrink-0 cursor-pointer rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-heading disabled:cursor-not-allowed disabled:opacity-50"
          disabled={submitting}
          onClick={onClear}
          aria-label={t('common.close')}
        >
          <X className="size-4" />
        </button>
      </div>

      <Textarea
        ref={areaRef}
        value={body}
        readOnly={readOnly}
        onChange={(e) => setBody(e.target.value)}
        placeholder={t('ann.compose.placeholder')}
        className="min-h-[4.5rem] text-[0.9rem]"
        rows={3}
        disabled={submitting}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && isSubmitMod(e)) {
            e.preventDefault()
            void submit()
          }
        }}
      />

      {readOnly ? (
        <p role="status" className="mt-1.5 text-xs text-muted-foreground">
          {readOnlyReason ?? t('doc.reader.readOnly')}
        </p>
      ) : null}

      {!readOnly && renderAttachmentPicker ? (
        <div className="mt-2">
          {renderAttachmentPicker({
            mode: 'new',
            disabled: submitting,
            onInsert: (snippet) =>
              setBody((prev) => appendAttachmentMarkdown(prev, snippet)),
          })}
        </div>
      ) : null}

      <div className="mt-2 flex items-center justify-end gap-1.5">
        <Button size="sm" variant="ghost" onClick={onClear} disabled={submitting}>
          {t('ann.compose.cancelWithEsc')}
        </Button>
        <Button
          size="sm"
          variant="primary"
          disabled={readOnly || !body.trim()}
          loading={submitting}
          onClick={() => void submit()}
        >
          {t('ann.compose.submitWithMod', { mod: apple ? '⌘' : 'Ctrl' })}
        </Button>
      </div>
    </div>
  )
}
