import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  AtSign,
  Bot,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Circle,
  FileText,
  HelpCircle,
  Highlighter,
  Loader2,
  MessageSquarePlus,
  Pin,
  Plus,
  SendHorizontal,
  Snowflake,
  X,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { useI18n } from '@/i18n/context'
import {
  annCollabVisual,
  type AnnCollabVisual,
} from '@/lib/annCollab'
import { formatDateTime, formatRelativeTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import type {
  Conversation,
  ConversationMessage,
  ConversationRef,
  ConversationStatus,
} from '@/types/conversations'
import type { Annotation } from '@/types/docs'

export type { AnnCollabVisual }
export { annCollabVisual }

const STATUS_SORT: Record<ConversationStatus, number> = {
  waiting: 0,
  unread: 1,
  running: 2,
  idle: 3,
  cold: 4,
}

export function sortConversations(items: Conversation[]): Conversation[] {
  return [...items].sort((a, b) => {
    const d = STATUS_SORT[a.status] - STATUS_SORT[b.status]
    if (d !== 0) return d
    return b.updated_at.localeCompare(a.updated_at)
  })
}

export function conversationWaitingCount(items: Conversation[]): number {
  return items.filter((c) => c.status === 'waiting').length
}

export function ConversationList({
  items,
  onOpen,
  onNew,
  hasOpenAnnotations,
  onGoAnnotations,
}: {
  items: Conversation[]
  onOpen: (id: string) => void
  onNew: () => void
  hasOpenAnnotations: boolean
  onGoAnnotations: () => void
}) {
  const { t, locale } = useI18n()
  const sorted = useMemo(() => sortConversations(items), [items])

  if (sorted.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
          <EmptyState
            title={t('conv.empty.title')}
            description={
              hasOpenAnnotations
                ? t('conv.empty.descWithAnn')
                : t('conv.empty.desc')
            }
            action={
              hasOpenAnnotations ? (
                <Button variant="primary" size="sm" onClick={onGoAnnotations}>
                  {t('conv.empty.goAnn')}
                </Button>
              ) : (
                <Button variant="secondary" size="sm" onClick={onNew}>
                  <Plus className="size-3.5" />
                  {t('conv.new')}
                </Button>
              )
            }
          />
        </div>
        <div className="shrink-0 border-t border-border p-2.5">
          <Button variant="secondary" className="w-full" onClick={onNew}>
            <Plus className="size-3.5" />
            {t('conv.new')}
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto px-2.5 py-2">
        {sorted.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => onOpen(c.id)}
            className={cn(
              'mb-1.5 flex w-full cursor-pointer items-start gap-2.5 rounded-xl border border-border bg-card px-3 py-2.5 text-left transition-colors hover:border-input hover:bg-muted/40',
              c.status === 'waiting' && 'border-info/40 bg-info-soft/20',
              c.status === 'cold' && 'opacity-80',
            )}
          >
            <StatusIcon status={c.status} />
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5">
                <span className="truncate font-semibold text-heading">{c.title}</span>
                {c.status === 'waiting' && c.waiting_since ? (
                  <span className="shrink-0 text-[0.7rem] font-medium text-info">
                    {t('conv.waitingDays', {
                      n: Math.max(
                        1,
                        Math.floor(
                          (Date.now() - new Date(c.waiting_since).getTime()) /
                            (24 * 60 * 60 * 1000),
                        ),
                      ),
                    })}
                  </span>
                ) : null}
              </span>
              <span className="mt-0.5 flex items-center gap-1.5 text-[0.75rem] text-muted-foreground">
                <span>
                  {t('conv.annCount', { n: c.annotation_ids.length })}
                </span>
                <span>·</span>
                <span>{formatRelativeTime(c.updated_at, locale)}</span>
                <span className="ml-auto">{t(`conv.status.${c.status}`)}</span>
              </span>
            </span>
          </button>
        ))}
      </div>
      <div className="shrink-0 border-t border-border p-2.5">
        <Button variant="secondary" className="w-full" onClick={onNew}>
          <Plus className="size-3.5" />
          {t('conv.new')}
        </Button>
      </div>
    </div>
  )
}

