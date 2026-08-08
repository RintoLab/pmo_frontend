import { useMemo, useState, type ReactNode } from 'react'
import { MessageSquarePlus, MessagesSquare } from 'lucide-react'
import { AnnotationCard } from '@/components/docs/AnnotationCard'
import {
  annCollabVisual,
  CollabGlyph,
  conversationWaitingCount,
  ConversationDetail,
  ConversationList,
  LinkedConversations,
  TabBadge,
  type AssistantOption,
  type TopicAnnotationRef,
} from '@/components/docs/ConversationPanel'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Spinner } from '@/components/ui/spinner'
import { Textarea } from '@/components/ui/textarea'
import { useI18n } from '@/i18n/context'
import { partitionAnnotations } from '@/lib/annotations'
import { cn } from '@/lib/utils'
import type { ConversationListItem, ConversationTurn } from '@/types/conversations'
import type { Annotation } from '@/types/docs'
import type { PiAnswerPayload, PiUiRequest } from '@/types/piSession'

export type SidebarView = 'annotations' | 'conversations' | 'detail'

export function AnnotationSidebar({
  annotations,
  closedRoundIds,
  conversations = [],
  loading,
  activeId,
  highlightedIds,
  selectedIds,
  onToggleSelect,
  onSelectAnnotation,
  onHoverAnnotation,
  onCreateDocLevel,
  onResolve,
  onReject,
  onReply,
  onDeleteReply,
  onDelete,
  busyId,
  // conversations
  view,
  onViewChange,
  activeConversation,
  activeTurns = [],
  pendingUi = [],
  connectingConversation,
  streamingConversation,
  channelError,
  onOpenConversation,
  onNewConversation,
  onSendMessage,
  onAnswerUi,
  topicAnnotations,
  onOpenTopicAnnotation,
  assistantOptions,
  assistantId,
  onAssistantChange,
  className,
}: {
  annotations: Annotation[]
  closedRoundIds: ReadonlySet<string>
  conversations?: ConversationListItem[]
  loading?: boolean
  activeId?: string | null
  /** 话题详情打开时高亮的批注 id 集合 */
  highlightedIds?: ReadonlySet<string>
  selectedIds?: ReadonlySet<string>
  onToggleSelect?: (annId: string) => void
  onSelectAnnotation?: (ann: Annotation | null) => void
  onHoverAnnotation?: (ann: Annotation | null) => void
  onCreateDocLevel?: (body: string) => Promise<void> | void
  onResolve?: (ann: Annotation) => void
  onReject?: (ann: Annotation) => void
  onReply?: (ann: Annotation, body: string) => Promise<void> | void
  onDeleteReply?: (ann: Annotation, replyId: string) => Promise<void> | void
  onDelete?: (ann: Annotation) => void
  busyId?: string | null
  view?: SidebarView
  onViewChange?: (view: SidebarView) => void
  activeConversation?: ConversationListItem | null
  activeTurns?: ConversationTurn[]
  pendingUi?: PiUiRequest[]
  connectingConversation?: boolean
  streamingConversation?: boolean
  channelError?: string | null
  onOpenConversation?: (id: string) => void
  onNewConversation?: () => void
  onSendMessage?: (body: string) => Promise<void>
  onAnswerUi?: (payload: PiAnswerPayload) => Promise<void> | void
  topicAnnotations?: TopicAnnotationRef[]
  onOpenTopicAnnotation?: (annotationId: string) => void
  assistantOptions?: AssistantOption[]
  assistantId?: string | null
  onAssistantChange?: (assistantId: string) => void | Promise<void>
  className?: string
}) {
  const { t } = useI18n()
  const [showHidden, setShowHidden] = useState(false)
  const [composeOpen, setComposeOpen] = useState(false)
  const [body, setBody] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const sideView: SidebarView = view ?? 'annotations'
  const selection = selectedIds ?? new Set<string>()
  const highlight = highlightedIds ?? new Set<string>()

  const { active, collapsed, hidden } = useMemo(
    () => partitionAnnotations(annotations, closedRoundIds),
    [annotations, closedRoundIds],
  )

  const conclusionCount = useMemo(
    () =>
      annotations.filter(
        (a) =>
          a.status === 'open' &&
          a.replies.some((r) => r.source_message_id != null),
      ).length,
    [annotations],
  )
  const waitingCount = useMemo(
    () => conversationWaitingCount(conversations),
    [conversations],
  )

  const convsByAnnId = useMemo(() => {
    const map = new Map<string, ConversationListItem[]>()
    for (const c of conversations) {
      for (const aid of c.annotation_ids) {
        const list = map.get(aid) ?? []
        list.push(c)
        map.set(aid, list)
      }
    }
    return map
  }, [conversations])

  async function submitDocLevel() {
    if (!onCreateDocLevel || !body.trim()) return
    setSubmitting(true)
    try {
      await onCreateDocLevel(body.trim())
      setBody('')
      setComposeOpen(false)
    } finally {
      setSubmitting(false)
    }
  }

  const showTabs = Boolean(onViewChange) && sideView !== 'detail'

  return (
    <aside
      className={cn(
        // overflow-hidden：外层 max-height 才能把内部列表压进可视区滚动
        'flex min-h-0 max-h-[inherit] flex-col overflow-hidden rounded-lg border border-border bg-card',
        className,
      )}
      aria-label={t('ann.sidebar.label')}
    >
      {showTabs ? (
        <div
          className="flex shrink-0 border-b border-border"
          role="tablist"
          aria-label={t('conv.tabs.label')}
        >
          <SideTab
            active={sideView === 'annotations'}
            onClick={() => onViewChange?.('annotations')}
            label={t('ann.sidebar.title')}
            badge={<TabBadge count={conclusionCount} tone="conclusion" />}
          />
          <SideTab
            active={sideView === 'conversations'}
            onClick={() => onViewChange?.('conversations')}
            label={t('conv.tab')}
            badge={<TabBadge count={waitingCount} tone="waiting" />}
          />
        </div>
      ) : sideView !== 'detail' ? (
        <header className="flex items-center gap-2 border-b border-border px-3.5 py-2.5">
          <MessagesSquare className="size-4 text-primary" />
          <h2 className="text-[0.95rem] font-semibold text-heading">
            {t('ann.sidebar.title')}
          </h2>
          <span className="rounded-full bg-muted px-2 py-0.5 text-[0.75rem] font-semibold text-muted-foreground">
            {active.length + collapsed.length}
          </span>
          <div className="ml-auto flex items-center gap-1">
            <Button
              size="icon"
              variant="ghost"
              onClick={() => setComposeOpen(true)}
              title={t('ann.compose.docLevel')}
              aria-label={t('ann.compose.docLevel')}
              className="size-8"
            >
              <MessageSquarePlus className="size-3.5" />
            </Button>
          </div>
        </header>
      ) : null}

      {sideView === 'detail' && activeConversation && onSendMessage && onAnswerUi ? (
        <ConversationDetail
          conversation={activeConversation}
          turns={activeTurns}
          pendingUi={pendingUi}
          connecting={connectingConversation}
          streaming={streamingConversation}
          channelError={channelError}
          topicAnnotations={topicAnnotations}
          onBack={() => onViewChange?.('conversations')}
          onSend={onSendMessage}
          onAnswerUi={onAnswerUi}
          onOpenAnnotation={onOpenTopicAnnotation}
          assistantOptions={assistantOptions}
          assistantId={assistantId}
          onAssistantChange={onAssistantChange}
        />
      ) : null}

      {sideView === 'conversations' ? (
        <ConversationList
          items={conversations}
          onOpen={(id) => onOpenConversation?.(id)}
          onNew={() => onNewConversation?.()}
          hasOpenAnnotations={active.length > 0}
          onGoAnnotations={() => onViewChange?.('annotations')}
        />
      ) : null}

      {sideView === 'annotations' ? (
        <div className="flex min-h-0 flex-1 flex-col">
          {showTabs ? (
            <div className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-1.5">
              <span className="text-[0.78rem] text-muted-foreground">
                {t('ann.openCount', { n: active.length })}
              </span>
              <Button
                size="icon"
                variant="ghost"
                onClick={() => setComposeOpen(true)}
                title={t('ann.compose.docLevel')}
                aria-label={t('ann.compose.docLevel')}
                className="ml-auto size-8"
              >
                <MessageSquarePlus className="size-3.5" />
              </Button>
            </div>
          ) : null}

          {composeOpen ? (
            <div className="shrink-0 border-b border-border px-3.5 py-3">
              <p className="mb-1.5 text-[0.8rem] text-muted-foreground">
                {t('ann.compose.docLevelHint')}
              </p>
              <Textarea
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder={t('ann.compose.placeholder')}
                className="min-h-20 text-[0.9rem]"
                rows={3}
                autoFocus
              />
              <div className="mt-2 flex justify-end gap-1.5">
                <Button
                  size="sm"
                  variant="ghost"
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
            {loading ? (
              <div className="flex justify-center py-8">
                <Spinner />
              </div>
            ) : active.length === 0 && collapsed.length === 0 && !showHidden ? (
              <EmptyState
                title={t('ann.empty.title')}
                description={t('ann.empty.desc')}
              />
            ) : (
              <>
                {active.map((ann) => (
                  <AnnotationCard
                    key={ann.id}
                    annotation={ann}
                    active={activeId === ann.id || highlight.has(ann.id)}
                    selectable={Boolean(onToggleSelect) && ann.status === 'open'}
                    selected={selection.has(ann.id)}
                    onToggleSelect={
                      onToggleSelect ? () => onToggleSelect(ann.id) : undefined
                    }
                    collabGlyph={
                      <CollabGlyph visual={annCollabVisual(ann, conversations)} />
                    }
                    linkedSlot={
                      <LinkedConversations
                        items={convsByAnnId.get(ann.id) ?? []}
                        onOpen={(id) => onOpenConversation?.(id)}
                      />
                    }
                    onFocus={onSelectAnnotation}
                    onHover={onHoverAnnotation}
                    onResolve={onResolve}
                    onReject={onReject}
                    onReply={onReply}
                    onDeleteReply={onDeleteReply}
                    onDelete={onDelete}
                    busy={busyId === ann.id}
                  />
                ))}

                {collapsed.length > 0 ? (
                  <section className="mt-1">
                    <h3 className="mb-1.5 px-0.5 text-[0.75rem] font-semibold tracking-wide text-muted-foreground uppercase">
                      {t('ann.section.collapsed', { n: collapsed.length })}
                    </h3>
                    <div className="flex flex-col gap-2">
                      {collapsed.map((ann) => (
                        <AnnotationCard
                          key={ann.id}
                          annotation={ann}
                          active={activeId === ann.id || highlight.has(ann.id)}
                          defaultCollapsed
                          collabGlyph={
                            <CollabGlyph
                              visual={annCollabVisual(ann, conversations)}
                            />
                          }
                          linkedSlot={
                            <LinkedConversations
                              items={convsByAnnId.get(ann.id) ?? []}
                              onOpen={(id) => onOpenConversation?.(id)}
                            />
                          }
                          onFocus={onSelectAnnotation}
                          onHover={onHoverAnnotation}
                          onResolve={onResolve}
                          onReject={onReject}
                          onReply={onReply}
                          onDeleteReply={onDeleteReply}
                          onDelete={onDelete}
                          busy={busyId === ann.id}
                        />
                      ))}
                    </div>
                  </section>
                ) : null}

                {hidden.length > 0 ? (
                  <div className="mt-2 border-t border-border pt-2">
                    <button
                      type="button"
                      className="w-full cursor-pointer rounded-md px-2 py-1.5 text-left text-[0.82rem] text-muted-foreground hover:bg-muted hover:text-heading"
                      onClick={() => setShowHidden((v) => !v)}
                    >
                      {showHidden
                        ? t('ann.section.hideClosed')
                        : t('ann.section.showClosed', { n: hidden.length })}
                    </button>
                    {showHidden ? (
                      <div className="mt-2 flex flex-col gap-2">
                        {hidden.map((ann) => (
                          <AnnotationCard
                            key={ann.id}
                            annotation={ann}
                            active={activeId === ann.id}
                            defaultCollapsed
                            onFocus={onSelectAnnotation}
                            onHover={onHoverAnnotation}
                            onResolve={onResolve}
                            onReject={onReject}
                            onReply={onReply}
                            onDeleteReply={onDeleteReply}
                            onDelete={onDelete}
                            busy={busyId === ann.id}
                          />
                        ))}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </>
            )}
          </div>
        </div>
      ) : null}
    </aside>
  )
}

function SideTab({
  active,
  onClick,
  label,
  badge,
}: {
  active: boolean
  onClick: () => void
  label: string
  badge?: ReactNode
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        'relative flex flex-1 cursor-pointer items-center justify-center gap-1.5 px-3 py-2.5 text-[0.9rem] transition-colors',
        active
          ? 'border-b-2 border-primary font-semibold text-heading'
          : 'border-b-2 border-transparent text-muted-foreground hover:text-heading',
      )}
    >
      {label}
      {badge}
    </button>
  )
}
