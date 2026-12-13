import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { tokenActors } from './tokenActors'

const agent = { id: 'a', kind: 'agent', name: 'Same name' } as const
const other = { ...agent, id: 'b' }
const human = { id: 'me', kind: 'human' } as const

describe('MCP token portraits', () => {
  it('matches by ID and treats profile data as decoration', () => {
    const lookup = tokenActors([
      { ...other, avatar_url: '/b.svg', description: 'Second' },
      { ...agent, avatar_url: ' /a.svg ', description: 'First' },
    ], [agent, other], 0)
    const { avatar, description } = lookup('a')
    const html = renderToStaticMarkup(avatar)
    expect(description).toBe('First')
    expect(html).toContain('src="/a.svg"')
    expect(html).not.toContain('/b.svg')
    expect(html).toContain('aria-hidden="true"')
    expect(html).toContain('alt=""')
    expect(html).toContain('referrerPolicy="no-referrer"')
    expect(html).toContain('size-7')
  })

  it('uses profile kind before catalog kind and never guesses an unknown identity', () => {
    const lookup = tokenActors([
      { ...human, id: agent.id, avatar_url: ' ', description: null },
      { ...other, avatar_url: null, description: null },
    ], [agent, human, { ...agent, id: 'only-catalog' }], 0)
    const markup = (id: string) => renderToStaticMarkup(lookup(id).avatar)
    expect(markup('a')).toContain('lucide-user')
    expect(markup('b')).toContain('lucide-bot')
    expect(markup('me')).toContain('lucide-user')
    expect(markup('only-catalog')).toContain('lucide-bot')
    expect(markup('unknown')).toContain('lucide-circle-dashed')
  })
})
