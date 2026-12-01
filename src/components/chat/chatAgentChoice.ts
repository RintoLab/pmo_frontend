import type { ChatAgent } from '@/types/chat'

export type ChatAgentControlState =
  | {
      kind: 'draft'
      agents: readonly ChatAgent[]
      selectedId: string | null
      onSelect: (agentId: string) => void
      loading?: boolean
      locked?: boolean
      error?: boolean | string | null
      onRetry?: () => void
    }
  | {
      kind: 'session'
      agent: ChatAgent | null
      readOnly?: boolean
    }

export function chatAgentCanSend(state: ChatAgentControlState): boolean {
  return state.kind === 'session'
    ? !state.readOnly
    : !state.loading && !state.error && !state.locked && state.agents.some(
        (agent) => agent.id === state.selectedId && !agent.archived_at,
      )
}
