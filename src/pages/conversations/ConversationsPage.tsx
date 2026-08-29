import { ConversationChatPanel } from '@/components/chat/ConversationChatPanel'
import { useT } from '@/i18n/context'

/** 持久化 Conversation 的集中入口；与全局浮窗使用同一套数据和交互。 */
export function ConversationsPage() {
  const t = useT()
  return (
    <div className="flex min-h-0 min-w-0 flex-1 p-4 sm:p-5 lg:p-7">
      <h1 className="sr-only">{t('conv.tab')}</h1>
      <div className="mx-auto flex min-h-0 min-w-0 w-full max-w-6xl">
        <ConversationChatPanel
          className="shadow-card"
          mentionContext={{ kind: 'global' }}
          deferCreationUntilFirstMessage
          splitLayout
        />
      </div>
    </div>
  )
}
