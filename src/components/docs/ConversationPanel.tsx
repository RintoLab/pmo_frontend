import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  Bot,
  ChevronLeft,
  ChevronRight,
  Circle,
  HelpCircle,
  Loader2,
  MessageSquarePlus,
  Plus,
  SendHorizontal,
  Snowflake,
} from 'lucide-react'
import { ThinkingBlock } from '@/components/chat/ChatMessages'
import { UiRequestPanel } from '@/components/chat/UiRequestPanel'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Select } from '@/components/ui/field'
import { useI18n } from '@/i18n/context'
import {
  annCollabVisual,
  type AnnCollabVisual,
} from '@/lib/annCollab'
import { conversationTitle, sortConversations } from '@/lib/conversations'
import { formatDateTime, formatRelativeTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import type {
  ConversationListItem,
  ConversationTurn,
  ConversationUiStatus,
  MessageRef,
} from '@/types/conversations'
import type { PiAnswerPayload, PiUiRequest } from '@/types/piSession'

/** 话题详情顶部 / 空态展示的关联批注摘要 */
export type TopicAnnotationRef = {
  id: string
  /** 截断后的正文预览 */
  preview: string
  status?: string
}

export type { AnnCollabVisual }
export { annCollabVisual }
export { conversationWaitingCount, sortConversations } from '@/lib/conversations'

export function ConversationList({
  items,
  onOpen,
  onNew,
  hasOpenAnnotations,
  onGoAnnotations,
}: {
  items: ConversationListItem[]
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
                <span className="truncate font-semibold text-heading">
                  {conversationTitle(c, t('conv.untitled'))}
                </span>
              </span>
              <span className="mt-0.5 flex items-center gap-1.5 text-[0.75rem] text-muted-foreground">
                <span>{c.hot ? t('conv.hot') : t('conv.cold')}</span>
                {c.annotation_ids.length > 0 ? (
                  <>
                    <span>·</span>
                    <span>{t('conv.annCount', { n: c.annotation_ids.length })}</span>
                  </>
                ) : null}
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

function StatusIcon({ status }: { status: ConversationUiStatus }) {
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

export type AssistantOption = {
  id: string
  name: string
  /** 如 xai / grok-4.5 */
  detail?: string | null
  disabled?: boolean
}

export function ConversationDetail({
  conversation,
  turns,
  pendingUi,
  connecting,
  streaming,
  channelError,
  topicAnnotations = [],
  assistantOptions = [],
  assistantId,
  onAssistantChange,
  onBack,
  onSend,
  onAnswerUi,
  onOpenAnnotation,
}: {
  conversation: ConversationListItem
  turns: ConversationTurn[]
  pendingUi: PiUiRequest[]
  connecting?: boolean
  streaming?: boolean
  channelError?: string | null
  /** 本话题关联的批注（pending refs 或消息派生） */
  topicAnnotations?: TopicAnnotationRef[]
  assistantOptions?: AssistantOption[]
  assistantId?: string | null
  onAssistantChange?: (assistantId: string) => void | Promise<void>
  onBack: () => void
  onSend: (body: string) => Promise<void>
  onAnswerUi: (payload: PiAnswerPayload) => Promise<void> | void
  onOpenAnnotation?: (annotationId: string) => void
}) {
  const { t, locale } = useI18n()
  const [composer, setComposer] = useState('')
  const [sending, setSending] = useState(false)
  const [assistantBusy, setAssistantBusy] = useState(false)

  const isEmpty = turns.length === 0
  const hasTopicRefs = topicAnnotations.length > 0
  const status: ConversationUiStatus =
    pendingUi.length > 0
      ? 'waiting'
      : streaming
        ? 'running'
        : conversation.status

  useEffect(() => {
    setComposer('')
  }, [conversation.id])

  async function submit() {
    const body = composer.trim()
    if (!body || sending || connecting) return
    setSending(true)
    try {
      await onSend(body)
      setComposer('')
    } catch {
      /* 错误由上层展示；保留输入 */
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
            <StatusGlyph status={status} />
            <h2 className="truncate text-[0.95rem] font-semibold text-heading">
              {conversationTitle(conversation, t('conv.untitled'))}
            </h2>
          </div>
          <p className="truncate text-[0.72rem] text-muted-foreground">
            {t(`conv.status.${status}`)}
            {connecting ? ` · ${t('conv.connecting')}` : ''}
            {conversation.replay_pending ? ` · ${t('conv.replayPending')}` : ''}
          </p>
        </div>
      </header>

      {/* messages */}
      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
        {connecting ? (
          <div className="mb-3 flex items-center gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-[0.8rem] text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" />
            {t('conv.connectingHint')}
          </div>
        ) : null}

        {channelError ? (
          <div className="mb-3 flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive-soft px-3 py-2 text-[0.8rem] text-destructive">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
            <span>{channelError}</span>
          </div>
        ) : null}

        {hasTopicRefs ? (
          <div className="mb-3">
            <div className="mb-1.5 text-[0.72rem] font-medium text-muted-foreground">
              {t('conv.refs', { n: topicAnnotations.length })}
            </div>
            <TopicRefChips
              items={topicAnnotations}
              onOpen={onOpenAnnotation}
            />
          </div>
        ) : null}

        {isEmpty ? (
          <div className="rounded-xl border border-dashed border-border bg-muted/30 px-3.5 py-4">
            <h3 className="text-[0.9rem] font-semibold text-heading">
              {t('conv.emptyTopic.title')}
            </h3>
            <p className="mt-1 text-[0.82rem] text-muted-foreground">
              {hasTopicRefs
                ? t('conv.emptyTopic.desc')
                : t('conv.emptyTopic.descPlain')}
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {turns.map((m) => (
              <MessageBubble key={m.id} msg={m} locale={locale} />
            ))}
          </div>
        )}

        {pendingUi.length > 0 && !isEmpty ? (
          <div className="sticky bottom-1 flex justify-center pt-2">
            <span className="inline-flex items-center gap-1 rounded-full border border-info/40 bg-info-soft px-2.5 py-1 text-[0.75rem] font-medium text-info">
              <HelpCircle className="size-3.5" />
              {t('conv.pendingQuestion')}
            </span>
          </div>
        ) : null}
      </div>

      {pendingUi.length > 0 ? (
        <UiRequestPanel requests={pendingUi} onAnswer={onAnswerUi} />
      ) : null}

      {/* composer */}
      <div className="shrink-0 border-t border-border px-3 pt-2 pb-3">
        {assistantOptions.length > 0 && onAssistantChange ? (
          <div className="mb-2 flex items-center gap-2">
            <Bot className="size-3.5 shrink-0 text-muted-foreground" />
            <Select
              aria-label={t('conv.assistant.label')}
              value={assistantId ?? ''}
              disabled={Boolean(connecting) || streaming || sending || assistantBusy}
              className="min-w-0 flex-1 py-1.5 text-[0.82rem]"
              placeholder={t('conv.assistant.placeholder')}
              options={assistantOptions.map((a) => ({
                value: a.id,
                disabled: a.disabled,
                label: a.detail ? (
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate font-medium">{a.name}</span>
                    <span className="truncate text-[0.72rem] text-muted-foreground">
                      {a.detail}
                    </span>
                  </span>
                ) : (
                  a.name
                ),
              }))}
              onValueChange={(id) => {
                if (!id || id === assistantId) return
                setAssistantBusy(true)
                void Promise.resolve(onAssistantChange(id)).finally(() =>
                  setAssistantBusy(false),
                )
              }}
            />
          </div>
        ) : null}
        <div className="flex items-end gap-1.5 rounded-2xl border border-input bg-background px-2 py-2 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/15">
          <textarea
            value={composer}
            onChange={(e) => setComposer(e.target.value)}
            rows={2}
            placeholder={
              connecting
                ? t('conv.connecting')
                : isEmpty
                  ? t('conv.composer.emptyPlaceholder')
                  : t('conv.composer.placeholder')
            }
            disabled={Boolean(connecting)}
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
            disabled={
              Boolean(connecting) ||
              !composer.trim() ||
              sending ||
              (!assistantId && assistantOptions.length > 0)
            }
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

function StatusGlyph({ status }: { status: ConversationUiStatus }) {
  if (status === 'waiting') return <span className="text-info">❓</span>
  if (status === 'unread') return <span className="text-primary">●</span>
  if (status === 'running') return <span className="text-primary">⏳</span>
  if (status === 'cold') return <span className="text-muted-foreground">◌</span>
  return <span className="text-muted-foreground">○</span>
}

function TopicRefChips({
  items,
  onOpen,
}: {
  items: TopicAnnotationRef[]
  onOpen?: (annotationId: string) => void
}) {
  const { t } = useI18n()
  if (items.length === 0) return null
  return (
    <div className="flex flex-col gap-1">
      {items.map((item) => {
        const resolved = item.status === 'resolved' || item.status === 'dismissed'
        const body = (
          <>
            <span className="shrink-0 text-[0.68rem] font-semibold uppercase tracking-wide text-muted-foreground">
              {t('conv.ref.annotation')}
            </span>
            <span className="min-w-0 flex-1 truncate text-heading">{item.preview}</span>
            {resolved ? (
              <span className="shrink-0 text-[0.68rem] text-muted-foreground">
                {t('conv.ref.resolved')}
              </span>
            ) : null}
          </>
        )
        if (!onOpen) {
          return (
            <div
              key={item.id}
              className="flex items-center gap-2 rounded-lg border border-border bg-muted/40 px-2.5 py-1.5 text-[0.8rem]"
            >
              {body}
            </div>
          )
        }
        return (
          <button
            key={item.id}
            type="button"
            title={t('conv.ref.clickAnn')}
            onClick={() => onOpen(item.id)}
            className="flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-muted/40 px-2.5 py-1.5 text-left text-[0.8rem] transition-colors hover:border-input hover:bg-muted"
          >
            {body}
            <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
          </button>
        )
      })}
    </div>
  )
}

function messageAnnotationIds(refs: MessageRef[] | undefined): string[] {
  if (!refs?.length) return []
  const out: string[] = []
  const seen = new Set<string>()
  for (const r of refs) {
    const id =
      r.ref_type === 'annotation' && r.ref_id
        ? r.ref_id
        : r.payload?.type === 'annotation' && typeof r.payload.id === 'string'
          ? r.payload.id
          : null
    if (!id || seen.has(id)) continue
    seen.add(id)
    out.push(id)
  }
  return out
}

function MessageBubble({
  msg,
  locale,
}: {
  msg: ConversationTurn
  locale: string
}) {
  const { t } = useI18n()
  const annIds = messageAnnotationIds(msg.refs)

  if (msg.role === 'user') {
    return (
      <div className="flex justify-end">
        <div className="max-w-[92%] rounded-2xl rounded-br-md bg-primary px-3.5 py-2.5 text-[0.9rem] leading-relaxed text-primary-foreground">
          {annIds.length > 0 ? (
            <div className="mb-1.5">
              <span className="rounded-md bg-primary-foreground/15 px-1.5 py-0.5 text-[0.72rem] font-medium">
                {t('conv.refs', { n: annIds.length })}
              </span>
            </div>
          ) : null}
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
          {msg.thinking ? (
            <ThinkingBlock text={msg.thinking} streaming={Boolean(msg.streaming)} />
          ) : null}
          {msg.body ? <p className="whitespace-pre-wrap">{msg.body}</p> : null}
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

/**
 * 开话题入口（替代原右下角 AI 浮钮）：常显，选中与否同一套 UI。
 * 无选中 → 新空白话题；有选中 → 描述变为「已选 n 条」，动作带上批注 refs。
 */
export function StartTopicFab({
  selectedCount,
  onStart,
  onClear,
}: {
  selectedCount: number
  onStart: () => void
  onClear: () => void
}) {
  const { t } = useI18n()
  const hasSelection = selectedCount > 0
  const description = hasSelection
    ? t('conv.selected', { n: selectedCount })
    : t('conv.fab.hint')

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-end p-5">
      <div
        role="region"
        aria-label={t('conv.new')}
        className="pointer-events-auto flex max-w-[min(24rem,calc(100vw-2.5rem))] items-center gap-2 rounded-2xl border border-border bg-card/95 px-3 py-2.5 shadow-card backdrop-blur-md"
      >
        <span className="min-w-0 flex-1 truncate text-[0.84rem] text-muted-foreground">
          {description}
        </span>
        {hasSelection ? (
          <button
            type="button"
            className="shrink-0 cursor-pointer text-[0.78rem] text-muted-foreground hover:text-heading"
            onClick={onClear}
          >
            {t('common.cancel')}
          </button>
        ) : (
          // 占位：与「取消」同宽，避免选中时主按钮位移
          <span className="invisible shrink-0 text-[0.78rem]" aria-hidden>
            {t('common.cancel')}
          </span>
        )}
        <Button
          size="sm"
          variant="primary"
          className="shrink-0"
          onClick={onStart}
          aria-label={t('conv.new')}
          title={t('conv.new')}
        >
          <MessageSquarePlus className="size-3.5" />
          {t('conv.new')}
        </Button>
      </div>
    </div>
  )
}

/** @deprecated 使用 StartTopicFab */
export const StartTopicBar = StartTopicFab

export function LinkedConversations({
  items,
  onOpen,
}: {
  items: ConversationListItem[]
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
            <span className="truncate text-heading">
              {conversationTitle(c, t('conv.untitled'))}
            </span>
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
