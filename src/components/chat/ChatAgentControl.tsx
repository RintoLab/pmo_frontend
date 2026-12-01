import { Bot, ChevronDown } from 'lucide-react'
import { useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useI18n } from '@/i18n/context'
import { cn } from '@/lib/utils'

import { AgentDescription } from './AgentDescription'
import type { ChatAgentControlState } from './chatAgentChoice'

export function ChatAgentControl({ state, disabled }: {
  state: ChatAgentControlState
  disabled?: boolean
}) {
  const { t } = useI18n()
  const descriptionId = useId()
  const [focusedChoice, setFocusedChoice] = useState<string | null>(null)
  const rowClass = 'flex min-w-0 items-start gap-2 border-b border-border px-2.5 py-2'

  if (state.kind === 'session') {
    return (
      <div className={rowClass}>
        <AgentAvatar url={state.agent?.avatar_url} className="size-6" />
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

  const choices = state.agents.filter((agent) => !agent.archived_at)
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
        <DropdownMenu modal={false} onOpenChange={(open) => { if (!open) setFocusedChoice(null) }}>
          <DropdownMenuTrigger asChild>
            <Button
              size="sm"
              variant="ghost"
              disabled={disabled || state.locked}
              aria-label={selected ? `${t('chat.agent.label')}: ${selected.name}` : t('chat.agent.choose')}
              aria-describedby={selected?.description?.trim() ? descriptionId : undefined}
              className="-ml-1.5 h-7 max-w-[calc(100%+0.375rem)] justify-start px-1.5 text-xs"
            >
              <AgentAvatar url={selected?.avatar_url} className="size-5" />
              <span className="truncate">{selected?.name ?? t('chat.agent.choose')}</span>
              <ChevronDown aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start" className="max-h-[var(--radix-dropdown-menu-content-available-height)] w-80 max-w-[calc(100vw-1.5rem)] overflow-y-auto">
            <DropdownMenuRadioGroup
              value={selected?.id ?? ''}
              onValueChange={(value) => { if (!disabled && !state.locked) state.onSelect(value) }}
            >
              {choices.map((agent) => (
                <DropdownMenuRadioItem key={agent.id} value={agent.id} textValue={agent.name} className="items-start py-2"
                  onFocus={(event) => { if (event.currentTarget.matches(':focus-visible')) setFocusedChoice(agent.id) }}
                  onBlur={() => setFocusedChoice(null)}>
                  <AgentAvatar url={agent.avatar_url} className="size-7 self-start" />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium break-words">{agent.name}</span>
                    <AgentDescription description={agent.description} inMenu rowFocused={focusedChoice === agent.id} />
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

function AgentAvatar({ url, className }: { url?: string | null; className: string }) {
  const src = url?.trim()
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  // The adjacent name identifies the agent; don't announce the decorative image twice.
  return (
    <span aria-hidden="true" className={cn('inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted text-muted-foreground', className)}>
      {src && src !== failedSrc ? (
        <img key={src} src={src} alt="" referrerPolicy="no-referrer" className="size-full object-cover"
          onError={() => setFailedSrc(src)} />
      ) : <Bot aria-hidden className="size-4" />}
    </span>
  )
}
