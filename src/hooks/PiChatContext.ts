import { createContext, useContext } from 'react'
import type { StoredPiSession } from '@/lib/piSessionRegistry'
import type {
  ChatItem,
  PiAnswerPayload,
  PiConnectionStatus,
  PiUiRequest,
} from '@/types/piSession'

export type PiChatContextValue = {
  sessions: StoredPiSession[]
  activeSessionId: string | null
  activeSession: StoredPiSession | null
  status: PiConnectionStatus
  errorReason: string | null
  exitStatus: unknown
  items: ChatItem[]
  pendingUi: PiUiRequest[]
  busy: boolean
  /** 快速聊天面板是否展开 */
  panelOpen: boolean
  setPanelOpen: (open: boolean) => void
  sendPrompt: (message: string) => Promise<{ ok: true } | { ok: false; reason: string }>
  answer: (payload: PiAnswerPayload) => Promise<{ ok: true } | { ok: false; reason: string }>
  /** 新建会话并切换过去（不 close 旧会话） */
  createSession: (opts?: { openPanel?: boolean }) => Promise<void>
  /** 切换到已有会话 */
  switchSession: (id: string, opts?: { openPanel?: boolean }) => Promise<void>
  /** close 服务端进程并移出本地列表 */
  deleteSession: (id: string) => Promise<void>
  renameSession: (id: string, title: string) => void
  reconnect: () => Promise<void>
  /** 确保当前 active 已连接（打开气泡时调用） */
  ensureActiveConnected: () => Promise<void>
}

export const PiChatContext = createContext<PiChatContextValue | null>(null)

export function usePiChat(): PiChatContextValue {
  const context = useContext(PiChatContext)
  if (!context) {
    throw new Error('usePiChat 必须在 <PiChatProvider> 内使用')
  }
  return context
}
