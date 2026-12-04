import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { I18nContext } from '@/i18n/context'
import { collectReferenceUris } from '@/lib/contentReferences'
import { RecordBody, SourceDetails } from './KnowledgeUI'

const i18n = { locale: 'en-US', setLocale: () => undefined, t: (key: string) => key } as const

describe('knowledge reading surfaces', () => {
  const uri = 'rinto://block/target'
  it.each([
    [`<${uri}>`, uri],
    [`[${uri}](${uri})`, uri],
    [`[Original label](${uri})`, 'Original label'],
  ])('collects %s for resolution and renders only its label while unresolved', (text, label) => {
    expect(collectReferenceUris([{ content: text }])).toEqual([uri])
    const html = renderToStaticMarkup(<I18nContext.Provider value={i18n}><RecordBody text={text} /></I18nContext.Provider>)
    expect(html).toContain(`>${label}</p>`)
    expect(html).not.toContain('<a ')
    expect(html.split(uri).length - 1).toBe(label === uri ? 1 : 0)
  })

  it('keeps existing external links, but never linkifies inline code', () => {
    const html = renderToStaticMarkup(<RecordBody text="https://example.test/raw [Guide](https://example.test/guide) `https://example.test/code`" />)
    expect(html).toContain('href="https://example.test/raw"')
    expect(html).toContain('href="https://example.test/guide"')
    expect(html).not.toContain('href="https://example.test/code"')
    expect(html).toContain('>https://example.test/code</code>')
  })

  it('leaves the original source URL in the source/audit field', () => {
    const source = 'https://pmo.example.test/r/block/target'
    const html = renderToStaticMarkup(<I18nContext.Provider value={i18n}>
      <SourceDetails source={{ channel: 'mcp', source }} />
    </I18nContext.Provider>)
    expect(html).toContain(`href="${source}"`)
    expect(html).toContain(`>${source}</a>`)
  })
})
