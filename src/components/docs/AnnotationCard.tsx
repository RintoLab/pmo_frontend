import { useState, type ReactNode } from 'react'
import {
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  GripVertical,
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
  onResolve,
  onReject,
  onReply,
  onDeleteReply,
  onDelete,
  busy = false,
}: {
  annotation: Annotation
  active?: boolean
  defaultCollapsed?: boolean
  /** 协作态锚点（未决/讨论中/待处理），放在卡片右上角 */
  collabGlyph?: ReactNode
  /** 相关话题列表等扩展区 */
  linkedSlot?: ReactNode
  onFocus?: (ann: Annotation) => void
  onHover?: (ann: Annotation | null) => void
  onResolve?: (ann: Annotation) => void
  onReject?: (ann: Annotation) => void
  onReply?: (ann: Annotation, body: string) => Promise<void> | void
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
        'rounded-lg border bg-card px-3 py-2.5 transition-colors',
        active
          ? 'border-primary bg-primary-soft/25 ring-2 ring-primary/25'
          : 'border-border hover:border-input',
      )}
      onMouseEnter={() => onHover?.(annotation)}
      onMouseLeave={() => onHover?.(null)}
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
              className="inline-flex cursor-default items-center text-muted-foreground/70 hover:text-primary active:cursor-grabbing"
              role="img"
              aria-label={t('ann.drag')}
              title={t('ann.drag')}
              onDragStart={(event) => {
                event.stopPropagation()
                if (!event.shiftKey) {
                  event.preventDefault()
                  return
                }
                writeAnnotationDrag(event.dataTransfer, [
                  {
                    type: 'annotation',
                    id: annotation.id,
                    document_id: annotation.document_id,
                    preview: quote.text || annotation.body,
                    status: annotation.status,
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
              {annotation.addressed_note ? (
                <div className="mt-2 rounded-md border border-warning/30 bg-warning-soft/40 px-2 py-1.5 text-[0.82rem] leading-snug text-muted-foreground">
                  <div className="mb-0.5 text-[0.72rem] font-semibold tracking-wide text-warning uppercase">
                    {t('ann.addressedNote')}
                    {annotation.addressed_in_version != null
                      ? ` · v${annotation.addressed_in_version}`
                      : null}
                  </div>
                  {annotation.addressed_note}
                </div>
              ) : null}

              {annotation.replies.length > 0 ? (
                <ul className="mt-2 flex flex-col gap-1.5 border-l-2 border-border pl-2.5">
                  {annotation.replies.map((r) => (
                    <li
                      key={r.id}
                      className="group/reply text-[0.84rem] leading-snug"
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
                    className="size-8"
                    aria-label={t('ann.reply')}
                    title={t('ann.reply')}
                  >
                    <MessageSquareReply className="size-3.5" />
                  </Button>
                ) : null}

                {annotation.status === 'open' && onResolve ? (
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => onResolve(annotation)}
                    disabled={busy}
                    loading={busy}
                  >
                    <Check className="size-3.5" />
                    {t('ann.resolve')}
                  </Button>
                ) : null}

                {annotation.status === 'open' && onReject ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => onReject(annotation)}
                    disabled={busy}
                  >
                    <RotateCcw className="size-3.5" />
                    {t('ann.dismiss')}
                  </Button>
                ) : null}

                {active && onDelete ? (
                  <Button
                    size="icon"
                    variant="danger"
                    onClick={() => onDelete(annotation)}
                    disabled={busy}
                    className="size-8"
                    aria-label={t('ann.delete')}
                    title={t('ann.delete')}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                ) : null}
              </footer>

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
