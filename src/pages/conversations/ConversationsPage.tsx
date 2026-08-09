import { ConversationChatPanel } from '@/components/chat/ConversationChatPanel'

/** 持久化 Conversation 的集中入口；与全局浮窗使用同一套数据和交互。 */
export function ConversationsPage() {
  return (
    <div className="mx-auto h-[min(760px,calc(100svh-8.5rem))] w-full max-w-2xl">
      <ConversationChatPanel />
    </div>
  )
}
