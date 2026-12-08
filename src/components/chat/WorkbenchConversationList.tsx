import { Plus, RefreshCw } from 'lucide-react'
import { ConversationStatusIcon } from '@/components/docs/ConversationPanel'
import { useI18n } from '@/i18n/context'
import { compareChatTimestamps } from '@/lib/chatThread'
import { conversationTitle } from '@/lib/conversations'
import { formatDateTime, formatRelativeTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { ConversationListItem } from '@/types/conversations'
import type { ReactNode } from 'react'

function knownUpdateTime(item: ConversationListItem) {
  if (Number.isFinite(Date.parse(item.updated_at))) return item.updated_at
  return Number.isFinite(Date.parse(item.inserted_at)) ? item.inserted_at : ''
}

const row = 'relative flex w-full min-w-0 cursor-pointer items-center gap-2.5 px-3.5 text-left hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-65'
const current = 'bg-primary-soft text-primary before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:bg-primary hover:bg-primary-soft'

export function WorkbenchConversationList({
  items, activeId, draftActive, busy, feedback, onNew, onOpen, onRefresh, renderRowAction,
}: {
  items: ConversationListItem[]
  activeId: string | null
  draftActive: boolean
  busy: boolean
  feedback: ReactNode
  onNew: () => void
  onOpen: (id: string) => void
  renderRowAction: (item: ConversationListItem) => ReactNode
  onRefresh: () => void
}) {
  const { t, locale } = useI18n()
  // Sorting only uses timestamps; selecting a chat never changes its position.
  const ordered = items.map(item => ({ item, updated: knownUpdateTime(item) }))
    .sort((a, b) => compareChatTimestamps(b.updated, a.updated) ?? (Number(Boolean(b.updated)) - Number(Boolean(a.updated))))
  return (
    <div className="conv-workbench-list min-w-0">
      <div className="sticky top-0 z-10 flex border-b border-border bg-card">
        <button type="button" onClick={onNew} disabled={busy} aria-current={draftActive || undefined}
          className={cn(row, 'min-h-[3.25rem] flex-1 font-semibold text-primary', draftActive && current)}>
          <Plus aria-hidden className="size-4 shrink-0" />
          <span className="truncate">{t('conv.new')}</span>
        </button>
        <button type="button" onClick={onRefresh} aria-label={t('chat.refresh')} title={t('chat.refresh')}
          className="workbench-icon h-auto min-w-11 shrink-0 self-stretch">
          <RefreshCw aria-hidden />
        </button>
      </div>
      {feedback}
      {ordered.length > 0 && (
        <ul aria-label={t('conv.tab')}>
          {ordered.map(({ item, updated }) => {
            const selected = item.id === activeId
            const title = conversationTitle(item, t('conv.untitled'))
            return (
              <li key={item.id} className="flex items-stretch">
                <button type="button" onClick={() => onOpen(item.id)} disabled={busy}
                  aria-current={selected || undefined} title={title}
                  className={cn(row, 'min-h-14 flex-1 py-2 text-heading', selected && current)}>
                  <ConversationStatusIcon status={item.status} active={selected} />
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{title}</span>
                    <time className="mt-0.5 block truncate text-[11px] text-muted-foreground"
                      dateTime={updated || undefined} title={formatDateTime(updated, locale)}>
                      {formatRelativeTime(updated, locale)}
                    </time>
                  </span>
                </button>
                {renderRowAction(item)}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
