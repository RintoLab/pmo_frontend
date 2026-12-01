// Presentation subset of the PMO GET /chat/agents response.
export type ChatAgentLabel = {
  id: string
  name: string
  description?: string | null
  archived_at?: string | null
}

export type ChatAgentControlState =
  | {
      kind: 'draft'
      agents: readonly ChatAgentLabel[]
      selectedId: string | null
      onSelect: (agentId: string) => void
      loading?: boolean
      locked?: boolean
      error?: boolean | string | null
      onRetry?: () => void
    }
  | {
      kind: 'session'
      agent: ChatAgentLabel | null
      readOnly?: boolean
    }

export function chatAgentCanSend(state: ChatAgentControlState): boolean {
  return state.kind === 'session'
    ? !state.readOnly
    : !state.loading && !state.error && !state.locked && state.agents.some(
        (agent) => agent.id === state.selectedId && !agent.archived_at,
      )
}
