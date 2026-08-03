import { useState, type ReactNode } from 'react'
import {
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  MessageSquare,
  MessageSquareReply,
  RotateCcw,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  User,
  type LucideIcon,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useI18n } from '@/i18n/context'
import { formatDateTime } from '@/lib/format'
import {
  focusQuote,
  hasPartialStaleAnchors,
  truncateQuote,
} from '@/lib/annotations'
import { cn } from '@/lib/utils'
import type { Annotation, AnnotationStatus } from '@/types/docs'

const STATUS_VARIANT: Record<
  AnnotationStatus,
  'muted' | 'accent' | 'success' | 'warning' | 'danger'
> = {
  open: 'accent',
  addressed: 'warning',
  resolved: 'success',
  obsolete: 'muted',
  swept: 'muted',
}

const KIND_ICON: Record<
  Annotation['kind'],
  { Icon: LucideIcon; className: string }
> = {
  agree: { Icon: ThumbsUp, className: 'text-success' },
  comment: { Icon: MessageSquare, className: 'text-primary' },
  disagree: { Icon: ThumbsDown, className: 'text-warning' },
  remove: { Icon: Trash2, className: 'text-destructive' },
}

export function AnnotationCard({
  annotation,
  active,
  defaultCollapsed = false,
  selectable = false,
  selected = false,
  onToggleSelect,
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
  selectable?: boolean
  selected?: boolean
  onToggleSelect?: () => void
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
        'relative rounded-lg border bg-card px-3 py-2.5 transition-colors',
        active
          ? 'border-primary bg-primary-soft/25 ring-2 ring-primary/25'
          : 'border-border hover:border-input',
        selected && !active && 'border-primary/40 bg-primary-soft/10',
        collabGlyph && 'pr-10',
      )}
      onMouseEnter={() => onHover?.(annotation)}
      onMouseLeave={() => onHover?.(null)}
    >
      {collabGlyph ? (
        <div className="absolute top-2.5 right-2.5 z-10">{collabGlyph}</div>
      ) : null}

      <header className="flex items-start gap-2">
        {selectable ? (
          <input
            type="checkbox"
            checked={selected}
            onChange={() => onToggleSelect?.()}
            className="mt-1 size-3.5 shrink-0 cursor-pointer accent-[var(--accent)]"
            aria-label={t('conv.selectAnn')}
            onClick={(e) => e.stopPropagation()}
          />
        ) : (
          <button
            type="button"
            className="mt-0.5 shrink-0 cursor-pointer text-muted-foreground hover:text-heading"
            aria-expanded={!collapsed}
            aria-label={collapsed ? t('ann.expand') : t('ann.collapse')}
            onClick={() => setCollapsed((v) => !v)}
          >
            {collapsed ? (
              <ChevronRight className="size-4" />
            ) : (
              <ChevronDown className="size-4" />
            )}
          </button>
        )}

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {selectable ? (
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
            ) : null}
            {(() => {
              const { Icon, className } = KIND_ICON[annotation.kind]
              return (
                <span
                  role="img"
                  className={cn(
                    'inline-flex size-6 items-center justify-center rounded-full bg-muted',
                    className,
                  )}
                  title={t(`ann.kind.${annotation.kind}`)}
                  aria-label={t(`ann.kind.${annotation.kind}`)}
                >
                  <Icon className="size-3.5" aria-hidden />
                </span>
              )
            })()}
            <Badge variant={STATUS_VARIANT[annotation.status]}>
              {t(`ann.status.${annotation.status}`)}
            </Badge>
            {anchorCount === 0 ? (
              <Badge variant="muted">{t('ann.anchor.doc')}</Badge>
            ) : null}
            {partialStale ? (
              <Badge variant="warning">{t('ann.anchor.partialStale')}</Badge>
            ) : null}
            <span className="ml-auto flex items-center gap-1 pr-1 text-[0.75rem] text-muted-foreground">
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
                  {annotation.anchor_version
                    ? ` · v${annotation.anchor_version}`
                    : null}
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

                {annotation.status === 'addressed' && onResolve ? (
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

                {annotation.status === 'addressed' && onReject ? (
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => onReject(annotation)}
                    disabled={busy}
                  >
                    <RotateCcw className="size-3.5" />
                    {t('ann.reject')}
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
