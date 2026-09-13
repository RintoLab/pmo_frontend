import { messageRefsFromInputs } from '@/lib/conversations'
import type { ConversationTurn, MessageRefInput } from '@/types/conversations'

/** 显示消息后再创建/连接/发送；失败只撤回本次预显示，输入由调用方保留。 */
export async function optimisticConversationSend(
  message: { body: string; refs?: MessageRefInput[] },
  setTurns: (update: (previous: ConversationTurn[]) => ConversationTurn[]) => void,
  send: (localId: string) => Promise<void>,
): Promise<void> {
  const localId = `local-${crypto.randomUUID()}`
  setTurns((previous) => [
    ...previous,
    {
      id: localId,
      role: 'user',
      body: message.body,
      refs: message.refs?.length ? messageRefsFromInputs(message.refs) : undefined,
      inserted_at: new Date().toISOString(),
    },
  ])
  try {
    await send(localId)
  } catch (error) {
    setTurns((previous) => previous.filter((turn) => turn.id !== localId))
    throw error
  }
}
