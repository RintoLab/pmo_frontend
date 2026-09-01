import { describe, expect, it } from 'vitest'
import {
  isSupportedImportFile,
  parseImportDocument,
} from './documentImport'

describe('document import', () => {
  it('uses a leading H1 as the title and keeps the body unsplit', () => {
    const parsed = parseImportDocument(
      '# Architecture\n\nIntro.\n\n## Context\n\nText\n\n### Detail\n\nMore',
      'fallback.md',
    )

    expect(parsed.title).toBe('Architecture')
    expect(parsed.markdown).toBe(
      'Intro.\n\n## Context\n\nText\n\n### Detail\n\nMore',
    )
  })

  it('uses front matter title and removes front matter from content', () => {
    const parsed = parseImportDocument(
      '---\ntitle: "Imported plan"\ntags: [pmo]\n---\n\n## Goal\nShip it',
      'plan.md',
    )

    expect(parsed.title).toBe('Imported plan')
    expect(parsed.markdown).toBe('## Goal\nShip it')
  })

  it('falls back to the Markdown filename when there is no title', () => {
    expect(parseImportDocument('Some notes', 'meeting-notes.md')).toEqual({
      title: 'meeting-notes',
      markdown: 'Some notes',
    })
  })

  it('preserves fenced code and all heading boundaries in one Markdown body', () => {
    expect(
      parseImportDocument(
        '## Example\n\n```md\n## Not a section\n```\n\n## Real',
        'example.md',
      ).markdown,
    ).toBe('## Example\n\n```md\n## Not a section\n```\n\n## Real')
  })

  it('accepts only Markdown filenames', () => {
    expect(isSupportedImportFile('SPEC.MD')).toBe(true)
    expect(isSupportedImportFile('notes.markdown')).toBe(true)
    expect(isSupportedImportFile('notes.txt')).toBe(false)
    expect(isSupportedImportFile('report.docx')).toBe(false)
  })
})
