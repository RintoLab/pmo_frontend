import { Bot, ChevronDown } from 'lucide-react'
import { useId } from 'react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useI18n } from '@/i18n/context'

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
      error?: boolean | string | null
      onRetry?: () => void
    }
  | {
      kind: 'session'
      agent: ChatAgentLabel | null
      readOnly?: boolean
    }

function activeAgents(agents: readonly ChatAgentLabel[]) {
  return agents.filter((agent) => !agent.archived_at)
}

export function chatAgentCanSend(state: ChatAgentControlState): boolean {
  return state.kind === 'session'
    ? !state.readOnly
    : !state.loading && !state.error && state.agents.some(
        (agent) => agent.id === state.selectedId && !agent.archived_at,
      )
}

export function ChatAgentControl({ state, disabled }: {
  state: ChatAgentControlState
  disabled?: boolean
}) {
  const { t } = useI18n()
  const descriptionId = useId()
  const rowClass = 'flex min-w-0 items-start gap-2 border-b border-border px-2.5 py-2'

  if (state.kind === 'session') {
    return (
      <div className={rowClass}>
        <Bot aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="min-w-0 text-xs font-medium break-words text-heading">
              {state.agent?.name ?? t('chat.agent.unavailable')}
            </span>
            {state.readOnly ? (
              <span className="text-xs text-muted-foreground">{t('chat.agent.readOnly')}</span>
            ) : null}
          </div>
          <AgentDescription description={state.agent?.description} />
        </div>
      </div>
    )
  }

  const choices = activeAgents(state.agents)
  const selected = choices.find((agent) => agent.id === state.selectedId)
  const loading = Boolean(state.loading)
  if (loading || state.error || choices.length === 0) {
    return (
      <div className={rowClass}>
        <Bot aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <p role={!loading && state.error ? 'alert' : 'status'} className="text-xs leading-snug break-words text-muted-foreground">
            {loading ? t('chat.agent.loading') : state.error
              ? typeof state.error === 'string' ? state.error : t('chat.agent.loadFailed')
              : t('chat.agent.empty')}
          </p>
          {!loading && state.error && state.onRetry ? (
            <Button size="sm" variant="ghost" className="-ml-1.5 mt-1 h-6 px-1.5 text-xs" onClick={state.onRetry}>
              {t('common.retry')}
            </Button>
          ) : null}
        </div>
      </div>
    )
  }

  return (
    <div className={rowClass}>
      <div className="min-w-0 flex-1">
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button
              size="sm"
              variant="ghost"
              disabled={disabled}
              aria-label={selected ? `${t('chat.agent.label')}: ${selected.name}` : t('chat.agent.choose')}
              aria-describedby={selected?.description?.trim() ? descriptionId : undefined}
              className="-ml-1.5 h-7 max-w-[calc(100%+0.375rem)] justify-start px-1.5 text-xs"
            >
              <Bot aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              <span className="truncate">{selected?.name ?? t('chat.agent.choose')}</span>
              <ChevronDown aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start" className="w-80 max-w-[calc(100vw-1.5rem)]">
            <DropdownMenuRadioGroup
              value={selected?.id ?? ''}
              onValueChange={(value) => { if (!disabled) state.onSelect(value) }}
            >
              {choices.map((agent) => (
                <DropdownMenuRadioItem key={agent.id} value={agent.id} textValue={agent.name} className="items-start py-2">
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium break-words">{agent.name}</span>
                    <AgentDescription description={agent.description} />
                  </span>
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <AgentDescription id={descriptionId} description={selected?.description} />
      </div>
    </div>
  )
}

function AgentDescription({ id, description }: { id?: string; description?: string | null }) {
  return description?.trim() ? (
    <span id={id} className="mt-0.5 block text-xs leading-snug break-words whitespace-pre-line text-muted-foreground">
      {description.trim()}
    </span>
  ) : null
}
