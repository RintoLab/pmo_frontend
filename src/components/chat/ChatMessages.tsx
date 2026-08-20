import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useState,
} from 'react'
import { Bot, ChevronDown, ChevronRight, Loader2, Wrench } from 'lucide-react'
import { FollowLatestButton } from '@/components/chat/FollowLatestButton'
import { useFollowLatest } from '@/hooks/useFollowLatest'
import { useI18n, useT } from '@/i18n/context'
import { formatDateTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { ChatItem } from '@/types/piSession'

export function ThinkingBlock({
  text,
  /** 流式中自动展开，结束后自动折叠；仍可手动点开/收起 */
  streaming = false,
}: {
  text: string
  streaming?: boolean
}) {
  const t = useT()
  const [open, setOpen] = useState(streaming)
  const {
    scrollRef,
    contentRef,
    isFollowingLatest,
    onScroll,
    onWheel,
    followLatest,
  } = useFollowLatest(text)

  useEffect(() => {
    // 流式开始强制展开；结束自动折叠。传输过程中用户手动收起则尊重（仅 streaming 边沿同步）。
    setOpen(streaming)
  }, [streaming])

  useLayoutEffect(() => {
    if (open && streaming) followLatest()
  }, [open, streaming, followLatest])

  if (!text.trim()) return null
  return (
    <div className="relative mb-1.5 rounded-md border border-border/70 bg-muted/40 text-[0.82rem]">
      <button
        type="button"
        className="flex w-full cursor-pointer items-center gap-1 px-2 py-1.5 text-left text-muted-foreground hover:text-card-foreground"
        onClick={() => setOpen((v) => !v)}
      >
        {open ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
        <span>{t('chat.thinking')}</span>
        {streaming ? (
          <Loader2 className="ml-auto size-3 shrink-0 animate-spin text-primary" />
        ) : null}
      </button>
      {open ? (
        <div className="relative border-t border-border/70">
          <div
            ref={scrollRef}
            className="max-h-48 overflow-auto px-2.5 py-2"
            onScroll={onScroll}
            onWheel={onWheel}
          >
            <div
              ref={contentRef}
              className="whitespace-pre-wrap text-muted-foreground"
            >
              {text}
            </div>
          </div>
          {streaming ? (
            <FollowLatestButton
              compact
              visible={!isFollowingLatest}
              onClick={followLatest}
              label={t('chat.thinkingFollowLatest')}
            />
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

function ToolCallsBlock({
  toolCalls,
}: {
  toolCalls: Array<{ id: string; name: string; arguments: Record<string, unknown> }>
}) {
  const t = useT()
  if (toolCalls.length === 0) return null
  return (
    <div className="mt-1.5 flex flex-col gap-1">
      {toolCalls.map((call) => (
        <details
          key={call.id}
          className="rounded-md border border-border/70 bg-muted/30 text-[0.82rem]"
        >
          <summary className="flex cursor-pointer list-none items-center gap-1.5 px-2 py-1.5 text-muted-foreground marker:content-none [&::-webkit-details-marker]:hidden">
            <Wrench className="size-3.5 shrink-0" />
            <span className="font-medium text-card-foreground">{call.name}</span>
            <span className="text-muted-foreground">{t('chat.toolCall')}</span>
          </summary>
          <pre className="max-h-40 overflow-auto border-t border-border/70 px-2.5 py-2 whitespace-pre-wrap text-muted-foreground">
            {JSON.stringify(call.arguments, null, 2)}
          </pre>
        </details>
      ))}
    </div>
  )
}

function SystemText({ text, level }: { text: string; level?: 'info' | 'warning' | 'error' }) {
  const t = useT()
  let label = text
  if (text === 'session_exited') label = t('chat.system.exited')
  else if (text === 'session_expired') label = t('chat.system.expired')
  else if (text.startsWith('prompt_failed:')) {
    label = t('chat.system.promptFailed', { reason: text.slice('prompt_failed:'.length) })
  } else if (text.startsWith('answer_failed:')) {
    label = t('chat.system.answerFailed', { reason: text.slice('answer_failed:'.length) })
  }

  return (
    <div
      className={cn(
        'mx-auto max-w-[90%] rounded-full px-3 py-1 text-center text-[0.78rem]',
        level === 'error' && 'bg-destructive-soft text-destructive',
        level === 'warning' && 'bg-warning-soft text-warning',
        (!level || level === 'info') && 'bg-muted text-muted-foreground',
      )}
    >
      {label}
    </div>
  )
}

function itemDateTime(at: number): string {
  const milliseconds = at < 1_000_000_000_000 ? at * 1000 : at
  return new Date(milliseconds).toISOString()
}

function MessageBubble({ item }: { item: ChatItem }) {
  const { t, locale } = useI18n()
  const time = formatDateTime(itemDateTime(item.at), locale)

  if (item.kind === 'system') {
    return <SystemText text={item.text} level={item.level} />
  }

  if (item.kind === 'user') {
    return (
      <div className="flex justify-end">
        <div className="max-w-[92%] rounded-2xl rounded-br-md bg-primary px-3.5 py-2.5 text-[0.9rem] leading-relaxed text-primary-foreground">
          <p className="whitespace-pre-wrap">{item.text}</p>
          <div className="mt-1 text-right text-[0.68rem] opacity-75">{time}</div>
        </div>
      </div>
    )
  }

  if (item.kind === 'tool') {
    return (
      <div className="flex gap-2">
        <span className="mt-1 flex size-7 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
          <Wrench className="size-3.5" />
        </span>
        <details
          className={cn(
            'min-w-0 max-w-[92%] flex-1 rounded-xl border text-[0.82rem]',
            item.isError
              ? 'border-destructive/30 bg-destructive-soft/40'
              : 'border-border bg-muted/40',
          )}
        >
          <summary className="flex cursor-pointer list-none items-center gap-1.5 px-2.5 py-1.5 marker:content-none [&::-webkit-details-marker]:hidden">
            <span className="font-medium">
              {t('chat.toolResult', { name: item.toolName })}
            </span>
            {item.isError ? (
              <span className="text-destructive">{t('chat.toolError')}</span>
            ) : null}
          </summary>
          <pre className="max-h-48 overflow-auto border-t border-border/70 px-2.5 py-2 whitespace-pre-wrap text-muted-foreground">
            {item.text || t('chat.emptyToolResult')}
          </pre>
          <div className="px-2.5 pb-1.5 text-[0.68rem] text-muted-foreground">
            {time}
          </div>
        </details>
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
          {item.thinking ? (
            <ThinkingBlock text={item.thinking} streaming={item.streaming} />
          ) : null}
          {item.text ? (
            <div className="whitespace-pre-wrap">
              {item.text}
              {item.streaming ? (
                <span className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse bg-primary/70 align-middle" />
              ) : null}
            </div>
          ) : item.streaming ? (
            <span className="inline-flex items-center gap-1 text-[0.75rem] text-primary">
              <Loader2 className="size-3 animate-spin" />
              {t('chat.generating')}
            </span>
          ) : (
            <div className="text-muted-foreground">{t('chat.emptyAssistant')}</div>
          )}
          <ToolCallsBlock toolCalls={item.toolCalls} />
          {item.error ? (
            <div className="mt-1.5 text-[0.82rem] text-destructive">{item.error}</div>
          ) : null}
          <div className="mt-1 text-[0.68rem] text-muted-foreground">{time}</div>
        </div>
      </div>
    </div>
  )
}

export type ChatMessagesHandle = {
  followLatest: () => void
}

export const ChatMessages = forwardRef<ChatMessagesHandle, { items: ChatItem[] }>(
  function ChatMessages({ items }, ref) {
    const t = useT()
    const {
      scrollRef,
      contentRef,
      isFollowingLatest,
      onScroll,
      onWheel,
      followLatest,
    } = useFollowLatest(items)

    useImperativeHandle(ref, () => ({ followLatest }), [followLatest])

    return (
      <div className="relative flex min-h-0 flex-1">
        <div
          ref={scrollRef}
          className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3.5 py-3"
          onScroll={onScroll}
          onWheel={onWheel}
        >
          <div ref={contentRef} className="flex min-h-full flex-col gap-3">
            {items.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center">
                <p className="font-serif text-lg text-heading">{t('chat.emptyTitle')}</p>
                <p className="max-w-[32ch] text-[0.9rem] leading-relaxed text-muted-foreground">
                  {t('chat.emptyDesc')}
                </p>
              </div>
            ) : (
              items.map((item) => <MessageBubble key={item.id} item={item} />)
            )}
          </div>
        </div>
        <FollowLatestButton
          visible={!isFollowingLatest}
          onClick={followLatest}
        />
      </div>
    )
  },
)
