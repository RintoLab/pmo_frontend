import { renderToStaticMarkup } from 'react-dom/server'
import type { ReactNode } from 'react'
import { describe, expect, it } from 'vitest'
import { ConversationList, LinkedConversations } from '@/components/docs/ConversationPanel'
import { I18nContext } from '@/i18n/context'
import { translate } from '@/i18n'
import { toListItem } from '@/lib/conversations'
import type { Conversation } from '@/types/conversations'

const noop = () => undefined
const conversation: Conversation = {
  id: 'topic', title: 'Current topic', hot: false,
  pi_session_id: null, actor_id: null, assistant_actor_id: null,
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
    [{ streaming: true }, 'Running'],
    [{ streaming: true, pendingUi: true }, 'Needs answer'],
    [{ streaming: false, pendingUi: false }, 'Ready'],
  ] as const)('renders actual activity %j even when process metadata is cold', (activity, label) => {
    const item = toListItem(conversation, activity)
    expect(item.status).toBe('cold')
    const html = render(<ConversationList
      items={[item]} onOpen={noop} onNew={noop}
      hasUnconfirmedAnnotations={false} onGoAnnotations={noop}
    />)
    expect(html).toContain(`aria-label="${label}"`)
    expect(html).not.toContain('aria-label="Cold"')
    expect(html).not.toContain('aria-label="Idle"')
  })

  it('continues folding linked conversations by internal cold status', () => {
    const hot = toListItem({ ...conversation, id: 'hot', title: 'Visible topic', hot: true })
    const cold = toListItem({ ...conversation, id: 'cold', title: 'Folded topic' })
    const html = render(<LinkedConversations items={[hot, cold]} onOpen={noop} />)
    expect(html).toContain('Visible topic')
    expect(html).not.toContain('Folded topic')
    expect(html).toContain('1 more historical topics')
  })
})
