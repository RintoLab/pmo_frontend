import { renderToStaticMarkup } from 'react-dom/server'
import type { ReactNode } from 'react'
import { describe, expect, it } from 'vitest'
import { ConversationList } from '@/components/docs/ConversationPanel'
import { I18nContext } from '@/i18n/context'
import { translate } from '@/i18n'
import type { ConversationListItem } from '@/types/conversations'

const noop = () => undefined
const conversation: ConversationListItem = {
  id: 'topic', title: 'Current topic', status: 'idle',
  inserted_at: '2026-09-11T08:00:00Z', updated_at: '2026-09-11T08:00:00Z',
}

function render(children: ReactNode) {
  return renderToStaticMarkup(
    <I18nContext.Provider value={{
      locale: 'en-US', setLocale: noop,
      t: (key, params) => translate('en-US', key, params),
    }}>
      {children}
    </I18nContext.Provider>,
  )
}

describe('conversation list activity display', () => {
  it.each([
    ['running', 'Running'],
    ['waiting', 'Needs answer'],
    ['idle', 'Ready'],
  ] as const)('renders the session status %s', (status, label) => {
    const html = render(<ConversationList
      items={[{ ...conversation, status }]} onOpen={noop} onNew={noop}
    />)
    expect(html).toContain(`aria-label="${label}"`)
    expect(html).not.toContain('aria-label="Cold"')
    expect(html).not.toContain('aria-label="Idle"')
  })

})
