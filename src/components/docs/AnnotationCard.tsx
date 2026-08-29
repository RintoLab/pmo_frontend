import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  GripVertical,
  LoaderCircle,
  MessageSquareReply,
  RotateCcw,
  Trash2,
  User,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useI18n } from '@/i18n/context'
import { writeAnnotationDrag } from '@/lib/annotationDrag'
import { formatDateTime } from '@/lib/format'
import {
  focusQuote,
  hasPartialStaleAnchors,
  truncateQuote,
} from '@/lib/annotations'
import { cn } from '@/lib/utils'
import type { Annotation } from '@/types/docs'

export function AnnotationCard({
  annotation,
  active,
  defaultCollapsed = false,
  collabGlyph,
  linkedSlot,
  onFocus,
  onHover,
  onConfirm,
  onUnconfirm,
  onReply,
  onRequestAiReply,
  aiReplyLoading = false,
  aiReplyError = null,
  onDeleteReply,
  onDelete,
  busy = false,
}: {
  annotation: Annotation
  active?: boolean
  defaultCollapsed?: boolean
  /** 批注事实标记（未确认 / 正在讨论），放在卡片右上角 */
  collabGlyph?: ReactNode
  /** 相关话题列表等扩展区 */
  linkedSlot?: ReactNode
  onFocus?: (ann: Annotation) => void
  onHover?: (ann: Annotation | null) => void
  onConfirm?: (ann: Annotation) => void
  onUnconfirm?: (ann: Annotation) => void
  onReply?: (ann: Annotation, body: string) => Promise<void> | void
  onRequestAiReply?: (ann: Annotation) => void
  aiReplyLoading?: boolean
  aiReplyError?: { message: string; settingsLink?: boolean } | null
  onDeleteReply?: (ann: Annotation, replyId: string) => Promise<void> | void
  onDelete?: (ann: Annotation) => void
  busy?: boolean
}) {
  const { t, locale } = useI18n()
  const [collapsed, setCollapsed] = useState(defaultCollapsed)
  const [replyOpen, setReplyOpen] = useState(false)
  const [replyBody, setReplyBody] = useState('')
  const [replying, setReplying] = useState(false)

  const partialStale = hasPartialStaleAnchors(annotation)
  const anchorCount = annotation.anchors.length
  const quote = focusQuote(annotation)
  const showManageActions =
    !collapsed &&
    Boolean(
      (annotation.confirmed_at === null && onConfirm) ||
        (annotation.confirmed_at !== null && onUnconfirm) ||
        (active && onDelete),
    )

  async function submitReply() {
    if (!onReply || !replyBody.trim()) return
    setReplying(true)
    try {
      await onReply(annotation, replyBody.trim())
      setReplyBody('')
      setReplyOpen(false)
    } finally {
      setReplying(false)
    }
  }

  return (
    <article
      id={`annotation-${annotation.id}`}
      className={cn(
        'cursor-pointer rounded-lg border bg-card px-3 py-2.5 transition-colors',
        active
          ? 'border-primary bg-primary-soft/25 ring-2 ring-primary/25'
          : 'border-border hover:border-input',
      )}
      onMouseEnter={() => onHover?.(annotation)}
      onMouseLeave={() => onHover?.(null)}
      onClick={(event) => {
        if (!(event.target instanceof Element)) return
        if (
          event.target.closest(
            'button, a, input, textarea, select, [data-ann-drag-handle]',
          )
        ) {
          return
        }
        onFocus?.(annotation)
      }}
    >
      <header>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              className="shrink-0 cursor-pointer text-muted-foreground hover:text-heading"
              aria-expanded={!collapsed}
              aria-label={collapsed ? t('ann.expand') : t('ann.collapse')}
              onClick={() => setCollapsed((v) => !v)}
            >
              {collapsed ? (
                <ChevronRight className="size-3.5" />
              ) : (
                <ChevronDown className="size-3.5" />
              )}
            </button>
            {anchorCount === 0 ? (
              <Badge variant="muted">{t('ann.anchor.doc')}</Badge>
            ) : null}
            {partialStale ? (
              <Badge variant="warning">{t('ann.anchor.partialStale')}</Badge>
            ) : null}
            {collabGlyph ? (
              <span className="inline-flex shrink-0 items-center">{collabGlyph}</span>
            ) : null}
            <span
              draggable
              data-ann-drag-handle
              className="inline-flex cursor-grab items-center text-muted-foreground/70 hover:text-primary active:cursor-grabbing"
              role="img"
              aria-label={t('ann.drag')}
              title={t('ann.drag')}
              onClick={(event) => event.stopPropagation()}
              onDragStart={(event) => {
                event.stopPropagation()
                writeAnnotationDrag(event.dataTransfer, [
                  {
                    type: 'annotation',
                    id: annotation.id,
                    document_id: annotation.document_id,
                    preview: quote.text || annotation.body,
                  },
                ])
              }}
            >
              <GripVertical className="size-3.5" />
            </span>
            <span className="ml-auto flex items-center gap-1 text-[0.75rem] text-muted-foreground">
              {annotation.actor_kind === 'ai' ? (
                <Bot className="size-3.5" />
              ) : (
                <User className="size-3.5" />
              )}
              {annotation.actor_name}
            </span>

            {showManageActions ? (
              <div className="ml-0.5 flex shrink-0 items-center gap-0.5 border-l border-border pl-1">
                {annotation.confirmed_at === null && onConfirm ? (
                  <Button
                    size="icon"
                    variant="ghost"
                    onClick={() => onConfirm(annotation)}
                    disabled={busy}
                    className="size-7 bg-success-soft/60 text-success hover:bg-success-soft"
                    aria-label={t('ann.confirm')}
                    title={t('ann.confirm')}
                  >
                    <Check className="size-3.5" />
                  </Button>
                ) : null}

                {annotation.confirmed_at !== null && onUnconfirm ? (
                  <Button
                    size="icon"
                    variant="ghost"
                    onClick={() => onUnconfirm(annotation)}
                    disabled={busy}
                    className="size-7 bg-warning-soft/60 text-warning hover:bg-warning-soft"
                    aria-label={t('ann.unconfirm')}
                    title={t('ann.unconfirm')}
                  >
                    <RotateCcw className="size-3.5" />
                  </Button>
                ) : null}

                {active && onDelete ? (
                  <Button
                    size="icon"
                    variant="ghost"
                    onClick={() => onDelete(annotation)}
                    disabled={busy}
                    className="size-7 bg-destructive-soft/50 text-destructive hover:bg-destructive-soft"
                    aria-label={t('ann.delete')}
                    title={t('ann.delete')}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>

          {/* 只展示划选 quote 块；block 全文仅后台记录，不渲染 */}
          {quote.kind !== 'doc' && quote.text ? (
            <button
              type="button"
              className={cn(
                'ann-quote mt-1.5 w-full cursor-pointer border-l-[3px] px-2.5 py-1.5 text-left text-[0.82rem] leading-snug text-heading transition-colors',
                `ann-quote--${annotation.kind}`,
                quote.stale && 'ann-quote--stale',
              )}
              onClick={() => onFocus?.(annotation)}
              title={t('ann.locateInDoc')}
            >
              <span className="line-clamp-3">{truncateQuote(quote.text, 160)}</span>
            </button>
          ) : null}

          <button
            type="button"
            className="mt-1.5 w-full cursor-pointer text-left text-[0.92rem] leading-relaxed text-heading"
            onClick={() => onFocus?.(annotation)}
          >
            {collapsed ? truncateQuote(annotation.body, 100) : annotation.body}
          </button>

          {!collapsed ? (
            <>
              {annotation.confirmed_at !== null ? (
                <div className="mt-2 rounded-md border border-success/25 bg-success-soft/35 px-2 py-1.5 text-[0.78rem] leading-snug text-muted-foreground">
                  <div className="flex items-center gap-1 font-medium text-success">
                    <Check className="size-3.5" />
                    <span>{t('ann.confirmed')}</span>
                    <span>·</span>
                    <span>{formatDateTime(annotation.confirmed_at, locale)}</span>
                  </div>
                  {annotation.confirmed_by_revision_id ? (
                    <p
                      className="mt-0.5 font-mono text-[0.7rem]"
                      title={annotation.confirmed_by_revision_id}
                    >
                      {t('ann.confirmedByRevision', {
                        id: annotation.confirmed_by_revision_id.slice(0, 8),
                      })}
                    </p>
                  ) : null}
                </div>
              ) : null}

              {annotation.replies.length > 0 ? (
                <ul className="mt-2 flex flex-col gap-2">
                  {annotation.replies.map((r) => (
                    <li
                      key={r.id}
                      className={cn(
                        'group/reply rounded-md border px-2 py-1.5 text-[0.84rem] leading-snug',
                        r.actor_kind === 'ai'
                          ? 'border-info/20 bg-info-soft/25'
                          : 'border-border/70 bg-muted/35',
                      )}
                    >
                      <div className="flex items-start gap-1">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1 text-[0.72rem] text-muted-foreground">
                            {r.actor_kind === 'ai' ? (
                              <Bot className="size-3" />
                            ) : (
                              <User className="size-3" />
                            )}
                            <span className="font-medium text-heading/80">
                              {r.actor_name}
                            </span>
                            <span>·</span>
                            <span>{formatDateTime(r.inserted_at, locale)}</span>
                          </div>
                          <p className="mt-0.5 text-card-foreground">{r.body}</p>
                        </div>
                        {onDeleteReply ? (
                          <Button
                            size="icon"
                            variant="ghost"
                            disabled={busy}
                            className="size-7 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover/reply:opacity-100 hover:text-destructive focus-visible:opacity-100"
                            aria-label={t('ann.replyDelete')}
                            title={t('ann.replyDelete')}
                            onClick={() => void onDeleteReply(annotation, r.id)}
                          >
                            <Trash2 className="size-3" />
                          </Button>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : null}

              {linkedSlot}

              <footer className="mt-2.5 flex flex-wrap items-center gap-1.5">
                <span className="mr-auto text-[0.72rem] text-muted-foreground">
                  {formatDateTime(annotation.inserted_at, locale)}
                </span>

                {onReply ? (
                  <Button
                    size="icon"
                    variant="ghost"
                    onClick={() => setReplyOpen((v) => !v)}
                    disabled={busy}
                    className="size-8 bg-primary-soft/60 text-primary hover:bg-primary-soft"
                    aria-label={t('ann.reply')}
                    title={t('ann.reply')}
                  >
                    <MessageSquareReply className="size-3.5" />
                  </Button>
                ) : null}

                {onRequestAiReply ? (
                  <Button
                    size="icon"
                    variant="ghost"
                    onClick={() => onRequestAiReply(annotation)}
                    disabled={aiReplyLoading}
                    className="size-8 bg-info-soft/60 text-info hover:bg-info-soft"
                    aria-label={t('ann.aiReply.action')}
                    title={t('ann.aiReply.action')}
                    aria-busy={aiReplyLoading}
                  >
                    {aiReplyLoading ? (
                      <LoaderCircle className="size-3.5 animate-spin" />
                    ) : (
                      <Bot className="size-3.5" />
                    )}
                  </Button>
                ) : null}

              </footer>

              {aiReplyError ? (
                <div
                  role="alert"
                  className={cn(
                    'mt-2 rounded-md border px-2.5 py-2 text-[0.78rem] leading-snug text-card-foreground',
                    aiReplyError.settingsLink
                      ? 'border-warning/30 bg-warning-soft/40'
                      : 'border-destructive/25 bg-destructive-soft/35',
                  )}
                >
                  <span>{aiReplyError.message}</span>
                  {aiReplyError.settingsLink ? (
                    <>
                      {' '}
                      <Link to="/settings/actors" className="font-medium underline">
                        {t('ann.aiReply.goSettings')}
                      </Link>
                    </>
                  ) : null}
                </div>
              ) : null}

              {replyOpen ? (
                <div className="mt-2 flex flex-col gap-1.5">
                  <Textarea
                    value={replyBody}
                    onChange={(e) => setReplyBody(e.target.value)}
                    placeholder={t('ann.replyPlaceholder')}
                    className="min-h-16 text-[0.9rem]"
                    rows={3}
                    autoFocus
                  />
                  <div className="flex justify-end gap-1.5">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setReplyOpen(false)
                        setReplyBody('')
                      }}
                    >
                      {t('common.cancel')}
                    </Button>
                    <Button
                      size="sm"
                      variant="primary"
                      disabled={!replyBody.trim()}
                      loading={replying}
                      onClick={() => void submitReply()}
                    >
                      {t('ann.replySubmit')}
                    </Button>
                  </div>
                </div>
              ) : null}
            </>
          ) : null}
        </div>
      </header>
    </article>
  )
}
