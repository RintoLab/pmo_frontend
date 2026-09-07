import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { UiRequestPanel } from '@/components/chat/UiRequestPanel'
import { DocReaderSettingsContext } from '@/hooks/DocReaderSettingsContext'
import { I18nContext } from '@/i18n/context'
import { DOC_READER_DEFAULTS } from '@/lib/docReaderSettings'
import { ThemeContext } from '@/theme/context'
import { THEMES } from '@/theme/themes'
import type { PiUiRequest } from '@/types/piSession'

function render(request: PiUiRequest) {
  return renderToStaticMarkup(
    <I18nContext.Provider value={{ locale: 'en-US', setLocale: () => undefined, t: (key) => key }}>
      <ThemeContext.Provider value={{ mode: THEMES[0].id, resolved: THEMES[0], themes: THEMES, setMode: () => undefined }}>
        <DocReaderSettingsContext.Provider value={{ settings: DOC_READER_DEFAULTS, updateSettings: () => undefined }}>
          <UiRequestPanel requests={[request]} onAnswer={() => undefined} />
        </DocReaderSettingsContext.Provider>
      </ThemeContext.Provider>
    </I18nContext.Provider>,
  )
}

describe('question Markdown', () => {
  it('renders structured question text and code previews as Markdown blocks', () => {
    const html = render({
      id: 'select', method: 'select', options: ['A', 'B'],
      title: '# **Choose an approach**\n\nKeep `document_id` intact.\nRead the options below.\n\n- First\n- Second\n\n| Plan | Cost |\n| --- | --- |\n| A | Low |\n\n```json\n{"plan": "A"}\n```',
    })
    expect(html).toMatch(/<h1\b[^>]*><strong[^>]*>Choose an approach<\/strong><\/h1>/)
    expect(html).toMatch(/<code[^>]*>document_id<\/code>/)
    expect(html).toContain('intact.\nRead the options below.')
    expect(html).toContain('<ul')
    expect(html).toContain('<li')
    expect(html).toContain('<table')
    expect(html).toContain('<th')
    expect(html).toContain('<pre')
    expect(html).toContain('{&quot;plan&quot;: &quot;A&quot;}')
    expect(html).not.toContain('```')
    expect(html).not.toContain('**Choose an approach**')
  })

  it('renders confirmation descriptions including quotes and safe links', () => {
    const html = render({
      id: 'confirm', method: 'confirm', title: 'Confirm **the plan**',
      message: '> Check the `scope` first.\n\nRead [the guide](https://example.com/guide).',
    })
    expect(html).toContain('<blockquote')
    expect(html).toMatch(/<code[^>]*>scope<\/code>/)
    expect(html).toContain('href="https://example.com/guide"')
    expect(html).not.toContain('[the guide]')
  })

  it('renders options inline without renumbering them or nesting interactive links', () => {
    const html = render({
      id: 'select', method: 'select', title: 'Pick one',
      options: [
        '1. **A** — Use `document_id`\nSee [the guide](https://example.com).',
        '2. B — See [reference](rinto://document/doc-1).',
        '3. Type something.',
      ],
    })
    const buttons = html.match(/<button\b[\s\S]*?<\/button>/g)!
    expect(buttons[0]).toMatch(/1\. <strong[^>]*>A<\/strong>/)
    expect(buttons[0]).toMatch(/<code[^>]*>document_id<\/code>/)
    expect(buttons[0]).toContain('\nSee ')
    expect(buttons[1]).toContain('2. B')
    expect(buttons[2]).toContain('3. Type something.')
    for (const button of buttons) {
      expect(button).not.toContain('<a ')
      expect(button).not.toContain('<ol')
    }
  })

  it('renders multiline input prompts as lists and labels the field with the rendered question', () => {
    const html = render({
      id: 'input', method: 'input',
      title: '**Choose all that apply**\n\n1. Alpha\n2. Beta\n\nEnter numbers, or your own answer.',
    })
    expect(html).toContain('<ol')
    expect(html).toMatch(/<strong[^>]*>Choose all that apply<\/strong>/)
    const labelId = html.match(/aria-labelledby="([^"]+)"/)?.[1]
    expect(labelId).toBeDefined()
    expect(html).toContain(`id="${labelId}"`)
    expect(html).not.toContain('aria-label="**Choose')
  })

  it('keeps embedded HTML as text and rejects unsafe link targets', () => {
    const html = render({
      id: 'confirm', method: 'confirm',
      title: '<img src=x onerror=alert(1)>',
      message: '[unsafe](javascript:alert) and [safe](https://example.com)',
    })
    expect(html).toContain('&lt;img')
    expect(html).not.toContain('<img')
    expect(html).not.toContain('href="javascript:')
    expect(html).toContain('href="https://example.com"')
  })
})
