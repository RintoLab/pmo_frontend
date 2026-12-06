import { ConversationChatPanel } from '@/components/chat/ConversationChatPanel'
import { useT } from '@/i18n/context'

/** Multica Chat 的完整页面，与全局浮窗共用对话数据来源。 */
export function ConversationsPage() {
  const t = useT()
  return (
    <>
      <h1 className="sr-only">{t('conv.tab')}</h1>
      <ConversationChatPanel layout="workbench" />
    </>
  )
}
