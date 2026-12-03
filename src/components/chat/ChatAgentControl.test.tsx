import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ChatAgentControl } from './ChatAgentControl'
import { chatAgentCanSend, type ChatAgentControlState } from './chatAgentChoice'
import { translate } from '@/i18n'
import { I18nContext } from '@/i18n/context'

const noop = () => undefined
const agent = { source: 'multica', kind: 'agent', avatar_url: null, archived_at: null } as const
const active = { ...agent, id: 'agent-a', name: 'Agent A', description: 'Reviews frontend behavior' }
const archived = { ...agent, id: 'agent-z', name: 'Agent Z', description: 'Investigates regressions', archived_at: '2026-12-01T00:00:00Z' }
const draft: Extract<ChatAgentControlState, { kind: 'draft' }> = {
  kind: 'draft', agents: [active, archived], selectedId: active.id, onSelect: noop,
}

function render(state: ChatAgentControlState) {
  return renderToStaticMarkup(
    <I18nContext.Provider value={{ locale: 'en-US', setLocale: noop, t: (key, params) => translate('en-US', key, params) }}>
      <ChatAgentControl state={state} />
    </I18nContext.Provider>,
  )
}

describe('Multica chat agent control', () => {
  it('shows the draft selection and its description without affecting a session', () => {
    const html = render(draft)
    expect(html).toContain('aria-label="Agent: Agent A"')
    expect(html).toContain('aria-describedby=')
    expect(html).toContain('Reviews frontend behavior')
    expect(chatAgentCanSend(draft)).toBe(true)
  })

  it('blocks sending a draft without an available selection', () => {
    expect(chatAgentCanSend({ ...draft, selectedId: null })).toBe(false)
    expect(chatAgentCanSend({ ...draft, selectedId: archived.id })).toBe(false)
    expect(chatAgentCanSend({ ...draft, loading: true })).toBe(false)
    expect(chatAgentCanSend({ ...draft, error: true })).toBe(false)
    expect(render({ ...draft, agents: [archived] })).toContain('No available agents')
    expect(render({ ...draft, error: true, onRetry: noop })).toContain('Could not load agents')
  })

  it('displays the original agent in an established chat even after the agent is archived', () => {
    const session = { kind: 'session', agent: archived } as const
    const html = render(session)
    expect(html).toContain('Agent Z')
    expect(html).toContain('Investigates regressions')
    expect(html).not.toContain('<button')
    expect(chatAgentCanSend(session)).toBe(true)
    expect(chatAgentCanSend({ ...session, agent: null })).toBe(true)
    expect(chatAgentCanSend({ ...session, readOnly: true })).toBe(false)
    expect(render({ ...session, readOnly: true })).toContain('Read-only chat')
  })
})