function StatusIcon({ status }: { status: ConversationStatus }) {
  const wrap =
    'mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-muted'
  if (status === 'running') {
    return (
      <span className={cn(wrap, 'bg-primary-soft text-primary')}>
        <Loader2 className="size-3.5 animate-spin" />
      </span>
    )
  }
  if (status === 'waiting') {
    return (
      <span className={cn(wrap, 'bg-info-soft text-info')}>
        <HelpCircle className="size-3.5" />
      </span>
    )
  }
  if (status === 'unread') {
    return (
      <span className={cn(wrap, 'text-primary')}>
        <span className="size-2 rounded-full bg-primary" />
      </span>
    )
  }
  if (status === 'cold') {
    return (
      <span className={cn(wrap, 'text-muted-foreground/70')}>
        <Snowflake className="size-3.5" />
      </span>
    )
  }
  return (
    <span className={cn(wrap, 'text-muted-foreground')}>
      <Circle className="size-3.5" />
    </span>
  )
}

export function ConversationDetail({
  conversation,
  annotations,
  restoring,
  onBack,
  onFocusAnnotation,
  onSend,
  onAnswer,
  onDeleteEmpty,
  onRemoveRef,
  onSimulateInvalidRef,
  sendError,
  onClearSendError,
}: {
  conversation: Conversation
  annotations: Annotation[]
  restoring?: boolean
  onBack: () => void
  onFocusAnnotation: (annId: string) => void
  onSend: (body: string) => Promise<void>
  onAnswer: (messageId: string, answer: string) => Promise<void>
  onDeleteEmpty?: () => void
  onRemoveRef: (refId: string) => Promise<void>
  onSimulateInvalidRef?: () => void
  sendError: { refId: string; label: string } | null
  onClearSendError: () => void
}) {
  const { t, locale } = useI18n()
  const [refsOpen, setRefsOpen] = useState(conversation.messages.length === 0)
  const [composer, setComposer] = useState('')
  const [sending, setSending] = useState(false)

  const isEmpty = conversation.messages.length === 0
  const pendingQ = useMemo(
    () =>
      [...conversation.messages]
        .reverse()
        .find((m) => m.question && !m.question.answered),
    [conversation.messages],
  )

  useEffect(() => {
    if (isEmpty) setRefsOpen(true)
  }, [isEmpty, conversation.id])

  async function submit() {
    const body = composer.trim()
    if (!body || sending || restoring) return
    setSending(true)
    try {
      await onSend(body)
      setComposer('')
    } catch {
      /* 错误由上层 sendError 展示；保留输入 */
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex shrink-0 items-center gap-1 border-b border-border px-1.5 py-1.5">
        <Button size="icon" variant="ghost" onClick={onBack} aria-label={t('conv.back')}>
          <ChevronLeft className="size-4" />
        </Button>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <StatusGlyph status={conversation.status} />
            <h2 className="truncate text-[0.95rem] font-semibold text-heading">
              {conversation.title}
            </h2>
          </div>
          <p className="truncate text-[0.72rem] text-muted-foreground">
            {t(`conv.status.${conversation.status}`)}
            {restoring ? ` · ${t('conv.restoring')}` : ''}
            {conversation.status === 'waiting' && conversation.waiting_since
              ? ` · ${t('conv.waitingDays', {
                  n: Math.max(
                    1,
                    Math.floor(
                      (Date.now() - new Date(conversation.waiting_since).getTime()) /
                        (24 * 60 * 60 * 1000),
                    ),
                  ),
                })}`
              : ''}
          </p>
        </div>
        {isEmpty && onDeleteEmpty ? (
          <Button size="sm" variant="ghost" onClick={onDeleteEmpty}>
            {t('common.delete')}
          </Button>
        ) : null}
      </header>

      {/* refs */}
      <div className="shrink-0 border-b border-border">
        <button
          type="button"
          onClick={() => setRefsOpen((v) => !v)}
          className="flex w-full cursor-pointer items-center gap-1.5 px-3 py-2 text-left text-[0.8rem] hover:bg-muted/50"
        >
          <Pin className="size-3.5 text-muted-foreground" />
          <span className="font-medium text-heading">
            {t('conv.refs', { n: conversation.refs.length })}
          </span>
          <ChevronDown
            className={cn(
              'size-3.5 text-muted-foreground transition-transform',
              refsOpen && 'rotate-180',
            )}
          />
          {conversation.refs.some((r) => r.truncated) ? (
            <Badge variant="warning" className="text-[0.65rem]">
              {t('conv.ref.truncated')}
            </Badge>
          ) : null}
        </button>
        {refsOpen ? (
          <div className="flex flex-wrap gap-1.5 px-3 pb-2.5">
            {conversation.refs.map((r) => (
              <RefChip
                key={r.id}
                item={r}
                onClick={
                  r.kind === 'annotation' && !r.invalid
                    ? () => onFocusAnnotation(r.targetId)
                    : undefined
                }
              />
            ))}
          </div>
        ) : null}
      </div>

      {/* messages */}
      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
        {restoring ? (
          <div className="mb-3 flex items-center gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-[0.8rem] text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" />
            {t('conv.restoringHint')}
          </div>
        ) : null}

        {isEmpty ? (
          <div className="rounded-xl border border-dashed border-border bg-muted/30 px-3.5 py-4">
            <h3 className="text-[0.9rem] font-semibold text-heading">
              {t('conv.emptyTopic.title')}
            </h3>
            <p className="mt-1 text-[0.82rem] text-muted-foreground">
              {t('conv.emptyTopic.desc')}
            </p>
            {conversation.annotation_ids.length > 0 ? (
              <ul className="mt-2 space-y-1.5">
                {conversation.annotation_ids.map((id) => {
                  const a = annotations.find((x) => x.id === id)
                  if (!a) return null
                  return (
                    <li key={id}>
                      <button
                        type="button"
                        onClick={() => onFocusAnnotation(id)}
                        className="w-full cursor-pointer rounded-lg border border-border bg-card px-2.5 py-1.5 text-left hover:border-primary/40"
                      >
                        <span className="line-clamp-2 text-[0.8rem] text-heading">
                          {a.body}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            ) : null}
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {conversation.messages.map((m) => (
              <MessageBubble
                key={m.id}
                msg={m}
                locale={locale}
                onAnswer={
                  m.question && !m.question.answered
                    ? (ans) => onAnswer(m.id, ans)
                    : undefined
                }
              />
            ))}
          </div>
        )}

        {pendingQ && !isEmpty ? (
          <div className="sticky bottom-1 flex justify-center pt-2">
            <span className="inline-flex items-center gap-1 rounded-full border border-info/40 bg-info-soft px-2.5 py-1 text-[0.75rem] font-medium text-info">
              <HelpCircle className="size-3.5" />
              {t('conv.pendingQuestion')}
            </span>
          </div>
        ) : null}
      </div>

      {/* composer */}
      <div className="shrink-0 border-t border-border px-3 pt-2 pb-3">
        {sendError ? (
          <div className="mb-2 rounded-xl border border-destructive/40 bg-destructive-soft px-3 py-2.5 text-[0.82rem]">
            <div className="flex items-start gap-1.5 font-semibold text-destructive">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
              {t('conv.sendError.title')}
            </div>
            <div className="mt-1.5 flex items-center gap-2 text-heading">
              <span className="line-through opacity-70">{sendError.label}</span>
            </div>
            <div className="mt-2 flex gap-2">
              <Button
                size="sm"
                variant="primary"
                onClick={() => void onRemoveRef(sendError.refId)}
              >
                {t('conv.sendError.removeResend')}
              </Button>
              <Button size="sm" variant="ghost" onClick={onClearSendError}>
                {t('common.cancel')}
              </Button>
            </div>
          </div>
        ) : null}

        <div className="flex items-end gap-1.5 rounded-2xl border border-input bg-background px-2 py-2 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/15">
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="size-8 shrink-0"
            title={t('conv.mention')}
            onClick={onSimulateInvalidRef}
            disabled={!onSimulateInvalidRef}
          >
            <AtSign className="size-4" />
          </Button>
          <textarea
            value={composer}
            onChange={(e) => setComposer(e.target.value)}
            rows={2}
            placeholder={
              restoring
                ? t('conv.restoring')
                : isEmpty
                  ? t('conv.composer.emptyPlaceholder')
                  : t('conv.composer.placeholder')
            }
            disabled={Boolean(restoring)}
            className="max-h-28 min-h-[40px] flex-1 resize-none bg-transparent py-1.5 text-[0.9rem] leading-normal text-heading outline-none placeholder:text-muted-foreground disabled:opacity-60"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                void submit()
              }
            }}
          />
          <Button
            type="button"
            variant="primary"
            size="icon"
            className="shrink-0"
            disabled={Boolean(restoring) || !composer.trim() || sending}
            loading={sending}
            onClick={() => void submit()}
          >
            <SendHorizontal className="size-4" />
          </Button>
        </div>
      </div>
    </div>
  )
}

function StatusGlyph({ status }: { status: ConversationStatus }) {
  if (status === 'waiting') return <span className="text-info">❓</span>
  if (status === 'unread') return <span className="text-primary">●</span>
  if (status === 'running') return <span className="text-primary">⏳</span>
  if (status === 'cold') return <span className="text-muted-foreground">◌</span>
  return <span className="text-muted-foreground">○</span>
}

function RefChip({
  item,
  onClick,
}: {
  item: ConversationRef
  onClick?: () => void
}) {
  const { t } = useI18n()
  const Comp = onClick ? 'button' : 'span'
  return (
    <Comp
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={cn(
        'inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-1 text-[0.72rem]',
        onClick && 'cursor-pointer hover:border-primary/40',
        item.invalid
          ? 'border-destructive/40 bg-destructive-soft text-destructive line-through'
          : item.kind === 'document'
            ? 'border-primary/25 bg-primary-soft/40 text-heading'
            : 'border-border bg-muted text-heading',
      )}
      title={
        item.truncated
          ? t('conv.ref.truncatedHint')
          : item.resolved
            ? t('conv.ref.resolved')
            : undefined
      }
    >
      {item.kind === 'annotation' ? (
        <Highlighter className="size-3 shrink-0 opacity-70" />
      ) : item.kind === 'document' ? (
        <FileText className="size-3 shrink-0 opacity-70" />
      ) : (
        <Pin className="size-3 shrink-0 opacity-70" />
      )}
      <span className="truncate">{item.label}</span>
      {item.truncated ? (
        <span className="rounded bg-warning-soft px-1 text-[0.65rem] font-semibold text-warning">
          {t('conv.ref.truncated')}
        </span>
      ) : null}
      {item.resolved ? (
        <span className="text-[0.65rem] text-success">{t('conv.ref.resolved')}</span>
      ) : null}
      {item.invalid ? <X className="size-3" /> : null}
    </Comp>
  )
}

function MessageBubble({
  msg,
  locale,
  onAnswer,
}: {
  msg: ConversationMessage
  locale: string
  onAnswer?: (answer: string) => void
}) {
  const { t } = useI18n()

  if (msg.role === 'user') {
    return (
      <div className="flex justify-end">
        <div className="max-w-[92%] rounded-2xl rounded-br-md bg-primary px-3.5 py-2.5 text-[0.9rem] leading-relaxed text-primary-foreground">
          <p className="whitespace-pre-wrap">{msg.body}</p>
          <div className="mt-1 text-right text-[0.68rem] opacity-75">
            {formatDateTime(msg.inserted_at, locale)}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="flex gap-2">
      <span className="mt-1 flex size-7 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary">
        <Bot className="size-3.5" />
      </span>
      <div className="min-w-0 max-w-[92%] flex-1">
        <div className="rounded-2xl rounded-bl-md border border-border bg-background px-3.5 py-2.5 text-[0.9rem] leading-relaxed text-card-foreground">
          <p className="whitespace-pre-wrap">{msg.body}</p>
          {msg.streaming ? (
            <span className="mt-1 inline-flex items-center gap-1 text-[0.75rem] text-primary">
              <Loader2 className="size-3 animate-spin" />
              {t('conv.streaming')}
            </span>
          ) : null}
          {msg.incomplete ? (
            <div className="mt-2 flex items-center gap-2 rounded-lg bg-warning-soft/50 px-2 py-1.5 text-[0.78rem] text-heading">
              <AlertTriangle className="size-3.5 text-warning" />
              {t('conv.incomplete')}
            </div>
          ) : null}
          <div className="mt-1 text-[0.68rem] text-muted-foreground">
            {formatDateTime(msg.inserted_at, locale)}
          </div>
        </div>

        {msg.question ? (
          <div
            className={cn(
              'mt-2 rounded-xl border px-3 py-2.5',
              msg.question.answered
                ? 'border-border bg-muted/40'
                : 'border-info/40 bg-info-soft/30 ring-2 ring-info/15',
            )}
          >
            <div className="mb-1.5 flex items-center gap-1.5 text-[0.78rem] font-semibold text-heading">
              <HelpCircle className="size-3.5 text-info" />
              {msg.question.answered
                ? t('conv.question.answered')
                : t('conv.question.pending')}
            </div>
            <p className="text-[0.86rem] text-heading">{msg.question.prompt}</p>
            {msg.question.answered ? (
              <div className="mt-2 rounded-lg bg-card px-2.5 py-1.5 text-[0.84rem] text-heading">
                {t('conv.question.yourAnswer', { a: msg.question.answered })}
              </div>
            ) : msg.question.form === 'single' && msg.question.options ? (
              <div className="mt-2 flex flex-col gap-1.5">
                {msg.question.options.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => onAnswer?.(opt)}
                    className="cursor-pointer rounded-lg border border-border bg-card px-3 py-2 text-left text-[0.84rem] text-heading transition hover:border-primary hover:bg-primary-soft/40"
                  >
                    {opt}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => onAnswer?.(t('conv.question.skip'))}
                  className="cursor-pointer py-1 text-[0.78rem] text-muted-foreground hover:text-heading"
                >
                  {t('conv.question.skip')}
                </button>
              </div>
            ) : msg.question.form === 'confirm' ? (
              <div className="mt-2 flex gap-2">
                <Button size="sm" variant="primary" onClick={() => onAnswer?.(t('conv.question.yes'))}>
                  {t('conv.question.yes')}
                </Button>
                <Button size="sm" variant="secondary" onClick={() => onAnswer?.(t('conv.question.no'))}>
                  {t('conv.question.no')}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => onAnswer?.(t('conv.question.skip'))}>
                  {t('conv.question.skip')}
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  )
}

/** 侧栏 tab 角标 */
export function TabBadge({
  count,
  tone,
}: {
  count: number
  tone: 'conclusion' | 'waiting'
}) {
  if (count <= 0) return null
  return (
    <span
      className={cn(
        'inline-flex min-w-[1.15rem] items-center justify-center rounded-full px-1.5 py-0.5 text-[0.68rem] font-bold leading-none text-white',
        tone === 'conclusion' ? 'bg-amber-500' : 'bg-info',
      )}
    >
      {count}
    </span>
  )
}

export function StartTopicBar({
  selectedCount,
  onStart,
  onClear,
}: {
  selectedCount: number
  onStart: () => void
  onClear: () => void
}) {
  const { t } = useI18n()
  if (selectedCount <= 0) return null
  return (
    <div className="flex shrink-0 items-center gap-2 border-t border-border bg-primary-soft/25 px-3 py-2.5">
      <span className="text-[0.84rem] text-heading">
        {t('conv.selected', { n: selectedCount })}
      </span>
      <button
        type="button"
        className="cursor-pointer text-[0.78rem] text-muted-foreground hover:text-heading"
        onClick={onClear}
      >
        {t('common.cancel')}
      </button>
      <Button size="sm" variant="primary" className="ml-auto" onClick={onStart}>
        <MessageSquarePlus className="size-3.5" />
        {t('conv.startFromAnn')}
      </Button>
    </div>
  )
}

export function LinkedConversations({
  items,
  onOpen,
}: {
  items: Conversation[]
  onOpen: (id: string) => void
}) {
  const { t } = useI18n()
  if (items.length === 0) return null
  const active = items.filter((c) => c.status !== 'cold')
  const cold = items.filter((c) => c.status === 'cold')
  return (
    <div className="mt-2 border-t border-border/70 pt-2">
      <div className="mb-1 text-[0.72rem] text-muted-foreground">
        {t('conv.linked')}
      </div>
      <div className="flex flex-col gap-0.5">
        {active.map((c) => (
          <button
            key={c.id}
            type="button"
            className="flex cursor-pointer items-center gap-1.5 rounded-lg px-1.5 py-1 text-left text-[0.8rem] hover:bg-muted"
            onClick={() => onOpen(c.id)}
          >
            <StatusGlyph status={c.status} />
            <span className="truncate text-heading">{c.title}</span>
            <ChevronRight className="ml-auto size-3.5 text-muted-foreground" />
          </button>
        ))}
        {cold.length > 0 ? (
          <div className="px-1.5 text-[0.7rem] text-muted-foreground">
            {t('conv.moreCold', { n: cold.length })}
          </div>
        ) : null}
      </div>
    </div>
  )
}

/**
 * 批注协作态色点（卡片右上角，与正文角标同一套）：
 * 灰=待决 · 绿闪=正在聊 · 绿常亮=阶段聊完 · 黄闪=等你处理
 */
export function CollabGlyph({ visual }: { visual: AnnCollabVisual }) {
  const { t } = useI18n()
  if (visual === 'done') return null

  return (
    <span
      role="img"
      title={t(`ann.collab.${visual}`)}
      aria-label={t(`ann.collab.${visual}`)}
      className={cn('ann-collab-glyph', `ann-collab-glyph--${visual}`)}
    >
      <span className="doc-ann-collab__dot" aria-hidden />
    </span>
  )
}

