import { withRequestedPrompt } from '@/lib/conversationDraft'
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  Bot,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Circle,
  ClipboardCheck,
  FileText,
  Folder,
  HelpCircle,
  Link2,
  Loader2,
  Maximize2,
  MessageCircle,
  MessageSquare,
  MessageSquarePlus,
  Minimize2,
  Paperclip,
  Plus,
  SendHorizontal,
  Trash2,
  User,
  X,
} from 'lucide-react'
import { deleteAttachment, uploadAttachment } from '@/api/attachments'
import { listPromptShortcuts } from '@/api/promptShortcuts'
import { AttachmentPreview } from '@/components/chat/AttachmentPreview'
import { ThinkingBlock } from '@/components/chat/ChatMessages'
import { FollowLatestButton } from '@/components/chat/FollowLatestButton'
import { PromptShortcutIcon } from '@/components/chat/PromptShortcutIcon'
import {
  InlineReferenceEditor,
  type InlineReferenceEditorHandle,
} from '@/components/chat/InlineReferenceEditor'
import {
  ResourceMentionMenu,
  type ComposerResourceRef,
  type ResourceMentionContext,
  type ResourceMentionMenuHandle,
} from '@/components/chat/ResourceMentionMenu'
import { UiRequestPanel } from '@/components/chat/UiRequestPanel'
import { WorksetReferenceText } from '@/components/chat/WorksetReferenceText'
import { BlockView } from '@/components/docs/BlockView'
import { ReferenceResolutionProvider } from '@/components/docs/ReferenceResolution'
import type {
  TopicAnnotationRef,
  TopicResourceRef,
} from '@/components/docs/conversationPanelTypes'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Field, Select, TextInput } from '@/components/ui/field'
import { Modal } from '@/components/ui/modal'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import { useFollowLatest } from '@/hooks/useFollowLatest'
import { useAsync } from '@/hooks/useAsync'
import { useDocumentLinkReferences } from '@/hooks/useDocumentLinkReferences'
import { useI18n } from '@/i18n/context'
import {
  hasAnnotationDrag,
  readAnnotationDrag,
  type DraggedAnnotationRef,
} from '@/lib/annotationDrag'
import type { AnnCollabVisual } from '@/lib/annCollab'
import { resolveAiModelSelection, type AiModelSelection } from '@/lib/aiModelSelection'
import { ChatAgentControl, chatAgentCanSend, type ChatAgentControlState } from '@/components/chat/ChatAgentControl'
import {
  attachmentIdsFromRefs,
  coalesceAdjacentAiTurns,
  conversationDisplayStatus,
  conversationTitle,
  groupConversationsByDate,
  sortConversations,
} from '@/lib/conversations'
import { formatDateTime, formatRelativeTime } from '@/lib/format'
import {
  compactInlineRefs,
  inlineRefToken,
  insertInlineRef,
  parseInlineRefs,
  removeInlineRef,
} from '@/lib/inlineRefs'
import { isSvgImage, prepareImageUpload } from '@/lib/svgImage'
import { shownPromptShortcuts } from '@/lib/promptShortcuts'
import { cn } from '@/lib/utils'
import type { AiProviderModels, Attachment } from '@/types/api'
import type {
  ConversationListItem,
  ConversationTurn,
  ConversationUiStatus,
  MessageRefInput,
} from '@/types/conversations'
import type { PiAnswerPayload, PiUiRequest } from '@/types/piSession'

