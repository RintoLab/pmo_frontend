import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { McpCredential } from '@/api/mcpTokens'
import { translate } from '@/i18n'
import { I18nContext } from '@/i18n/context'
import { CapabilityPicker, History } from './CapabilityPicker'
import { approved, project } from './permissions'

const baseToken: McpCredential = {
  id: '01a28e9b-0000-7000-8000-000000000001',
  actor: { id: '01a28e9b-0000-7000-8000-000000000002', name: 'Agent' },
  status: 'active',
  capability_keys: [],
  retired_capability_keys: [],
  unknown_capability_keys: [],
  grant_revision: '1',
  baseline: 'base',
  write_block: null,
  issued_at: '2026-12-19T00:00:00Z',
  revoked_at: null,
}

function render(locale: 'zh-CN' | 'en-US', node: React.ReactElement) {
  return renderToStaticMarkup(
    <I18nContext.Provider value={{ locale, setLocale: () => undefined, t: (key, params) => translate(locale, key, params) }}>
      {node}
    </I18nContext.Provider>,
  )
}

describe('MCP token History and link-convert search copy', () => {
  it.each(['zh-CN', 'en-US'] as const)('renders retired reference-resolve separately from document label history (%s)', locale => {
    const zh = locale === 'zh-CN'
    const onlyRef = render(locale, <History token={{ ...baseToken, retired_capability_keys: ['tool:reference-resolve'] }} />)
    expect(onlyRef).toContain(zh ? '无可用业务权限，' : 'No usable permissions. ')
    expect(onlyRef).toContain(zh ? '原引用解析已退役（tool:reference-resolve），不能授予链接转换。' : 'Retired reference resolution (tool:reference-resolve); does not grant link conversion.')
    expect(onlyRef).not.toContain(zh ? '原文档标签查询已移除' : 'Retired document label queries')

    const mixed = render(locale, <History token={{
      ...baseToken,
      capability_keys: ['tool:document-bind_label'],
      retired_capability_keys: ['tool:document-list_labels', 'tool:reference-resolve'],
    }} />)
    expect(mixed).not.toContain(zh ? '无可用业务权限，' : 'No usable permissions. ')
    expect(mixed).toContain(zh ? '原文档标签查询已移除：单篇绑定' : 'Retired document label queries: Direct labels')
    expect(mixed).toContain(zh ? '原引用解析已退役（tool:reference-resolve），不能授予链接转换。' : 'Retired reference resolution (tool:reference-resolve); does not grant link conversion.')
    // Separate paragraphs so reference-resolve is never grouped under label queries.
    expect(mixed.match(/<p /g)?.length).toBe(2)
  })

  it.each(['zh-CN', 'en-US'] as const)('keeps link-convert actionName free of resource nouns while showing full scope in descriptions (%s)', locale => {
    const zh = locale === 'zh-CN'
    const value = project([], ['tool:link-convert'], approved)
    const noopEditor = (search: string) => ({ toggle: () => undefined, search, filter: () => undefined })

    const annotationSearch = render(locale, <CapabilityPicker value={value} editor={noopEditor('Annotation')} />)
    expect(annotationSearch).not.toContain(zh ? '链接转换' : 'Link conversion')

    const proposalSearch = render(locale, <CapabilityPicker value={value} editor={noopEditor(zh ? '提案' : 'Proposal')} />)
    expect(proposalSearch).not.toContain(zh ? '链接转换' : 'Link conversion')

    const linkSearch = render(locale, <CapabilityPicker value={value} editor={noopEditor(zh ? '链接转换' : 'Link conversion')} />)
    expect(linkSearch).toContain(zh ? '链接转换 · 特殊操作' : 'Link conversion · Special actions')
    expect(linkSearch).toContain(zh ? '不读标题、不核验存在或归属' : 'without reading titles, checking existence or ownership')
    expect(linkSearch).not.toContain(zh ? '不支持需求或草稿本' : 'Requirements and draft books are not supported')
  })
})
