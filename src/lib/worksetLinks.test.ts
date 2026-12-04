import { describe, expect, it } from 'vitest'
import { collectReferenceUris, referenceRoute } from './contentReferences'
import { worksetIdFromUri, worksetTextLinks, worksetUri } from './worksetLinks'
import type { ResolvedReference } from '@/types/references'

const id = '01936f2a-1c4e-7c3a-9f1b-2d4e6a8b0c1d'
const uri = `rinto://draft_book/${id}`
const reference: ResolvedReference = {
  uri, type: 'draft_book', state: 'ok', title: 'Investigation', subtitle: 'open', excerpt: 'Purpose',
  document_id: null, document_title: null, project_slug: null, archived: false,
}

describe('workset references', () => {
  it('copies a stable URI and routes resolved worksets, including archived ones', () => {
    expect(worksetUri(id)).toBe(uri)
    expect(worksetIdFromUri(uri)).toBe(id)
    expect(referenceRoute(reference)).toBe(`/draft-books/${id}`)
    expect(referenceRoute({ ...reference, archived: true })).toBe(`/draft-books/${id}`)
  })

  it.each(['broken', 'unknown_type', 'invalid'] as const)('keeps %s links inert', (state) => {
    expect(referenceRoute({ ...reference, state })).toBeNull()
  })

  it.each([`rinto://workset/${id}`, 'rinto://draft_book/', 'rinto://draft_book/not-a-uuid', `${uri}/extra`, `${uri}?q=x`, `${uri}#anchor`, `${uri}%2F`, `rinto://task/${id}`, `https://workset/${id}`])('rejects malformed or mismatched addresses: %s', (value) => {
    expect(worksetIdFromUri(value)).toBeNull()
    expect(referenceRoute({ ...reference, uri: value })).toBeNull()
  })

  it('extracts Markdown links, autolinks and pasted addresses with surrounding punctuation', () => {
    const text = `见 [调查](${uri})、<${uri}>，以及 ${uri}。 (${uri}), ${uri}!`
    expect(collectReferenceUris([{ content: text }])).toEqual(Array(5).fill(uri))
    expect(worksetTextLinks(text).map((link) => link.uri)).toEqual(Array(5).fill(uri))
    expect(worksetTextLinks(text)[0].label).toBe('调查')
    expect(worksetTextLinks(text).map((link) => text.slice(link.start, link.end))).toEqual([
      `[调查](${uri})`, `<${uri}>`, uri, uri, uri,
    ])
  })

  it('leaves fenced and inline code literal and does not shorten malformed bare URLs', () => {
    const text = `\`${uri}\`\n\n~~~md\n${uri}\n~~~\n\n${uri}/extra ${uri}?q=x ${uri}#anchor ${uri}suffix`
    expect(collectReferenceUris([{ content: text }])).toEqual([])
    expect(worksetTextLinks(text)).toEqual([])
  })
})
