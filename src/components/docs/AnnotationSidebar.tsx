import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Bot, MessageSquarePlus, MessagesSquare, X } from 'lucide-react'
import { AnnotationCard } from '@/components/docs/AnnotationCard'
import {
  appendAttachmentMarkdown,
  type AnnotationAttachmentPickerRenderer,
} from '@/components/docs/annotationAttachments'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Spinner } from '@/components/ui/spinner'
import { Textarea } from '@/components/ui/textarea'
import { useI18n } from '@/i18n/context'
import { cn } from '@/lib/utils'
import type { Annotation } from '@/types/docs'

/** @deprecated 话题已独立成栏；保留类型以免旧引用炸掉 */
export type SidebarView = 'annotations' | 'conversations' | 'detail'

/**
 * 文档右侧批注列表（始终是批注，不承载话题）。
 */
export function AnnotationSidebar({
  annotations,
  loading,
  activeId,
  revealId,
  revealKey,
  showCopyLinks,
  enableReferenceResolution = true,
  highlightedIds,
  onSelectAnnotation,
  onHoverAnnotation,
  onCreateDocLevel,
  onConfirm,
  onUnconfirm,
  onEdit,
  onReply,
  onEditReply,
  onOpenChat,
  onDeleteReply,
  onDelete,
  renderAttachments,
  renderAttachmentPicker,
  onDirtyChange,
  busyId,
  /** 「本次评审的 N 条」临时分组：只显示这批 id；null = 不启用 */
  reviewFilter = null,
  onClearReviewFilter,
  /** 空态入口：让 AI 通读一遍（冷启动最自然的方式） */
  onRequestReview,
  tools,
  composeLabel,
  describeThread,
  isHistorical,
  error,
  presentation = 'card',
  className,
}: {
  annotations: Annotation[]
  loading?: boolean
  activeId?: string | null
  revealId?: string | null
  revealKey?: string
  showCopyLinks?: boolean
  enableReferenceResolution?: boolean
  /** 话题详情打开时高亮的批注 id 集合 */
  highlightedIds?: ReadonlySet<string>
  onSelectAnnotation?: (ann: Annotation | null) => void
  onHoverAnnotation?: (ann: Annotation | null) => void
  onCreateDocLevel?: (body: string) => Promise<void> | void
  onConfirm?: (ann: Annotation) => void
  onUnconfirm?: (ann: Annotation) => void
  onEdit?: (ann: Annotation, body: string) => Promise<void> | void
  onReply?: (ann: Annotation, body: string) => Promise<void> | void
  onEditReply?: (ann: Annotation, replyId: string, body: string) => Promise<void> | void
  onOpenChat?: (ann: Annotation) => void
  onDeleteReply?: (ann: Annotation, replyId: string) => Promise<void> | void
  onDelete?: (ann: Annotation) => void
  renderAttachments?: (rootId: string, text: string, replyId?: string) => ReactNode
  renderAttachmentPicker?: AnnotationAttachmentPickerRenderer
  onDirtyChange?: (dirty: boolean) => void
  busyId?: string | null
  reviewFilter?: ReadonlySet<string> | null
  onClearReviewFilter?: () => void
  onRequestReview?: () => void
  tools?: ReactNode
  composeLabel?: string
  describeThread?: (ann: Annotation) => ReactNode
  isHistorical?: (ann: Annotation) => boolean
  error?: string | null
  presentation?: 'card' | 'rail'
  className?: string
}) {
  const { t } = useI18n()
  const [showConfirmed, setShowConfirmed] = useState(false)
  const [composeOpen, setComposeOpen] = useState(false)
  const composeTarget = useRef<{ create: NonNullable<typeof onCreateDocLevel>; label?: string } | null>(null)
  const [body, setBody] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const dirtyCardsRef = useRef(new Set<string>())
  const [cardDirtyCount, setCardDirtyCount] = useState(0)

  const handleCardDirty = useCallback((id: string, isDirty: boolean) => {
    const next = dirtyCardsRef.current
    const had = next.has(id)
    if (isDirty && !had) {
      next.add(id)
      setCardDirtyCount(next.size)
    } else if (!isDirty && had) {
      next.delete(id)
      setCardDirtyCount(next.size)
    }
  }, [])

  const sidebarDirty = (composeOpen && body.trim().length > 0) || cardDirtyCount > 0
  useEffect(() => {
    onDirtyChange?.(sidebarDirty)
    return () => {
      if (sidebarDirty) onDirtyChange?.(false)
    }
  }, [sidebarDirty, onDirtyChange])

  const highlight = highlightedIds ?? new Set<string>()

  const filtering = Boolean(reviewFilter && reviewFilter.size > 0)
  const visible = annotations.filter((ann) => !filtering || reviewFilter?.has(ann.id))
  const historical = isHistorical ? visible.filter(isHistorical) : []
  const current = isHistorical ? visible.filter((ann) => !isHistorical(ann)) : visible
  const unconfirmed = current.filter((ann) => !ann.confirmed_at)
  const confirmed = current.filter((ann) => !!ann.confirmed_at)
  const [showHistory, setShowHistory] = useState(false)
  const revealHistorical = !!revealId && historical.some((ann) => ann.id === revealId)
  const revealConfirmed = !!revealId && confirmed.some((ann) => ann.id === revealId)
  useEffect(() => {
    if (revealHistorical) setShowHistory(true)
    if (revealConfirmed) setShowConfirmed(true)
  }, [revealHistorical, revealConfirmed, revealId, revealKey])

  const renderCard = (ann: Annotation, collapsed = false) => <div key={ann.id}>
    {describeThread && <div className="mb-1 break-words px-1 text-xs text-muted-foreground">{describeThread(ann)}</div>}
    <AnnotationCard
      annotation={ann}
      active={activeId === ann.id || highlight.has(ann.id)}
      defaultCollapsed={collapsed}
      revealKey={revealId === ann.id ? revealKey : undefined}
      showCopyLinks={showCopyLinks}
      enableReferenceResolution={enableReferenceResolution}
      onFocus={onSelectAnnotation}
      onHover={onHoverAnnotation}
      onConfirm={onConfirm}
      onUnconfirm={onUnconfirm}
      onEdit={onEdit}
      onReply={onReply}
      onEditReply={onEditReply}
      onOpenChat={onOpenChat}
      onDeleteReply={onDeleteReply}
      onDelete={onDelete}
      renderAttachments={renderAttachments}
      renderAttachmentPicker={renderAttachmentPicker}
      onDirtyChange={onDirtyChange ? (isDirty) => handleCardDirty(ann.id, isDirty) : undefined}
      busy={busyId === ann.id}
    />
  </div>

  async function submitDocLevel() {
    if (!composeTarget.current || !body.trim() || submitting) return
    setSubmitting(true)
    try {
      await composeTarget.current.create(body.trim())
      setBody('')
      setComposeOpen(false)
    } catch {
      // The caller reports the error. Keep the unsent draft.
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <aside
      className={cn(
        // overflow-hidden：外层 max-height 才能把内部列表压进可视区滚动
        'flex min-h-0 max-h-[inherit] flex-col overflow-hidden',
        presentation === 'card'
          ? 'rounded-lg border border-border bg-card'
          : 'border-l border-border bg-transparent',
        className,
      )}
      aria-label={t('ann.sidebar.label')}
    >
      <div className="flex min-h-0 flex-1 flex-col">
        <header className={cn("flex shrink-0 items-center gap-2 border-b border-border px-3.5 py-2", presentation === 'rail' && 'pr-14 min-[641px]:pr-11')}>
          <MessagesSquare className="size-4 text-primary" />
          <h2 className="font-sans text-[0.95rem] font-semibold text-heading">
            {t('ann.sidebar.title')}
          </h2>
          <span
            className="rounded-full bg-muted px-2 py-0.5 text-[0.75rem] font-semibold text-muted-foreground"
            title={t('ann.sidebar.total', { n: annotations.length })}
          >
            {annotations.length}
          </span>
          <div className="ml-auto flex items-center gap-1">
            {onCreateDocLevel && <Button
              size="icon"
              variant="ghost"
              onClick={() => {
                if (composeOpen) return
                composeTarget.current = { create: onCreateDocLevel, label: composeLabel }
                setComposeOpen(true)
              }}
              title={composeLabel ?? t('ann.compose.docLevel')}
              aria-label={composeLabel ?? t('ann.compose.docLevel')}
              className="size-8"
            >
              <MessageSquarePlus className="size-3.5" />
            </Button>}
          </div>
        </header>


        {filtering && reviewFilter ? (
          <div className="flex shrink-0 items-center gap-1.5 border-b border-primary/20 bg-primary-soft/40 px-3 py-2">
            <Bot className="size-3.5 shrink-0 text-primary" />
            <span className="min-w-0 flex-1 truncate text-[0.82rem] font-medium text-primary">
              {t('ann.reviewBatch.chip', { n: reviewFilter.size })}
            </span>
            <button
              type="button"
              className="flex shrink-0 cursor-pointer items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[0.75rem] font-medium text-primary hover:bg-primary-soft"
              onClick={onClearReviewFilter}
              aria-label={t('ann.reviewBatch.clear')}
            >
              <X className="size-3" />
            </button>
          </div>
        ) : null}

        {composeOpen ? (
          <div className="shrink-0 border-b border-border px-3.5 py-3">
            <p className="mb-1.5 text-[0.8rem] text-muted-foreground">
              {composeTarget.current?.label ?? t('ann.compose.docLevelHint')}
            </p>
            <Textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && !submitting) {
                  e.preventDefault()
                  e.stopPropagation()
                  setComposeOpen(false)
                  setBody('')
                }
              }}
              placeholder={t('ann.compose.placeholder')}
              className="min-h-20 text-[0.9rem]"
              rows={3}
              disabled={submitting}
              autoFocus
            />
            {renderAttachmentPicker?.({
              mode: 'new',
              disabled: submitting,
              onInsert: (snippet) =>
                setBody((prev) => appendAttachmentMarkdown(prev, snippet)),
            })}
            <div className="mt-2 flex justify-end gap-1.5">
              <Button
                size="sm"
                variant="ghost"
                disabled={submitting}
                onClick={() => {
                  setComposeOpen(false)
                  setBody('')
                }}
              >
                {t('common.cancel')}
              </Button>
              <Button
                size="sm"
                variant="primary"
                disabled={!body.trim()}
                loading={submitting}
                onClick={() => void submitDocLevel()}
              >
                {t('ann.compose.submit')}
              </Button>
            </div>
          </div>
        ) : null}

        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-3 py-3">
          {tools}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          {loading ? (
            <div className="flex justify-center py-8">
              <Spinner />
            </div>
          ) : visible.length === 0 && !error ? (
            filtering ? (
              <p className="px-3 py-6 text-center text-[0.82rem] text-muted-foreground">
                {t('ann.reviewBatch.empty')}
              </p>
            ) : (
              <EmptyState
                title={t('ann.empty.title')}
                description={t('ann.empty.desc')}
                className={presentation === 'rail' ? 'bg-transparent' : undefined}
                action={onRequestReview ? <Button size="sm" variant="secondary" onClick={onRequestReview}>
                  <Bot />{t('docs.review.action')}
                </Button> : undefined}
              />
            )
          ) : (
            <>
              {unconfirmed.map((ann) => renderCard(ann))}
              {confirmed.length > 0 && <details className="space-y-2 border-t border-border pt-2"
                open={showConfirmed} onToggle={(event) => setShowConfirmed(event.currentTarget.open)}>
                <summary className="cursor-pointer text-sm text-muted-foreground">
                  {t('ann.section.showConfirmed', { n: confirmed.length })}
                </summary>
                {showConfirmed && confirmed.map((ann) => renderCard(ann, true))}
              </details>}
              {historical.length > 0 && <details className="space-y-2 border-t border-border pt-2"
                open={showHistory} onToggle={(event) => setShowHistory(event.currentTarget.open)}>
                <summary className="cursor-pointer text-sm text-muted-foreground">
                  {t('docReview.historical', { n: historical.length })}
                </summary>
                {showHistory && historical.map((ann) => renderCard(ann, true))}
              </details>}
            </>
          )}
        </div>
      </div>
    </aside>
  )
}
