import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import type { CasePeerItem, CaseSummary } from '@/api/cases'
import { translate, type LocaleId } from '@/i18n'
import { I18nContext } from '@/i18n/context'
import { CaseCard, Peer } from './CaseViews'

function render(content: React.ReactNode, locale: LocaleId = 'zh-CN') {
  return renderToStaticMarkup(<I18nContext.Provider value={{ locale, setLocale: () => {}, t: (key, params) => translate(locale, key, params) }}>
    <MemoryRouter>{content}</MemoryRouter>
  </I18nContext.Provider>)
}

const id = 'ab09ced1-3121-4112-9215-2cc1f2b3cc89'
const item: CaseSummary = { id, title: 'Decision', conditions: 'Offline', decision: '<img src="https://example.test">',
  rationale: 'No third-party requests', pending_delete: true, truncated_fields: ['decision'] }

describe('case presentation', () => {
  it('displays summary text and its flags without loading remote content', () => {
    const html = render(<CaseCard item={item} />)
    expect(html).toContain(`/cases/${id}`)
    expect(html).toContain('待删除')
    expect(html).toContain('已缩略')
    expect(html).toContain(item.rationale)
    expect(html).not.toContain('<img')
    expect(render(<CaseCard item={item} />, 'en-US')).toContain('Pending deletion')
  })

  it('distinguishes direction and keeps full peer IDs in non-navigable previews', () => {
    const peer: CasePeerItem = { edge_id: 'edge', target_kind: 'case', target_id: id, direction: 'inbound', kind: 'replaces', display_title: 'Next', pending_delete: false, created_at: '' }
    const html = render(<Peer item={peer} preview />, 'en-US')
    expect(html).toContain('Replaced by')
    expect(html).toContain(id)
    expect(html).not.toContain('href=')
    expect(render(<Peer item={{ ...peer, direction: 'outbound' }} />, 'en-US')).toContain('Replaces')
  })
})