/** 返回光标前正在输入的 @ 查询；空白和常见中英文标点都可作为边界。 */
function calendarDateKey(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function formatConversationGroupDate(date: Date, locale: string, now: Date): string {
  return new Intl.DateTimeFormat(locale, {
    year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric',
    month: 'long',
    day: 'numeric',
    weekday: 'short',
  }).format(date)
}

function mentionAtCaret(
  value: string,
  caret: number,
): { start: number; end: number; query: string } | null {
  const before = value.slice(0, caret)
  const match = before.match(/(?:^|[\s([{"'，。！？、：；])@([^\s@]*)$/u)
  if (!match) return null
  const query = match[1] ?? ''
  return {
    start: caret - query.length - 1,
    end: caret,
    query,
  }
}

function ConversationDeleteButton({ title, onDelete }: {
  title: string
  onDelete: () => Promise<void>
}) {
  const { t } = useI18n()
  const [armed, setArmed] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const deletingRef = useRef(false)
  const label = deleting ? t('common.processing') : armed ? t('conv.deleteAgain') : t('conv.delete')

  async function handleClick() {
    if (deletingRef.current) return
    if (!armed) {
      setArmed(true)
      return
    }
    deletingRef.current = true
    setDeleting(true)
    try {
      await onDelete()
    } finally {
      deletingRef.current = false
      setDeleting(false)
      setArmed(false)
    }
  }

  return (
    <div className="group/delete relative mr-2 shrink-0">
      <button
        type="button"
        aria-label={`${label}：${title}`}
        disabled={deleting}
        onClick={() => void handleClick()}
        onMouseLeave={() => setArmed(false)}
        onBlur={() => setArmed(false)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') setArmed(false)
        }}
        className={cn(
          'flex size-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground/50 transition-colors hover:bg-destructive-soft hover:text-destructive focus-visible:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-wait',
          armed && 'bg-destructive-soft text-destructive',
        )}
      >
        {deleting ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
      </button>
      <span
        role="tooltip"
        className={cn(
          'pointer-events-none absolute right-full top-1/2 z-10 mr-1 -translate-y-1/2 whitespace-nowrap rounded-md border border-border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-sm',
          !armed && 'hidden group-hover/delete:block group-focus-within/delete:block',
        )}
      >
        {label}
      </span>
    </div>
  )
}

export function ConversationList({
  items,
  onOpen,
  onDelete,
  onNew,
  hasUnconfirmedAnnotations,
  onGoAnnotations,
  showFooterNewAction = true,
  activeId = null,
  showDraftItem = false,
  draftActive = false,
}: {
  items: ConversationListItem[]
  onOpen: (id: string) => void
  onDelete?: (id: string) => Promise<void>
  onNew: () => void
  hasUnconfirmedAnnotations: boolean
  onGoAnnotations: () => void
  showFooterNewAction?: boolean
  activeId?: string | null
  showDraftItem?: boolean
  draftActive?: boolean
}) {
  const { t, locale } = useI18n()
  const groups = useMemo(() => groupConversationsByDate(items), [items])
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(
    () => new Set(),
  )
  const initializedGroupKeysRef = useRef(new Set<string>())
  const now = new Date()
  const todayKey = calendarDateKey(now)
  const yesterday = new Date(now)
  yesterday.setDate(yesterday.getDate() - 1)
  const yesterdayKey = calendarDateKey(yesterday)
  const twoDaysAgo = new Date(now)
  twoDaysAgo.setDate(twoDaysAgo.getDate() - 2)
  const twoDaysAgoKey = calendarDateKey(twoDaysAgo)

  useEffect(() => {
    const newlyCollapsed: string[] = []
    for (const group of groups) {
      if (initializedGroupKeysRef.current.has(group.key)) continue
      initializedGroupKeysRef.current.add(group.key)
      if (group.key === 'unknown' || group.key <= twoDaysAgoKey) {
        newlyCollapsed.push(group.key)
      }
    }
    if (newlyCollapsed.length === 0) return
    setCollapsedGroups((current) => {
      const next = new Set(current)
      newlyCollapsed.forEach((key) => next.add(key))
      return next
    })
  }, [groups, twoDaysAgoKey])

  if (groups.length === 0 && !showDraftItem) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
          <EmptyState
            className="conv-empty-list"
            title={t('conv.empty.title')}
            description={
              hasUnconfirmedAnnotations
                ? t('conv.empty.descWithAnn')
                : t('conv.empty.desc')
            }
            action={
              hasUnconfirmedAnnotations ? (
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
      </div>
    )
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <div className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto bg-card py-1">
        {showDraftItem ? (
          <button
            type="button"
            onClick={onNew}
            className={cn(
              'relative flex min-h-14 min-w-0 w-full cursor-pointer items-center gap-2.5 overflow-hidden border-0 border-b border-border/60 px-3 py-2 text-left transition-colors before:absolute before:inset-y-2.5 before:left-0 before:w-[3px] before:rounded-r-full before:bg-transparent',
              draftActive
                ? 'bg-primary-soft/60 text-primary before:bg-primary'
                : 'bg-card text-heading hover:bg-muted/45',
            )}
          >
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary">
              <MessageSquarePlus className="size-3.5" />
            </span>
            <span className="min-w-0 flex-1 truncate font-semibold">{t('conv.new')}</span>
          </button>
        ) : null}
        {groups.map((group, groupIndex) => {
          const heading =
            group.key === todayKey
              ? t('conv.date.today')
              : group.key === yesterdayKey
                ? t('conv.date.yesterday')
                : group.date
                  ? formatConversationGroupDate(group.date, locale, now)
                  : t('conv.date.unknown')
          const collapsible = group.key === 'unknown' || group.key < todayKey
          const collapsed = collapsible && collapsedGroups.has(group.key)

          return (
            <section key={group.key} className="min-w-0 overflow-hidden" aria-label={heading}>
              <h3
                className={cn(
                  'px-2.5 pb-1 pt-2 text-[0.7rem] font-semibold text-muted-foreground',
                  groupIndex === 0 && 'pt-1',
                )}
              >
                {collapsible ? (
                  <button
                    type="button"
                    aria-expanded={!collapsed}
                    onClick={() =>
                      setCollapsedGroups((current) => {
                        const next = new Set(current)
                        if (next.has(group.key)) next.delete(group.key)
                        else next.add(group.key)
                        return next
                      })
                    }
                    className="flex min-w-0 w-full cursor-pointer items-center gap-1 overflow-hidden rounded-md px-1 py-0.5 text-left hover:bg-muted/60 hover:text-heading"
                  >
                    {collapsed ? (
                      <ChevronRight className="size-3.5" />
                    ) : (
                      <ChevronDown className="size-3.5" />
                    )}
                    <span className="min-w-0 flex-1 truncate">{heading}</span>
                    <span className="shrink-0 font-normal tabular-nums">
                      {group.items.length}
                    </span>
                  </button>
                ) : (
                  <span className="block px-1 py-0.5">{heading}</span>
                )}
              </h3>
              {!collapsed && group.items.map((c) => (
                <div
                  key={c.id}
                  className={cn(
                    'relative flex min-h-12 min-w-0 w-full items-center border-0 border-t border-border/60 bg-card text-left transition-colors before:absolute before:inset-y-2.5 before:left-0 before:w-[3px] before:rounded-r-full before:bg-transparent hover:bg-muted/45',
                    c.status === 'waiting' && 'bg-info-soft/20',
                    c.id === activeId && 'bg-primary-soft/60 before:bg-primary',
                  )}
                >
                  <button
                    type="button"
                    onClick={() => onOpen(c.id)}
                    className="flex min-h-12 min-w-0 flex-1 cursor-pointer items-center gap-2 px-3 py-2 text-left"
                  >
                    <StatusIcon status={c.activity ?? c.status} />
                    <span className="min-w-0 flex-1 overflow-hidden">
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span className="block min-w-0 flex-1 truncate text-[0.82rem] font-medium text-heading">
                          {conversationTitle(c, t('conv.untitled'))}
                        </span>
                      </span>
                      <span className="mt-0.5 block min-w-0 truncate text-[0.68rem] text-muted-foreground">
                        {formatRelativeTime(c.updated_at, locale)}
                        {c.annotation_ids.length > 0
                          ? ` · ${t('conv.annCount', { n: c.annotation_ids.length })}`
                          : ''}
                      </span>
                    </span>
                  </button>
                  {onDelete ? (
                    <ConversationDeleteButton
                      title={conversationTitle(c, t('conv.untitled'))}
                      onDelete={() => onDelete(c.id)}
                    />
                  ) : null}
                </div>
              ))}
            </section>
          )
        })}
      </div>
      {showFooterNewAction ? (
        <div className="shrink-0 border-t border-border p-2.5">
          <Button variant="secondary" className="w-full" onClick={onNew}>
            <Plus className="size-3.5" />
            {t('conv.new')}
          </Button>
        </div>
      ) : null}
    </div>
  )
}

function StatusIcon({ status }: { status: ConversationUiStatus | 'ready' }) {
  const { t } = useI18n()
  const label = t(`conv.status.${conversationDisplayStatus(status)}`)
  const wrap = 'flex size-4 shrink-0 items-center justify-center'
  if (status === 'running') {
    return (
      <span className={cn(wrap, 'text-primary')} title={label} aria-label={label}>
        <Loader2 aria-hidden className="size-3.5 motion-safe:animate-spin" />
      </span>
    )
  }
  if (status === 'waiting') {
    return (
      <span className={cn(wrap, 'text-info')} title={label} aria-label={label}>
        <HelpCircle aria-hidden className="size-3.5" />
      </span>
    )
  }
  return (
    <span
      className={cn(wrap, 'text-muted-foreground')}
      title={label}
      aria-label={label}
    >
      <MessageCircle aria-hidden className="size-3.5" />
    </span>
  )
}

type ComposerAttachment = {
  clientId: string
  file: File
  previewUrl: string
  status: 'uploading' | 'ready' | 'error'
  attachment?: Attachment
}

/** 浮动话题窗口在列表、详情中共用的放大/还原按钮。 */
export function ConversationPanelExpandButton({
  expanded,
  onToggle,
  onClose,
}: {
  expanded: boolean
  onToggle: () => void
  onClose?: () => void
}) {
  const { t } = useI18n()
  const label = expanded ? t('conv.panel.collapse') : t('conv.panel.expand')
  return (
    <span className="inline-flex shrink-0 items-center">
      <Button
        size="icon"
        variant="ghost"
        className="size-7 border-0"
        onClick={onToggle}
        aria-label={label}
        aria-expanded={expanded}
        title={label}
      >
        {expanded ? (
          <Minimize2 className="size-3.5" />
        ) : (
          <Maximize2 className="size-3.5" />
        )}
      </Button>
      {onClose ? (
        <Button
          size="icon"
          variant="ghost"
          className="size-7 border-0"
          onClick={onClose}
          aria-label={t('common.close')}
          title={t('common.close')}
        >
          <X className="size-3.5" />
        </Button>
      ) : null}
    </span>
  )
}

export function ConversationDetail({
  conversation,
  turns,
  pendingUi,
  connecting,
  streaming,
  channelError,
  topicAnnotations = [],
  topicResources = [],
  showTopicRefs = true,
  isNewConversation = false,
  requestedShortcutLabel = null,
  requestedPrompt = null,
  onPromptApplied,
  onShortcutApplied,
  /** 从批注跳入时，返回应回到该批注 */
  backToAnnotation = false,
  agentControl,
  aiModelCatalog = [],
  aiSelection,
  attachmentActorId,
  onAiSelectionChange,
  onRename,
  mentionContext = { kind: 'global' },
  expanded = false,
  onToggleExpanded,
  onClosePanel,
  showBackAction = true,
  onBack,
  onSend,
  onAnswerUi,
  onOpenAnnotation,
  /** 详情头部右侧的扩展槽（如话题的「审阅并提交」入口） */
  headerSlot = null,
}: {
  conversation: ConversationListItem
  turns: ConversationTurn[]
  pendingUi: PiUiRequest[]
  connecting?: boolean
  streaming?: boolean
  channelError?: string | null
  /** 本话题关联的批注（pending refs 或消息派生） */
  topicAnnotations?: TopicAnnotationRef[]
  /** 本话题关联的文档、批注、项目、附件等资源。 */
  topicResources?: TopicResourceRef[]
  /** 是否展示关联资源区。 */
  showTopicRefs?: boolean
  /** 尚未发送首条消息的新话题；其待发送引用会参与资源区与快捷推荐。 */
  isNewConversation?: boolean
  /** 外部入口请求填入快捷提示词；仅填入草稿，不发送。 */
  requestedShortcutLabel?: string | null
  /** A card action fills a draft; it never sends and preserves existing text. */
  requestedPrompt?: { text: string } | null
  onPromptApplied?: () => void
  onShortcutApplied?: () => void
  backToAnnotation?: boolean
  /** Selection is local to drafts; established chats supply a read-only identity. */
  agentControl?: ChatAgentControlState
  aiModelCatalog?: readonly AiProviderModels[]
  aiSelection?: AiModelSelection | null
  /** Human actor credited for image uploads. */
  attachmentActorId?: string | null
  onAiSelectionChange?: (selection: AiModelSelection) => void
  /** 手动标题会覆盖自动标题，后端负责标记 title_source=manual。 */
  onRename?: (title: string) => void | Promise<void>
  /** @ 引用菜单按当前页面优先展示的资源范围。 */
  mentionContext?: ResourceMentionContext
  expanded?: boolean
  onToggleExpanded?: () => void
  onClosePanel?: () => void
  /** 分栏布局已有常驻列表时可隐藏返回按钮。 */
  showBackAction?: boolean
  onBack: () => void
  onSend: (
    body: string,
    refs: MessageRefInput[] | undefined,
    aiSelection: AiModelSelection | null,
  ) => Promise<void>
  onAnswerUi: (payload: PiAnswerPayload) => Promise<void> | void
  onOpenAnnotation?: (annotationId: string) => void
  headerSlot?: ReactNode
}) {
  const { t, locale } = useI18n()
  const { data: promptShortcuts } = useAsync(
    async (signal) => (await listPromptShortcuts(signal)).data,
    [],
  )
  const [composer, setComposer] = useState('')
  const appliedPrompt = useRef<{ text: string } | null>(null)
  const [composerExpanded, setComposerExpanded] = useState(false)
  const [sending, setSending] = useState(false)
  const submissionRef = useRef<object | null>(null)
  const [renameOpen, setRenameOpen] = useState(false)
  const [renameValue, setRenameValue] = useState('')
  const [renameBusy, setRenameBusy] = useState(false)
  const [composerRefs, setComposerRefs] = useState<ComposerResourceRef[]>([])
  const [composerAttachments, setComposerAttachments] = useState<ComposerAttachment[]>([])
  const [mention, setMention] = useState<{
    start: number
    end: number
    query: string
  } | null>(null)
  const editorRef = useRef<InlineReferenceEditorHandle>(null)
  const mentionMenuRef = useRef<ResourceMentionMenuHandle>(null)
  const attachmentInputRef = useRef<HTMLInputElement>(null)
  const composerAttachmentsRef = useRef<ComposerAttachment[]>([])
  const cancelledUploadIdsRef = useRef(new Set<string>())
  composerAttachmentsRef.current = composerAttachments
  /** Escape 后把当前 @ 当普通文本；离开该 token 或删掉 @ 后才允许再次触发。 */
  const dismissedMentionStartRef = useRef<number | null>(null)
  const documentLinks = useDocumentLinkReferences(composer, composerRefs, editorRef, (content, refs) => {
    setComposer(content)
    setComposerRefs(refs)
    setMention(null)
    dismissedMentionStartRef.current = null
  })
  const [dragOverPanel, setDragOverPanel] = useState(false)
  const composerReadOnly = agentControl?.kind === 'session' && Boolean(agentControl.readOnly)
  // Multica turns are already canonical; preserve distinct persisted messages.
  const displayTurns = useMemo(
    () => agentControl ? turns : coalesceAdjacentAiTurns(turns),
    [agentControl, turns],
  )
  const {
    scrollRef,
    contentRef,
    isFollowingLatest,
    onScroll,
    onWheel,
    followLatest,
  } = useFollowLatest(displayTurns)

  const isEmpty = displayTurns.length === 0
  const resources = useMemo(() => {
    const out: TopicResourceRef[] = []
    const seen = new Set<string>()
    const push = (item: TopicResourceRef) => {
      const key = `${item.type}:${item.id}`
      if (seen.has(key)) return
      seen.add(key)
      out.push(item)
    }
    topicResources.forEach(push)
    topicAnnotations.forEach((annotation) =>
      push({
        type: 'annotation',
        id: annotation.id,
        title: annotation.preview,
        confirmed: annotation.confirmed,
      }),
    )
    parseInlineRefs(composer).forEach((segment) => {
      if (segment.type !== 'reference') return
      const resource = composerRefs[segment.index]
      if (!resource) return
      push({
        type: resource.type,
        id: resource.id,
        title: resource.title,
        subtitle: resource.subtitle,
        href: resource.href,
      })
    })
    return out
  }, [composer, composerRefs, topicAnnotations, topicResources])
  const hasTopicRefs = resources.length > 0
  const shortcutReferences = useMemo(
    () => composerAttachments.some((item) => item.status === 'ready')
      ? [...resources, { type: 'attachment' }]
      : resources,
    [composerAttachments, resources],
  )
  const quickStartActions = useMemo(
    () => shownPromptShortcuts(promptShortcuts ?? [], shortcutReferences),
    [promptShortcuts, shortcutReferences],
  )
  const aiModelOptions = useMemo(
    () =>
      aiModelCatalog.flatMap(({ provider, models }) =>
        models.map((model) => ({
          provider,
          model,
          value: JSON.stringify([provider, model.model]),
          label: `${provider} / ${
            model.name ? `${model.name} (${model.model})` : model.model
          }`,
        })),
      ),
    [aiModelCatalog],
  )
  const selectedModelOption = aiModelOptions.find(
    (item) =>
      item.provider === aiSelection?.provider &&
      item.model.model === aiSelection?.model,
  )
  const selectedModel = selectedModelOption?.model
  const thinkingLevels = selectedModel?.thinking_levels ?? []
  const declaredConversationMode = conversation.mode ?? 'actor'
  // 旧前端创建的无 Actor 草稿无法发送；在当前普通聊天 UI 中把它作为 chat 待迁移。
  const usesChatModel = !agentControl && (declaredConversationMode === 'chat' || !conversation.assistant_actor_id)
  const assistantSelectionReady = agentControl
    ? chatAgentCanSend(agentControl)
    : usesChatModel
      ? Boolean(aiSelection && selectedModel)
      : Boolean(conversation.assistant_actor_id)
  const backLabel = backToAnnotation ? t('conv.backToAnn') : t('conv.back')
  const activityStatus =
    pendingUi.length > 0 ? 'waiting' : streaming ? 'running' : 'ready'
  const panelToggle = onToggleExpanded ? (
    <ConversationPanelExpandButton
      expanded={expanded}
      onToggle={onToggleExpanded}
      onClose={onClosePanel}
    />
  ) : null
  const resourceButton = (
    <Button
      size="icon"
      variant="ghost"
      className="relative size-7 shrink-0"
      aria-label={`${t('conv.resources')} (${resources.length})`}
      title={t('conv.resources')}
      disabled={!hasTopicRefs}
    >
      <Link2 className="size-3.5" />
      {hasTopicRefs ? (
        <span
          aria-hidden
          className="absolute -top-0.5 -right-0.5 flex min-w-3.5 items-center justify-center rounded-full border border-background bg-primary px-0.5 text-[0.52rem] leading-3 text-primary-foreground"
        >
          {resources.length > 99 ? '99+' : resources.length}
        </span>
      ) : null}
    </Button>
  )
  const resourceMenu = showTopicRefs ? (
    hasTopicRefs ? (
      <Popover>
        <PopoverTrigger asChild>{resourceButton}</PopoverTrigger>
        <PopoverContent
          align="end"
          sideOffset={6}
          aria-label={t('conv.resources')}
          className="w-[min(18rem,calc(100vw-2rem))] p-1.5"
        >
          <TopicResourceList
            compact
            items={resources}
            onOpenAnnotation={onOpenAnnotation}
          />
        </PopoverContent>
      </Popover>
    ) : resourceButton
  ) : null

  function discardAttachments(items: ComposerAttachment[]) {
    for (const item of items) {
      URL.revokeObjectURL(item.previewUrl)
      if (item.status === 'uploading') {
        cancelledUploadIdsRef.current.add(item.clientId)
      } else if (item.attachment) {
        void deleteAttachment(item.attachment.id).catch(() => undefined)
      }
    }
  }

  useEffect(() => {
    submissionRef.current = null
    setSending(false)
    followLatest()
    setComposer('')
    // Reset prompt consumption with the draft, including StrictMode effect replay.
    appliedPrompt.current = null
    setComposerRefs([])
    const abandonedAttachments = composerAttachmentsRef.current
    composerAttachmentsRef.current = []
    discardAttachments(abandonedAttachments)
    setComposerAttachments([])
    setMention(null)
    dismissedMentionStartRef.current = null
    setDragOverPanel(false)
    setRenameOpen(false)
    setRenameValue('')
  }, [conversation.id, followLatest])

  useEffect(
    () => () => {
      submissionRef.current = null
      discardAttachments(composerAttachmentsRef.current)
    },
    [],
  )

  function openRename() {
    setRenameValue(conversation.title?.trim() ?? '')
    setRenameOpen(true)
  }

  async function submitRename(event?: FormEvent) {
    event?.preventDefault()
    const title = renameValue.trim()
    if (!title || !onRename || renameBusy) return
    setRenameBusy(true)
    try {
      await onRename(title)
      setRenameOpen(false)
    } catch {
      // 上层负责展示 API 错误；保留输入方便重试。
    } finally {
      setRenameBusy(false)
    }
  }

  function updateMention(value: string, caret: number) {
    const candidate = mentionAtCaret(value, caret)
    const dismissedStart = dismissedMentionStartRef.current
    if (dismissedStart == null) {
      setMention(candidate)
      return
    }

    // 仍在 Escape 取消的同一个 @ token 内：保持菜单关闭，允许继续打字。
    if (value[dismissedStart] === '@' && candidate?.start === dismissedStart) {
      setMention(null)
      return
    }

    // @ 被删掉、光标离开该 token，或开始了另一个 @：解除抑制。
    dismissedMentionStartRef.current = null
    setMention(candidate)
  }

  const fillQuickStartPrompt = useCallback((prompt: string) => {
    setComposer(prompt)
    setMention(null)
    dismissedMentionStartRef.current = null
    requestAnimationFrame(() => {
      editorRef.current?.focus({ preventScroll: true })
      editorRef.current?.setCaret(prompt.length)
    })
  }, [])

  useEffect(() => {
    if (!isNewConversation || !isEmpty || !requestedShortcutLabel) return
    const shortcut = quickStartActions.find((item) => item.label === requestedShortcutLabel)
    if (!shortcut) return
    fillQuickStartPrompt(shortcut.prompt)
    onShortcutApplied?.()
  }, [isNewConversation, isEmpty, requestedShortcutLabel, quickStartActions, fillQuickStartPrompt, onShortcutApplied])

  useEffect(() => {
    if (!isNewConversation || !isEmpty || !requestedPrompt || appliedPrompt.current === requestedPrompt) return
    const previousPrompt = appliedPrompt.current?.text
    appliedPrompt.current = requestedPrompt
    setComposer((previous) => withRequestedPrompt(previous, requestedPrompt.text, previousPrompt))
    setMention(null)
    requestAnimationFrame(() => editorRef.current?.focus({ preventScroll: true }))
    onPromptApplied?.()
  }, [isNewConversation, isEmpty, requestedPrompt, onPromptApplied])

  function addImages(files: FileList | readonly File[] | null) {
    if (!files || !attachmentActorId || submissionRef.current) return
    for (const sourceFile of Array.from(files)) {
      const clientId = globalThis.crypto?.randomUUID?.() ??
        `upload-${Date.now()}-${Math.random().toString(36).slice(2)}`
      const item: ComposerAttachment = {
        clientId,
        file: sourceFile,
        previewUrl: isSvgImage(sourceFile) ? '' : URL.createObjectURL(sourceFile),
        status: 'uploading',
      }
      setComposerAttachments((previous) => {
        const next = [...previous, item]
        composerAttachmentsRef.current = next
        return next
      })
      void prepareImageUpload(sourceFile)
        .then((file) => {
          if (cancelledUploadIdsRef.current.delete(clientId)) return null
          const previewUrl = item.previewUrl || URL.createObjectURL(file)
          setComposerAttachments((previous) => {
            const next = previous.map((current): ComposerAttachment =>
              current.clientId === clientId
                ? { ...current, file, previewUrl }
                : current,
            )
            composerAttachmentsRef.current = next
            return next
          })
          return uploadAttachment(attachmentActorId, file)
        })
        .then((response) => {
          if (!response) return
          const { data } = response
          if (cancelledUploadIdsRef.current.delete(clientId)) {
            void deleteAttachment(data.id).catch(() => undefined)
            return
          }
          setComposerAttachments((previous) => {
            const next = previous.map((current): ComposerAttachment =>
              current.clientId === clientId
                ? { ...current, status: 'ready', attachment: data }
                : current,
            )
            composerAttachmentsRef.current = next
            return next
          })
        })
        .catch(() => {
          if (cancelledUploadIdsRef.current.delete(clientId)) return
          setComposerAttachments((previous) => {
            const next = previous.map((current): ComposerAttachment =>
              current.clientId === clientId
                ? { ...current, status: 'error' }
                : current,
            )
            composerAttachmentsRef.current = next
            return next
          })
        })
    }
    if (attachmentInputRef.current) attachmentInputRef.current.value = ''
  }

  function removeImage(clientId: string) {
    const item = composerAttachmentsRef.current.find(
      (current) => current.clientId === clientId,
    )
    if (!item) return
    URL.revokeObjectURL(item.previewUrl)
    if (item.status === 'uploading') {
      cancelledUploadIdsRef.current.add(clientId)
    } else if (item.attachment) {
      void deleteAttachment(item.attachment.id).catch(() => undefined)
    }
    const remaining = composerAttachmentsRef.current.filter(
      (current) => current.clientId !== clientId,
    )
    composerAttachmentsRef.current = remaining
    setComposerAttachments(remaining)
  }

  async function submit() {
    const body = composer.trim()
    const attachmentBlocked = composerAttachments.some(
      (item) => item.status !== 'ready',
    )
    if (
      !body ||
      submissionRef.current ||
      connecting ||
      attachmentBlocked ||
      documentLinks.resolving ||
      !assistantSelectionReady
    ) return
    const compacted = compactInlineRefs(body, composerRefs)
    const attachmentRefs: MessageRefInput[] = composerAttachments.flatMap((item) =>
      item.attachment ? [{ type: 'attachment', id: item.attachment.id }] : [],
    )
    const submission = {}
    const sentAttachments = composerAttachmentsRef.current
    submissionRef.current = submission
    followLatest()
    setSending(true)
    // 输入立即移到消息区；上传资源暂由本次发送持有，失败后可完整恢复。
    setComposer('')
    setComposerRefs([])
    composerAttachmentsRef.current = []
    setComposerAttachments([])
    setMention(null)
    dismissedMentionStartRef.current = null
    try {
      await onSend(
        compacted.content,
        [...compacted.refs.map((item) => item.ref), ...attachmentRefs],
        usesChatModel ? aiSelection ?? null : null,
      )
      for (const item of sentAttachments) URL.revokeObjectURL(item.previewUrl)
    } catch {
      // 切换话题/卸载后，不把旧消息恢复到另一个话题的输入框。
      if (submissionRef.current === submission) {
        setComposer(composer)
        setComposerRefs(composerRefs)
        composerAttachmentsRef.current = sentAttachments
        setComposerAttachments(sentAttachments)
      } else {
        discardAttachments(sentAttachments)
      }
    } finally {
      if (submissionRef.current === submission) {
        submissionRef.current = null
        setSending(false)
      }
    }
  }

  return (
    <div
      className={cn(
        'relative flex min-h-0 flex-1 flex-col transition-colors',
        dragOverPanel && 'bg-primary-soft/20 ring-2 ring-inset ring-primary/45',
      )}
      onDragEnter={(event) => {
        if (composerReadOnly || !hasAnnotationDrag(event.dataTransfer)) return
        event.preventDefault()
        setDragOverPanel(true)
      }}
      onDragOver={(event) => {
        if (composerReadOnly || !hasAnnotationDrag(event.dataTransfer)) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'copy'
        setDragOverPanel(true)
      }}
      onDragLeave={(event) => {
        const next = event.relatedTarget
        if (next instanceof Node && event.currentTarget.contains(next)) return
        setDragOverPanel(false)
      }}
      onDrop={(event) => {
        if (composerReadOnly || submissionRef.current) {
          event.preventDefault()
          setDragOverPanel(false)
          return
        }
        const items = readAnnotationDrag(event.dataTransfer)
        if (items.length === 0) return
        event.preventDefault()
        setDragOverPanel(false)
        const additions: ComposerResourceRef[] = items.map((item) => ({
          key: `annotation:${item.document_id}:${item.id}`,
          type: 'annotation',
          id: item.id,
          title: item.preview?.trim() || item.id,
          ref: {
            type: 'annotation',
            id: item.id,
            document_id: item.document_id,
          },
        }))
        const nextRefs = [...composerRefs]
        const markers: string[] = []
        for (const addition of additions) {
          let index = nextRefs.findIndex((item) => item.key === addition.key)
          if (index < 0) {
            index = nextRefs.length
            nextRefs.push(addition)
          }
          markers.push(inlineRefToken(index, addition.type))
        }
        const caret = editorRef.current?.getCaret() ?? composer.length
        const separator = caret > 0 && !/\s$/.test(composer.slice(0, caret)) ? ' ' : ''
        const inserted = `${separator}${markers.join(' ')}`
        setComposer(`${composer.slice(0, caret)}${inserted}${composer.slice(caret)}`)
        setComposerRefs(nextRefs)
        requestAnimationFrame(() => {
          const nextCaret = caret + inserted.length
          editorRef.current?.focus({ preventScroll: true })
          editorRef.current?.setCaret(nextCaret)
        })
      }}
    >
      {dragOverPanel ? (
        <div className="pointer-events-none absolute inset-2 z-30 flex items-center justify-center rounded-xl border-2 border-dashed border-primary/60 bg-card/85 text-[0.85rem] font-semibold text-primary shadow-card backdrop-blur-sm">
          {t('conv.dropRef')}
        </div>
      ) : null}
      <header
        className={cn(
          'conv-detail-header flex shrink-0 flex-col justify-center gap-1 border-b border-border bg-background',
          backToAnnotation
            ? 'min-h-12 px-1.5 py-1.5'
            : showBackAction
              ? 'h-12 px-1.5'
              : 'h-12 px-3.5',
        )}
      >
        {backToAnnotation ? (
          <button
            type="button"
            onClick={onBack}
            className="flex w-fit max-w-full cursor-pointer items-center gap-0.5 rounded-md px-1.5 py-1 text-[0.82rem] font-medium text-primary transition-colors hover:bg-primary-soft"
          >
            <ChevronLeft className="size-3.5 shrink-0" />
            <span className="truncate">{backLabel}</span>
          </button>
        ) : (
          <div className="flex items-center gap-1">
            {showBackAction ? (
              <Button
                size="icon"
                variant="ghost"
                onClick={onBack}
                aria-label={backLabel}
                title={backLabel}
              >
                <ChevronLeft className="size-4" />
              </Button>
            ) : null}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <StatusIcon status={activityStatus} />
                <h2
                  className={cn(
                    'min-w-0 flex-1 truncate text-[0.95rem] font-semibold text-heading',
                    onRename && 'cursor-text',
                  )}
                  onDoubleClick={onRename ? openRename : undefined}
                  title={onRename ? t('conv.rename') : undefined}
                >
                  {conversationTitle(conversation, t('conv.untitled'))}
                </h2>
              </div>
            </div>
            {resourceMenu}
            {headerSlot}
            {panelToggle}
          </div>
        )}
        {backToAnnotation ? (
          <div className="flex min-w-0 items-center gap-1.5 px-1.5 pb-0.5">
            <StatusIcon status={activityStatus} />
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-center gap-1.5">
                <h2
                  className={cn(
                    'min-w-0 flex-1 truncate text-[0.95rem] font-semibold text-heading',
                    onRename && 'cursor-text',
                  )}
                  onDoubleClick={onRename ? openRename : undefined}
                  title={onRename ? t('conv.rename') : undefined}
                >
                  {conversationTitle(conversation, t('conv.untitled'))}
                </h2>
              </div>
            </div>
            {resourceMenu}
            {panelToggle}
          </div>
        ) : null}
      </header>

      {/* messages */}
      <div className="relative min-h-0 flex-1">
        <div
          ref={scrollRef}
          className="h-full overflow-y-auto px-3 py-3"
          onScroll={onScroll}
          onWheel={onWheel}
        >
          <div ref={contentRef}>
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

            {isEmpty && isNewConversation &&
            ((showTopicRefs && hasTopicRefs) || quickStartActions.length > 0) ? (
              <section className="overflow-hidden rounded-[4px] border border-border bg-card">
                {showTopicRefs && hasTopicRefs ? (
                  <div className="p-1">
                    <TopicResourceList
                      compact
                      items={resources}
                      onOpenAnnotation={onOpenAnnotation}
                    />
                  </div>
                ) : null}
                {quickStartActions.length > 0 ? (
                  <div
                    className={cn(
                      'bg-muted/30 px-2.5 py-2.5',
                      showTopicRefs && hasTopicRefs && 'border-t border-border',
                    )}
                  >
                    <h3 className="text-[0.82rem] font-semibold text-heading">
                      {t('conv.quickStart.title')}
                    </h3>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {quickStartActions.map(({ id, label, prompt, icon }) => (
                      <button
                        key={id}
                        type="button"
                        className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md border border-border bg-card px-2 text-[0.72rem] font-medium text-heading transition-colors hover:border-primary/35 hover:bg-primary-soft hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                        onClick={() => fillQuickStartPrompt(prompt)}
                      >
                        <PromptShortcutIcon
                          name={icon}
                          className="size-3.5 text-muted-foreground"
                        />
                        {label}
                      </button>
                      ))}
                    </div>
                  </div>
                ) : null}
              </section>
            ) : isEmpty ? (
              <div className="conv-empty-topic rounded-xl border border-dashed border-border bg-muted/30 px-3.5 py-4">
                <MessageSquare aria-hidden className="mx-auto mb-3 hidden size-5 text-primary" />
                <h3 className="font-sans text-[0.9rem] font-semibold text-heading">
                  {t('conv.emptyTopic.title')}
                </h3>
                <p className="mt-1 text-[0.82rem] text-muted-foreground">
                  {t('conv.emptyTopic.descPlain')}
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {displayTurns.map((m) => (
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
        </div>
        <FollowLatestButton
          visible={!isFollowingLatest}
          onClick={followLatest}
        />
      </div>

      {pendingUi.length > 0 ? (
        <UiRequestPanel requests={pendingUi} onAnswer={onAnswerUi} />
      ) : null}

      {/* composer */}
      <div className="conv-composer shrink-0 border-t border-border p-2">
        <div className="relative rounded-[3px] border border-input bg-background focus-within:border-ring focus-within:ring-2 focus-within:ring-ring">
          {composerAttachments.length > 0 ? (
            <div
              className="flex gap-2 overflow-x-auto px-2 pt-2 pb-1"
              aria-label={t('conv.image.pending')}
            >
              {composerAttachments.map((item) => (
                <div key={item.clientId} className="relative shrink-0">
                  <AttachmentPreview
                    src={item.previewUrl}
                    alt={item.file.name}
                  />
                  <button
                    type="button"
                    className="absolute -top-1 -right-1 flex size-5 cursor-pointer items-center justify-center rounded-full border border-border bg-card text-muted-foreground shadow-sm hover:text-destructive"
                    aria-label={t('conv.image.remove')}
                    title={t('conv.image.remove')}
                    onClick={() => removeImage(item.clientId)}
                  >
                    <X className="size-3" />
                  </button>
                  {item.status !== 'ready' ? (
                    <span
                      className={cn(
                        'absolute inset-x-1 bottom-1 rounded px-1 py-0.5 text-center text-[0.62rem] font-medium shadow-sm',
                        item.status === 'error'
                          ? 'bg-destructive-soft text-destructive'
                          : 'bg-card/90 text-muted-foreground',
                      )}
                    >
                      {item.status === 'error'
                        ? t('conv.image.uploadFailed')
                        : t('conv.image.uploading')}
                    </span>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}
          {agentControl ? (
            <ChatAgentControl state={agentControl} disabled={Boolean(connecting || streaming || sending)} />
          ) : usesChatModel && aiModelOptions.length > 0 ? (
            <div className="flex h-9 min-w-0 items-center gap-1 border-b border-border px-1.5">
              <Select
                aria-label={`${t('actors.provider')} / ${t('actors.model')}`}
                value={selectedModelOption?.value ?? ''}
                disabled={Boolean(connecting) || streaming || sending}
                className="w-auto min-w-0 max-w-[72%] border-transparent bg-transparent px-1.5 py-1 text-[0.72rem] font-medium hover:bg-muted data-[state=open]:bg-muted"
                placeholder={`${t('actors.providerPlaceholder')} / ${t('actors.modelPlaceholder')}`}
                options={aiModelOptions.map((item) => ({
                  value: item.value,
                  label: item.label,
                }))}
                onValueChange={(value) => {
                  const choice = aiModelOptions.find((item) => item.value === value)
                  if (!choice) return
                  const next = resolveAiModelSelection(aiModelCatalog, {
                    ...aiSelection,
                    provider: choice.provider,
                    model: choice.model.model,
                  })
                  if (next) onAiSelectionChange?.(next)
                }}
              />
              <Select
                aria-label={t('actors.thinkingLevel')}
                value={aiSelection?.thinking_level ?? ''}
                disabled={Boolean(connecting) || streaming || sending || !selectedModel}
                className="ml-auto w-auto min-w-0 border-transparent bg-transparent px-1.5 py-1 text-[0.72rem] hover:bg-muted data-[state=open]:bg-muted"
                placeholder={t('actors.thinkingLevelPlaceholder')}
                options={thinkingLevels.map((level) => ({ value: level, label: level }))}
                onValueChange={(thinking_level) => {
                  if (!aiSelection || !thinking_level) return
                  onAiSelectionChange?.({ ...aiSelection, thinking_level })
                }}
              />
            </div>
          ) : null}
          <div
            className="relative px-2 py-2"
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) setMention(null)
            }}
          >
            <input
              ref={attachmentInputRef}
              type="file"
              accept="image/png,image/jpeg,image/gif,image/webp,image/svg+xml,.svg"
              multiple
              disabled={composerReadOnly}
              aria-label={t('conv.image.upload')}
              className="sr-only"
              onChange={(event) => addImages(event.target.files)}
            />
            <ResourceMentionMenu
              ref={mentionMenuRef}
              open={mention !== null}
              query={mention?.query ?? ''}
              context={mentionContext}
              onNavigate={() => {
                if (!mention) return
                const focusEditor = editorRef.current?.isFocused()
                const caret = mention.start + 1
                setComposer(`${composer.slice(0, caret)}${composer.slice(mention.end)}`)
                setMention({ start: mention.start, end: caret, query: '' })
                requestAnimationFrame(() => {
                  if (!focusEditor) return
                  editorRef.current?.focus()
                  editorRef.current?.setCaret(caret)
                })
              }}
              onClose={() => {
                dismissedMentionStartRef.current = mention?.start ?? null
                setMention(null)
                requestAnimationFrame(() => editorRef.current?.focus({ preventScroll: true }))
              }}
              onSelect={(resource) => {
                const current = mention
                if (!current) return
                let refIndex = composerRefs.findIndex((item) => item.key === resource.key)
                const nextRefs = [...composerRefs]
                if (refIndex < 0) {
                  refIndex = nextRefs.length
                  nextRefs.push(resource)
                }
                const inserted = insertInlineRef(
                  composer,
                  current.start,
                  current.end,
                  refIndex,
                  resource.type,
                )
                setComposer(inserted.content)
                setComposerRefs(nextRefs)
                setMention(null)
                dismissedMentionStartRef.current = null
                requestAnimationFrame(() => {
                  editorRef.current?.focus()
                  editorRef.current?.setCaret(inserted.caret)
                })
              }}
            />
            <InlineReferenceEditor
              ref={editorRef}
              value={composer}
              refs={composerRefs}
              onChange={(value, caret) => {
                setComposer(value)
                updateMention(value, caret)
              }}
              onClick={updateMention}
              onCaretMove={updateMention}
              onRemoveRef={(index) => {
                setComposer(removeInlineRef(composer, index))
                setComposerRefs((previous) =>
                  previous.filter((_, itemIndex) => itemIndex !== index),
                )
                requestAnimationFrame(() => editorRef.current?.focus())
              }}
              onPasteImages={addImages}
              className={cn(
                'pb-10 pr-28',
                composerExpanded
                  ? 'h-[40vh] min-h-40 max-h-[28rem]'
                  : 'min-h-20 max-h-40',
              )}
              placeholder={
                connecting
                  ? t('conv.connecting')
                  : isEmpty
                    ? t('conv.composer.emptyPlaceholder')
                    : t('conv.composer.placeholder')
              }
              disabled={composerReadOnly || Boolean(connecting) || sending}
              onKeyDown={(e) => {
                // Escape 直接在输入框这一层消费。菜单卸载/重渲染不能参与焦点处理，
                // 否则 selection 事件会用仍在文本里的 @ 把菜单再次打开。
                if (e.key === 'Escape' && mention && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  e.stopPropagation()
                  dismissedMentionStartRef.current = mention.start
                  setMention(null)
                  requestAnimationFrame(() => {
                    const editor = editorRef.current
                    const root = document.activeElement
                    if (editor && !(root instanceof HTMLElement && root.isContentEditable)) {
                      editor.focus({ preventScroll: true })
                    }
                  })
                  return
                }

                const mentionHandled =
                  !e.nativeEvent.isComposing &&
                  mentionMenuRef.current?.handleKeyDown(e)
                if (mentionHandled) {
                  e.preventDefault()
                  e.stopPropagation()
                  return
                }
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  void submit()
                }
              }}
            />
            <div className="absolute right-2 bottom-2 flex items-center gap-0.5 rounded-[3px] border border-border bg-card p-0.5">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-7 shrink-0"
                disabled={composerReadOnly || Boolean(connecting) || sending || !attachmentActorId}
                aria-label={t('conv.image.upload')}
                title={attachmentActorId ? t('conv.image.upload') : t('conv.needActors')}
                onClick={() => attachmentInputRef.current?.click()}
              >
                <Paperclip className="size-3.5" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-7 shrink-0"
                aria-label={
                  composerExpanded
                    ? t('conv.composer.collapse')
                    : t('conv.composer.expand')
                }
                aria-pressed={composerExpanded}
                disabled={composerReadOnly}
                title={
                  composerExpanded
                    ? t('conv.composer.collapse')
                    : t('conv.composer.expand')
                }
                onClick={() => setComposerExpanded((current) => !current)}
              >
                {composerExpanded ? (
                  <ChevronsDownUp className="size-3.5" />
                ) : (
                  <ChevronsUpDown className="size-3.5" />
                )}
              </Button>
              <Button
                type="button"
                variant="primary"
                size="icon"
                className="size-7 shrink-0"
                disabled={
                  Boolean(connecting) ||
                  !composer.trim() ||
                  sending ||
                  documentLinks.resolving ||
                  composerAttachments.some((item) => item.status !== 'ready') ||
                  !assistantSelectionReady
                }
                loading={sending}
                aria-label={t('conv.send')}
                title={t('conv.send')}
                onClick={() => void submit()}
              >
                <SendHorizontal className="size-3.5" />
              </Button>
            </div>
          </div>
          {documentLinks.resolving || documentLinks.failed ? (
            <p role="status" className="flex items-center gap-1.5 px-3 pb-2 text-[0.75rem] text-muted-foreground">
              {documentLinks.resolving ? <Loader2 className="size-3 animate-spin" /> : null}
              {t(documentLinks.resolving ? 'conv.link.resolving' : 'conv.link.unavailable')}
            </p>
          ) : null}
        </div>
      </div>

      <Modal
        open={renameOpen}
        title={t('conv.renameTitle')}
        onClose={() => {
          if (!renameBusy) setRenameOpen(false)
        }}
        footer={
          <>
            <Button disabled={renameBusy} onClick={() => setRenameOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              loading={renameBusy}
              disabled={!renameValue.trim()}
              onClick={() => void submitRename()}
            >
              {t('common.save')}
            </Button>
          </>
        }
      >
        <form onSubmit={(event) => void submitRename(event)}>
          <Field label={t('conv.titleLabel')} hint={t('conv.titleHint')}>
            <TextInput
              value={renameValue}
              onChange={(event) => setRenameValue(event.target.value)}
              placeholder={t('conv.titlePlaceholder')}
              maxLength={255}
              autoFocus
            />
          </Field>
        </form>
      </Modal>
    </div>
  )
}

function resourceLabel(type: string, t: ReturnType<typeof useI18n>['t']): string {
  if (type === 'document') return t('conv.ref.document')
  if (type === 'annotation') return t('conv.ref.annotation')
  if (type === 'project') return t('conv.ref.project')
  if (type === 'requirement') return t('conv.ref.requirement')
  if (type === 'attachment') return t('conv.ref.attachment')
  if (type === 'proposal') return t('conv.ref.proposal')
  return t('conv.ref.resource')
}

function ResourceIcon({ type }: { type: string }) {
  if (type === 'document') return <FileText className="size-3.5" />
  if (type === 'annotation') return <MessageSquare className="size-3.5" />
  if (type === 'project') return <Folder className="size-3.5" />
  if (type === 'attachment') return <Paperclip className="size-3.5" />
  if (type === 'proposal') return <ClipboardCheck className="size-3.5" />
  return <Link2 className="size-3.5" />
}

function resourceStatusLabel(
  status: NonNullable<TopicResourceRef['status']>,
  t: ReturnType<typeof useI18n>['t'],
): string {
  return t(`conv.refStatus.${status}`)
}

function TopicResourceList({
  items,
  onOpenAnnotation,
  compact = false,
}: {
  items: TopicResourceRef[]
  onOpenAnnotation?: (annotationId: string) => void
  compact?: boolean
}) {
  const { t } = useI18n()
  return (
    <ul
      className={cn(
        'flex flex-col overflow-y-auto',
        compact ? 'max-h-48 gap-0.5' : 'max-h-36 gap-1',
      )}
      aria-label={t('conv.resources')}
    >
      {items.map((item) => {
        const confirmed = item.confirmed === true
        const interactive = Boolean(
          item.href || (item.type === 'annotation' && onOpenAnnotation),
        )
        const tooltip = [resourceLabel(item.type, t), item.title, item.subtitle]
          .filter(Boolean)
          .join(' · ')
        const content = (
          <>
            <span className="shrink-0 text-muted-foreground">
              <ResourceIcon type={item.type} />
            </span>
            {compact ? (
              <span className="min-w-0 flex-1 truncate text-[0.75rem] font-medium text-heading">
                {item.title}
              </span>
            ) : (
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[0.8rem] font-medium text-heading">
                  {item.title}
                </span>
                <span className="block truncate text-[0.68rem] text-muted-foreground">
                  {resourceLabel(item.type, t)}
                  {item.subtitle ? ` · ${item.subtitle}` : ''}
                </span>
              </span>
            )}
            {confirmed ? (
              <span
                className={cn(
                  'shrink-0 text-muted-foreground',
                  compact ? 'rounded-full bg-muted px-1.5 py-0.5 text-[0.62rem]' : 'text-[0.68rem]',
                )}
              >
                {t('conv.ref.confirmed')}
              </span>
            ) : null}
            {item.status ? (
              <span
                className={cn(
                  'shrink-0 rounded-full px-1.5 py-0.5 font-medium',
                  compact ? 'text-[0.62rem]' : 'text-[0.66rem]',
                  item.status === 'decision_pending' && 'bg-warning-soft text-warning',
                  item.status === 'ready' && 'bg-primary-soft text-primary',
                  item.status === 'accepted' && 'bg-success-soft text-success',
                  item.status === 'rejected' && 'bg-muted text-muted-foreground',
                  item.status === 'superseded' && 'bg-muted text-muted-foreground',
                )}
              >
                {resourceStatusLabel(item.status, t)}
              </span>
            ) : null}
            {interactive ? (
              <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
            ) : null}
          </>
        )
        const className = cn(
          'flex w-full items-center text-left',
          compact
            ? 'min-h-7 gap-1.5 rounded-md border border-transparent bg-transparent px-1.5 py-1'
            : 'gap-2 rounded-lg border border-border bg-muted/40 px-2.5 py-1.5',
          interactive &&
            (compact
              ? 'transition-colors hover:bg-muted'
              : 'transition-colors hover:border-input hover:bg-muted'),
        )

        return (
          <li key={`${item.type}:${item.id}`}>
            {item.type === 'annotation' && onOpenAnnotation ? (
              <button
                type="button"
                title={tooltip}
                onClick={() => onOpenAnnotation(item.id)}
                className={cn(className, 'cursor-pointer')}
              >
                {content}
              </button>
            ) : item.href ? (
              <Link
                to={item.href}
                title={tooltip}
                className={cn(className, 'no-underline hover:no-underline')}
              >
                {content}
              </Link>
            ) : (
              <div className={className} title={tooltip}>{content}</div>
            )}
          </li>
        )
      })}
    </ul>
  )
}

function MessageAttachments({ refs }: { refs: ConversationTurn['refs'] }) {
  const ids = attachmentIdsFromRefs(refs ?? [])
  if (ids.length === 0) return null
  return (
    <div className="mb-2 flex max-w-full flex-wrap gap-2">
      {ids.map((id) => (
        <AttachmentPreview key={id} attachmentId={id} className="size-24" />
      ))}
    </div>
  )
}

function refPlaceholderTitle(
  ref: NonNullable<ConversationTurn['refs']>[number],
  fallback: string,
) {
  const payload = ref.payload
  const explicit = [payload?.title, payload?.name, payload?.filename].find(
    (value): value is string => typeof value === 'string' && value.trim().length > 0,
  )
  return explicit ?? fallback
}

/** 把 [type](reference#N) 渲染成消息内可见的原子占位，而不是暴露协议文本。 */
function MessageBodyWithReferences({
  body,
  refs = [],
}: {
  body: string
  refs?: NonNullable<ConversationTurn['refs']>
}) {
  const { t } = useI18n()
  const segments = parseInlineRefs(body)
  return (
    <p className="whitespace-pre-wrap">
      {segments.map((segment, index) => {
        if (segment.type === 'text') return <WorksetReferenceText key={index} text={segment.content} />
        const ref =
          refs.find((item) => item.position === segment.index) ?? refs[segment.index]
        if (!ref) return segment.token
        const type = ref.ref_type || segment.label
        const fallback = resourceLabel(type, t)
        return (
          <span
            key={`${segment.index}:${index}`}
            title={refPlaceholderTitle(ref, fallback)}
            className="mx-0.5 inline-flex max-w-52 items-center gap-1 rounded-md border border-border bg-background/70 px-1.5 py-0.5 align-baseline text-[0.78rem] font-medium leading-tight text-heading"
          >
            <Link2 className="size-3 shrink-0" />
            <span className="truncate">{refPlaceholderTitle(ref, fallback)}</span>
          </span>
        )
      })}
    </p>
  )
}

const MessageBubble = memo(function MessageBubble({
  msg,
  locale,
}: {
  msg: ConversationTurn
  locale: string
}) {
  const { t } = useI18n()
  const refCount = msg.refs?.length ?? 0

  if (msg.role === 'user') {
    return (
      <div className="flex justify-end gap-2">
        <div className="max-w-[92%] rounded-2xl rounded-br-md border border-border bg-muted px-3.5 py-2.5 text-[0.9rem] leading-relaxed text-card-foreground shadow-sm">
          {refCount > 0 ? (
            <div className="mb-1.5">
              <span className="rounded-md border border-border bg-background/70 px-1.5 py-0.5 text-[0.72rem] font-medium text-muted-foreground">
                {t('conv.refs', { n: refCount })}
              </span>
            </div>
          ) : null}
          <MessageAttachments refs={msg.refs} />
          <MessageBodyWithReferences body={msg.body} refs={msg.refs} />
          <div className="mt-1 text-right text-[0.68rem] text-muted-foreground">
            {formatDateTime(msg.inserted_at, locale)}
          </div>
        </div>
        <span className="mt-1 flex size-7 shrink-0 items-center justify-center rounded-full border border-border bg-muted-foreground text-background">
          <User className="size-3.5" />
        </span>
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
          {msg.model ? (
            <div className="mb-1.5 text-[0.7rem] font-medium text-muted-foreground">
              {msg.provider ? `${msg.provider} / ` : ''}{msg.model}
              {msg.thinking_level ? ` · ${msg.thinking_level}` : ''}
            </div>
          ) : null}
          {msg.thinking ? (
            <ThinkingBlock text={msg.thinking} streaming={Boolean(msg.streaming)} />
          ) : null}
          <MessageAttachments refs={msg.refs} />
          {msg.body ? (
            <div className="min-w-0 overflow-hidden [&_h1]:text-[1.25rem] [&_h2]:text-[1.12rem] [&_h3]:text-base [&_h4]:text-[0.95rem] [&_h5]:text-[0.9rem] [&_h6]:text-[0.85rem] [&_p]:my-1.5">
              <ReferenceResolutionProvider sources={[{ content: msg.body }]}>
                <BlockView block={{ content: msg.body }} />
              </ReferenceResolutionProvider>
            </div>
          ) : null}
          {msg.streaming ? (
            <span className="mt-1 inline-flex items-center gap-1 text-[0.75rem] text-primary">
              <Loader2 className="size-3 animate-spin" />
              {t('conv.streaming')}
            </span>
          ) : null}
          {msg.incomplete ? (
            <div className="mt-2 rounded-lg bg-warning-soft/50 px-2 py-1.5 text-[0.78rem] text-heading">
              <div className="flex items-center gap-2">
                <AlertTriangle className="size-3.5 shrink-0 text-warning" />
                <span>{t('conv.incomplete')}</span>
              </div>
              {msg.errorMessage ? (
                <details className="mt-1.5 border-t border-warning/20 pt-1.5">
                  <summary className="cursor-pointer select-none text-[0.72rem] font-medium text-muted-foreground hover:text-heading">
                    {t('conv.errorDetails')}
                  </summary>
                  <pre className="mt-1.5 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-md bg-background/70 px-2 py-1.5 font-mono text-[0.7rem] leading-relaxed text-card-foreground">
                    {msg.errorMessage}
                  </pre>
                </details>
              ) : null}
            </div>
          ) : null}
          <div className="mt-1 text-[0.68rem] text-muted-foreground">
            {formatDateTime(msg.inserted_at, locale)}
          </div>
        </div>
      </div>
    </div>
  )
})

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

/** 开话题入口（替代原右下角 AI 浮钮）。 */
export function StartTopicFab({
  onStart,
  onDropRefs,
}: {
  onStart: () => void
  onDropRefs?: (refs: DraggedAnnotationRef[]) => void
}) {
  const { t } = useI18n()
  const [dragOver, setDragOver] = useState(false)

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-end p-5">
      <div
        role="region"
        aria-label={t('conv.new')}
        className={cn(
          'pointer-events-auto flex max-w-[min(24rem,calc(100vw-2.5rem))] items-center gap-2 rounded-2xl border bg-card/95 px-3 py-2.5 shadow-card backdrop-blur-md transition-colors',
          dragOver ? 'border-primary bg-primary-soft ring-2 ring-primary/25' : 'border-border',
        )}
        onDragEnter={(event) => {
          if (!onDropRefs || !hasAnnotationDrag(event.dataTransfer)) return
          event.preventDefault()
          setDragOver(true)
        }}
        onDragOver={(event) => {
          if (!onDropRefs || !hasAnnotationDrag(event.dataTransfer)) return
          event.preventDefault()
          event.dataTransfer.dropEffect = 'copy'
          setDragOver(true)
        }}
        onDragLeave={(event) => {
          const next = event.relatedTarget
          if (next instanceof Node && event.currentTarget.contains(next)) return
          setDragOver(false)
        }}
        onDrop={(event) => {
          if (!onDropRefs) return
          const refs = readAnnotationDrag(event.dataTransfer)
          if (refs.length === 0) return
          event.preventDefault()
          setDragOver(false)
          onDropRefs(refs)
        }}
      >
        <span className={cn(
          'min-w-0 flex-1 truncate text-[0.84rem]',
          dragOver ? 'font-medium text-primary' : 'text-muted-foreground',
        )}>
          {dragOver ? t('conv.fab.dropHint') : t('conv.fab.hint')}
        </span>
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
            <StatusIcon status={c.activity ?? c.status} />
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
 * 批注卡右上角：空心=未确认，脉冲=有 hot 话题正在讨论。
 * 不从话题阶段推导“该你处理”。单个关联话题直接打开，多个则展示列表。
 */
export function AnnTopicButton({
  visual,
  conversations,
  onOpen,
}: {
  visual: AnnCollabVisual
  conversations: ConversationListItem[]
  onOpen: (conversationId: string) => void
}) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const sorted = useMemo(() => sortConversations(conversations), [conversations])

  if (visual === 'done') return null

  const displayVisual = visual
  const label = t(`ann.collab.${displayVisual}`)
  const countLabel =
    sorted.length > 1
      ? t('ann.gutter.count', { n: sorted.length })
      : sorted.length === 1
        ? conversationTitle(sorted[0]!, t('conv.untitled'))
        : label

  const trigger = (
    <button
      type="button"
      className={cn(
        'doc-ann-gutter-btn',
        `doc-ann-collab--${displayVisual}`,
      )}
      title={countLabel}
      aria-label={countLabel}
      onClick={(e) => {
        e.stopPropagation()
        if (sorted.length === 1) onOpen(sorted[0]!.id)
      }}
      onMouseDown={(e) => e.preventDefault()}
    >
      <Circle
        className="doc-ann-collab__icon"
        fill={displayVisual === 'discussing' ? 'currentColor' : 'none'}
        aria-hidden
      />
      {sorted.length > 1 ? (
        <span className="doc-ann-gutter-btn__n">
          {sorted.length > 9 ? '9+' : sorted.length}
        </span>
      ) : null}
    </button>
  )

  if (sorted.length === 1) return trigger

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent
        side="left"
        align="start"
        sideOffset={6}
        className="w-64 p-2"
        onOpenAutoFocus={(e) => e.preventDefault()}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-1.5 pb-1.5 text-[0.72rem] font-semibold tracking-wide text-muted-foreground uppercase">
          {sorted.length > 0
            ? t('conv.linkedCount', { n: sorted.length })
            : t('conv.linked')}
        </div>
        {sorted.length === 0 ? (
          <p className="px-1.5 py-2 text-[0.82rem] leading-snug text-muted-foreground">
            {t('ann.gutter.empty')}
          </p>
        ) : (
          <ul className="flex max-h-64 flex-col gap-0.5 overflow-y-auto">
            {sorted.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  className="flex w-full cursor-pointer items-start gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-muted"
                  onClick={() => {
                    setOpen(false)
                    onOpen(c.id)
                  }}
                >
                  <StatusIcon status={c.activity ?? c.status} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[0.84rem] font-medium leading-snug text-heading">
                      {conversationTitle(c, t('conv.untitled'))}
                    </span>
                    <span className="mt-0.5 flex items-center gap-1 text-[0.7rem] text-muted-foreground">
                      <span>{t(`conv.status.${conversationDisplayStatus(c.activity ?? c.status)}`)}</span>
                    </span>
                  </span>
                  <ChevronRight className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  )
}

/** @deprecated 使用 AnnTopicButton */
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
      <Circle
        className="doc-ann-collab__icon"
        fill={visual === 'discussing' ? 'currentColor' : 'none'}
        aria-hidden
      />
    </span>
  )
}
